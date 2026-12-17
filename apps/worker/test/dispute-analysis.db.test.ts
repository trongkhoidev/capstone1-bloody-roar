import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";
import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@bloody-roar/database";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { collectDisputeEvidence } from "@bloody-roar/shared/dispute/analyze";
import type { Hex } from "@bloody-roar/shared/escrow";
import { applyDispute } from "../src/effects/dispute";
import { disputeAnalysisJob } from "../src/jobs/dispute-analysis";
import type { JobContext } from "../src/runtime/scheduler";

const hex = (n: number) => `0x${randomBytes(n).toString("hex")}` as Hex;
const config = {
  DEEPSEEK_API_KEY: "fake-secret", DISPUTE_MODEL_FLASH: "fake-flash", DISPUTE_MODEL_PRO: "fake-pro",
  DISPUTE_MODEL_GEMINI: "fake-gemini", GEMINI_API_KEYS: "fake-google",
};
const reply = () => Response.json({ choices: [{ message: { content: JSON.stringify({
  summary: "The tests support the developer's account of the delivery.", suggestedClientBps: 1750, confidenceScore: 0.82,
  reasoning: "The parties agree that the delivery contains the main feature.",
  findings: [], missingEvidence: [], criteria: [], integrityConcerns: [], agreement: [], disagreements: [], questionsForAdmin: [],
}) } }] });

describe.skipIf(!process.env.TEST_DATABASE_URL)("dispute analysis worker", () => {
  let issueId: string, tokenId: string, submissionId: string, disputeId: string;
  let client: Awaited<ReturnType<typeof prisma.user.create>>, developer: typeof client, admins: typeof client[];
  let request: ReturnType<typeof spyOn<typeof globalThis, "fetch">>;
  const original = Object.keys(config).map(key => [key, process.env[key]] as const);
  const now = new Date();
  const run = () => disputeAnalysisJob.run({ db: prisma, log: { warn() {} }, now: () => now } as unknown as JobContext);
  const row = () => prisma.dispute.findUniqueOrThrow({ where: { issueId } });
  const set = (aiStatus: string, aiStartedAt: Date | null) =>
    prisma.dispute.update({ where: { issueId }, data: { aiStatus, aiStartedAt } });

  beforeEach(async () => {
    assertTestDatabase(process.env.DATABASE_URL);
    Object.assign(process.env, config);
    request = spyOn(globalThis, "fetch").mockImplementation(async () => reply());
    const user = (role: "CLIENT" | "DEVELOPER" | "ADMIN") => prisma.user.create({ data: { walletAddress: hex(20), role } });
    client = await user("CLIENT");
    developer = await user("DEVELOPER");
    admins = await Promise.all([user("ADMIN"), user("ADMIN")]);
    const chainId = 31337, contractAddress = hex(20), escrowIdHash = hex(32);
    tokenId = (await prisma.token.create({ data: { name: "Dispute", symbol: "DSP", address: hex(20), decimals: 6, chainId } })).id;
    issueId = (await prisma.issue.create({ data: {
      title: "Dispute test", description: "Event projection", category: "BUG_FIX", status: "IN_PROGRESS",
      bountyAmount: "100", tokenId, clientId: client.id, developerId: developer.id, requiredSkills: [],
    } })).id;
    await prisma.escrowProjection.create({ data: {
      issueId, escrowKey: `dispute-${issueId}`, escrowIdHash, chainId, contractAddress, client: client.walletAddress,
      developer: developer.walletAddress, arbiter: hex(20), feeRecipient: hex(20), amountRaw: "100", depositedAt: now,
      deliveryDeadline: now, reviewDeadline: now, termsHash: hex(32), phase: "DISPUTED", lastProjectedBlock: 100n,
    } });
    submissionId = (await prisma.submission.create({ data: { issueId, developerId: developer.id } })).id;
    const meta = () => ({ chainId, contractAddress, chainEventId: hex(32), escrowIdHash, blockNumber: 101n,
      blockHash: hex(32), txHash: hex(32), txIndex: 0, logIndex: 0, blockTimestamp: 1900000000n });
    for (const party of [client, developer]) {
      const evidenceManifestHash = hex(32);
      await prisma.evidenceManifest.create({ data: {
        issueId, side: party.role, submittedById: party.id, manifestHash: evidenceManifestHash, storageKey: "private-location",
        manifest: { statement: { text: party.role + " account" }, files: [{ name: "proof.txt", sha256: "file-hash", key: "private-location" }] },
      } });
      await prisma.$transaction(tx => applyDispute(tx, party === client
        ? { kind: "DISPUTE_RAISED", escrowIdHash, raisedBy: party.walletAddress as Hex, evidenceManifestHash }
        : { kind: "COUNTERPARTY_EVIDENCE_SUBMITTED", escrowIdHash, submittedBy: party.walletAddress as Hex, evidenceManifestHash }, meta()));
      const dispute = await row();
      disputeId = dispute.id;
      expect(dispute.aiStatus).toBe("QUEUED");
      if (party === client) await set("ANALYZING", now);
    }
  });

  afterEach(async () => {
    request.mockRestore();
    for (const [key, value] of original) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await prisma.aILog.deleteMany({ where: { disputeId } });
    await prisma.notification.deleteMany({ where: { OR: [
      { data: { path: ["issueId"], equals: issueId } }, { dedupeKey: { startsWith: `dispute-ai:${disputeId}:` } },
    ] } });
    await prisma.evidenceManifest.deleteMany({ where: { issueId } });
    await prisma.escrowProjection.deleteMany({ where: { issueId } });
    await prisma.issue.delete({ where: { id: issueId } });
    await prisma.token.delete({ where: { id: tokenId } });
    await prisma.user.deleteMany({ where: { id: { in: [client, developer, ...admins].map(user => user.id) } } });
  });

  test("concurrent workers claim once, include both sides and delivery checks, and notify each admin once", async () => {
    const patchSha256 = "a".repeat(64);
    const runRow = await prisma.testRun.create({ data: {
      issueId, submissionId, kind: "SUBMISSION", status: "PASSED", bundleSha256: "bundle", patchSha256,
      results: { test: "delivery checks passed" }, flags: ["test flag"], log: "discard" + "x".repeat(1990) + "log ending",
    } });
    const review = await prisma.submissionReview.create({ data: {
      submissionId, patchSha256, status: "DONE", lint: { findings: ["lint result"] }, ai: { summary: "acceptance review" },
    } });
    await Promise.all([run(), run()]);
    expect(await row()).toMatchObject({ status: "OPEN", aiStatus: "COMPLETED", aiStartedAt: null,
      aiReport: { version: 2, degraded: false }, suggestedClientBps: 1750, aiConfidenceScore: 0.82 });
    expect(request).toHaveBeenCalledTimes(3);
    const prompt = String(request.mock.calls[0]?.[1]?.body);
    for (const item of ["delivery checks passed", "test flag", "log ending", "lint result", "acceptance review", runRow.id,
      review.id, "CLIENT account", "DEVELOPER account", "proof.txt", "file-hash", "Patch unavailable"]) expect(prompt).toContain(item);
    expect(prompt).not.toMatch(/discard|private-location/);
    expect(await prisma.aILog.count({ where: { disputeId, issueId, task: "DEBATE", status: "SUCCESS" } })).toBe(3);
    for (const admin of admins) {
      expect(await prisma.notification.count({ where: { userId: admin.id, type: "DISPUTE_RAISED", link: "/admin",
        title: "AI dispute report is ready", dedupeKey: { startsWith: `dispute-ai:${disputeId}:${now.toISOString()}` } } })).toBe(1);
    }
  });

  test("sends only the current developer's work room to the analysis (US-201)", async () => {
    const room = (active: boolean) => prisma.conversation.create({ data: { issueId, kind: "ISSUE_WORK",
      participants: { create: active ? [{ userId: developer.id, role: "DEVELOPER" }] : [{ userId: client.id, role: "CLIENT" }] },
    } });
    const oldRoom = await room(false);
    await prisma.message.create({ data: { issueId, conversationId: oldRoom.id, senderId: client.id, content: "old developer chat" } });
    const read = () => collectDisputeEvidence(prisma, disputeId, async () => new Uint8Array());
    expect((await read()).content).not.toContain("old developer chat");
    await prisma.conversation.delete({ where: { id: oldRoom.id } });
    const currentRoom = await room(true);
    await prisma.message.createMany({ data: [
      { issueId, conversationId: currentRoom.id, senderId: client.id, content: "current developer chat" },
      { issueId, conversationId: currentRoom.id, senderId: client.id, content: "private file", type: "FILE" },
      { issueId, conversationId: currentRoom.id, senderId: client.id, content: "private secret", type: "SECRET" },
    ] });
    const { content } = await read();
    expect(content).toContain("current developer chat");
    expect(content).not.toContain("old developer chat");
    expect(content).not.toMatch(/private file|private secret/);
  });

  test("a challenged dispute carries the first ruling and the challenge into the evidence", async () => {
    const decisionHash = hex(32), proposedAt = new Date("2030-01-02T00:00:00Z"), challengedAt = new Date("2030-01-04T00:00:00Z");
    await prisma.rulingDraft.create({ data: { issueId, kind: "INITIAL", clientBps: 3000, rationale: "The first ruling weighed the missing tests.", decisionHash, draftedById: admins[0]!.id } });
    await prisma.dispute.update({ where: { issueId }, data: { status: "CHALLENGED", phase: "CHALLENGED", proposedClientBps: 3000,
      initialDecisionHash: decisionHash, proposedAt, challengedAt, challengedById: developer.id } });
    const { content, round } = await collectDisputeEvidence(prisma, disputeId, async () => new Uint8Array());
    expect(round).toBe("FINAL");
    const evidence = JSON.parse(content.match(/<evidence>([\s\S]*?)<\/evidence>/)![1]!);
    expect(evidence.rulingHistory).toEqual({
      initial: { clientBps: 3000, decisionHash, rationale: "The first ruling weighed the missing tests.", postedAt: proposedAt.toISOString() },
      challenge: { by: "DEVELOPER", at: challengedAt.toISOString() },
    });
    await prisma.rulingDraft.delete({ where: { decisionHash } });
  });

  describe("evidence file contents", () => {
    const stored = new Map<string, Uint8Array>();
    const add = (name: string, body: Uint8Array | string, extra: { mime?: string; sha256?: string; size?: number } = {}) => {
      const bytes = typeof body === "string" ? Buffer.from(body) : body;
      const key = `evidence/${crypto.randomUUID()}`;
      stored.set(key, bytes);
      return { key, name, mime: extra.mime ?? "text/plain", size: extra.size ?? bytes.length, sha256: extra.sha256 ?? createHash("sha256").update(bytes).digest("hex") };
    };
    const attach = (files: ReturnType<typeof add>[]) => prisma.evidenceManifest.create({ data: {
      issueId, disputeId, side: "CLIENT", submittedById: client.id, manifestHash: hex(32), storageKey: "extra",
      manifest: { statement: { text: "More proof" }, files },
    } });
    beforeEach(async () => { await prisma.evidenceManifest.updateMany({ where: { issueId }, data: { manifest: { statement: { text: "Account" }, files: [] } } }); });
    const read = async () => {
      const { content } = await collectDisputeEvidence(prisma, disputeId, async url => stored.get(new URL(url, "http://localhost").searchParams.get("key")!) ?? Promise.reject(new Error("missing")));
      return { content, evidence: JSON.parse(content.match(/<evidence>([\s\S]*?)<\/evidence>/)![1]!) as { unreadFiles: { name: string; reason: string }[] } };
    };

    test("includes verified, masked text files and lists what it could not read", async () => {
      await attach([
        add("run.log", "build failed at step 3\ncontact example@example.com"),
        add("notes.md", "# Notes\nthe client changed scope", { mime: "application/octet-stream" }),
        add("forged.txt", "forged body", { sha256: "0".repeat(64) }),
        add("huge.txt", "x".repeat(60_000)),
        add("shot.png", Buffer.from([137, 80, 78, 71]), { mime: "image/png" }),
        add("spec.pdf", Buffer.from("%PDF"), { mime: "application/pdf" }),
      ]);
      const { content, evidence } = await read();
      expect(content).toMatch(/<evidence_file>\s*run\.log\s[\s\S]*build failed at step 3[\s\S]*<\/evidence_file>/);
      expect(content).toContain("the client changed scope");
      expect(content).not.toMatch(/example@example.com|forged body/);
      expect(evidence.unreadFiles).toEqual([
        { name: "forged.txt", reason: "checksum mismatch" }, { name: "huge.txt", reason: "larger than 50 KB" },
        { name: "shot.png", reason: "not a text file" }, { name: "spec.pdf", reason: "not a text file" },
      ]);
    });

    test("stops reading text files after 200 KB in total", async () => {
      await attach(Array.from({ length: 5 }, (_, index) => add(`part-${index}.txt`, `part-${index} `.padEnd(49_000, "y"))));
      const { content, evidence } = await read();
      for (const index of [0, 1, 2, 3]) expect(content).toContain(`part-${index} `);
      expect(content).not.toContain("part-4 ");
      expect(evidence.unreadFiles).toEqual([{ name: "part-4.txt", reason: "total text limit reached" }]);
    });
  });

  test("only sends verified, masked, bounded patches", async () => {
    const bytes = Buffer.from("diff --git\nexample@example.com\n" + "x".repeat(60000) + "omit tail");
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const fileUrl = "/api/uploads?key=review/delivery.patch";
    await prisma.attachment.create({ data: { issueId, uploaderId: developer.id, purpose: "DELIVERY", status: "ATTACHED",
      fileName: "delivery.patch", fileUrl, fileSize: bytes.length, fileMime: "text/plain", sha256 } });
    await prisma.submission.update({ where: { id: submissionId }, data: { manifest: { attachments: [{ key: fileUrl, sha256 }] } } });
    const { content } = await collectDisputeEvidence(prisma, disputeId, async () => bytes);
    expect(content).toContain("diff --git");
    expect(content).toContain("[patch truncated at 60000 characters]");
    expect(content).not.toMatch(/example@example.com|omit tail/);
    expect((await collectDisputeEvidence(prisma, disputeId, async () => Buffer.from("tampered"))).content).toContain("Patch unavailable");
  });

  test("expires stalled claims without retry", async () => {
    await set("ANALYZING", new Date(now.getTime() - 601000));
    await run();
    expect(await row()).toMatchObject({ aiStatus: "FAILED", aiStartedAt: null });
    expect(request).not.toHaveBeenCalled();
  });

  test("a superseded worker cannot publish a report or notification", async () => {
    const newer = new Date(now.getTime() + 1);
    request.mockImplementationOnce(async () => { await set("ANALYZING", newer); return reply(); });
    await run();
    expect(await row()).toMatchObject({ aiStatus: "ANALYZING", aiStartedAt: newer, aiReport: null });
    expect(await prisma.notification.count({ where: { dedupeKey: { startsWith: `dispute-ai:${disputeId}:` } } })).toBe(0);
  });

  test("missing DEEPSEEK_API_KEY marks queued disputes unavailable and warns once", async () => {
    delete process.env.DEEPSEEK_API_KEY;
    const warn = mock();
    const context = { db: prisma, log: { warn }, now: () => now } as unknown as JobContext;
    await disputeAnalysisJob.run(context);
    await disputeAnalysisJob.run(context);
    expect((await row()).aiStatus).toBe("UNAVAILABLE");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(request).not.toHaveBeenCalled();
  });

  test("unset model names fall back to deepseek-flash, gemini-3.5-flash and deepseek-v4-pro", async () => {
    for (const key of ["DISPUTE_MODEL_FLASH", "DISPUTE_MODEL_PRO", "DISPUTE_MODEL_GEMINI"]) delete process.env[key];
    await run();
    expect((await row()).aiStatus).toBe("COMPLETED");
    const models = request.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).model);
    expect(models.slice(0, 2).sort()).toEqual(["deepseek-flash", "gemini-3.5-flash"]);
    expect(models[2]).toBe("deepseek-v4-pro");
  });

  test("missing GEMINI_API_KEYS degrades the report", async () => {
    delete process.env.GEMINI_API_KEYS;
    await run();
    expect(await row()).toMatchObject({ aiStatus: "COMPLETED", aiReport: { degraded: true } });
    expect(request).toHaveBeenCalledTimes(2);
  });

  test("failed requests preserve the previous report", async () => {
    await prisma.dispute.update({ where: { issueId }, data: { aiReport: { summary: "Earlier report" } } });
    request.mockRejectedValue(new Error("offline"));
    await run();
    expect(await row()).toMatchObject({ aiStatus: "FAILED", aiStartedAt: null, aiReport: { summary: "Earlier report" } });
  });
});
