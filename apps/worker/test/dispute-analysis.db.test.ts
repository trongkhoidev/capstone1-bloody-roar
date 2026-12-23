import { demoTokenBoost } from "@bloody-roar/shared/ai/model-router";
import { mkdtemp, chmod, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";
import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@bloody-roar/database";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { collectDisputeEvidence } from "@bloody-roar/shared/dispute/evidence";
import { testBundleSha256 } from "@bloody-roar/shared/test-runner";
import { computeDeliveryHash, computeEvidenceManifestHash, type Hex } from "@bloody-roar/shared/escrow";
import { applyDispute } from "../src/effects/dispute";
import { disputeAnalysisJob } from "../src/jobs/dispute-analysis";
import type { JobContext } from "../src/runtime/scheduler";

const hash = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
const hex = (n: number) => `0x${randomBytes(n).toString("hex")}` as Hex;
const config = {
  DEEPSEEK_API_KEY: "fake-secret",
  DISPUTE_JUDGE: "deepseek",
  DISPUTE_AI_TIMEOUT_MS: "5000",
};
const reply = () =>
  Response.json({
    choices: [
      {
        message: {
          content: JSON.stringify({
            summary: "The tests support the developer's account of the delivery.",
            suggestedClientBps: 1750,
            confidenceScore: 0.82,
            reasoning: "The parties agree that the delivery contains the main feature.",
            findings: [],
            missingEvidence: [],
            criteria: [],
            integrityConcerns: [],
            agreement: [],
            disagreements: [],
            questionsForAdmin: [],
          }),
        },
      },
    ],
  });

describe.skipIf(!process.env.TEST_DATABASE_URL)("dispute analysis worker", () => {
  let issueId: string, tokenId: string, submissionId: string, disputeId: string;
  let client: Awaited<ReturnType<typeof prisma.user.create>>, developer: typeof client, admins: (typeof client)[];
  let request: ReturnType<typeof spyOn<typeof globalThis, "fetch">>;
  let directory: string;
  const originalPath = process.env.PATH;
  async function fakeCli(text: string) {
    const script = join(directory, "codex");
    const message = { type: "item.completed", item: { type: "agent_message", text } };
    const done = { type: "turn.completed", usage: { input_tokens: 20, cached_input_tokens: 5, output_tokens: 10 } };
    await writeFile(
      script,
      `#!/bin/sh
[ -z "$DATABASE_URL" ] && [ -z "$DEEPSEEK_API_KEY" ] || exit 1
case "$*" in
  *'read-only'*'model_reasoning_effort="high" --model gpt-6.2-sol'*) ;;
  *) exit 1 ;;
esac
/bin/cat >/dev/null
/bin/cat <<'END'
${JSON.stringify(message)}
${JSON.stringify(done)}
END
`,
    );
    await chmod(script, 0o700);
  }
  const original = Object.keys(config).map((key) => [key, process.env[key]] as const);
  const now = new Date();
  const run = () => disputeAnalysisJob.run({ db: prisma, log: { warn() {} }, now: () => now } as unknown as JobContext);
  const row = () => prisma.dispute.findUniqueOrThrow({ where: { issueId } });
  const set = (aiStatus: string, aiStartedAt: Date | null) =>
    prisma.dispute.update({ where: { issueId }, data: { aiStatus, aiStartedAt } });

  beforeEach(async () => {
    assertTestDatabase(process.env.DATABASE_URL);
    directory = await mkdtemp(join(tmpdir(), "test-sol-"));
    process.env.PATH = directory;
    await fakeCli((await reply().json()).choices[0].message.content);
    Object.assign(process.env, config);
    request = spyOn(globalThis, "fetch").mockImplementation(async () => reply());
    const user = (role: "CLIENT" | "DEVELOPER" | "ADMIN") => prisma.user.create({ data: { walletAddress: hex(20), role } });
    client = await user("CLIENT");
    developer = await user("DEVELOPER");
    admins = await Promise.all([user("ADMIN"), user("ADMIN")]);
    const chainId = 31337,
      contractAddress = hex(20),
      escrowIdHash = hex(32);
    tokenId = (
      await prisma.token.create({ data: { name: "Dispute", symbol: "DSP", address: hex(20), decimals: 6, chainId } })
    ).id;
    issueId = (
      await prisma.issue.create({
        data: {
          title: "Dispute test",
          description: "Event projection",
          category: "BUG_FIX",
          status: "IN_PROGRESS",
          bountyAmount: "100",
          tokenId,
          clientId: client.id,
          developerId: developer.id,
          requiredSkills: [],
        },
      })
    ).id;
    await prisma.escrowProjection.create({
      data: {
        issueId,
        escrowKey: `dispute-${issueId}`,
        escrowIdHash,
        chainId,
        contractAddress,
        client: client.walletAddress,
        developer: developer.walletAddress,
        arbiter: hex(20),
        feeRecipient: hex(20),
        amountRaw: "100",
        depositedAt: now,
        deliveryDeadline: now,
        reviewDeadline: now,
        termsHash: hex(32),
        phase: "DISPUTED",
        lastProjectedBlock: 100n,
      },
    });
    submissionId = (await prisma.submission.create({ data: { issueId, developerId: developer.id } })).id;
    const meta = () => ({
      chainId,
      contractAddress,
      chainEventId: hex(32),
      escrowIdHash,
      blockNumber: 101n,
      blockHash: hex(32),
      txHash: hex(32),
      txIndex: 0,
      logIndex: 0,
      blockTimestamp: 1900000000n,
    });
    for (const party of [client, developer]) {
      const text = party.role + " account";
      const manifest = {
        escrowId: "dispute-" + issueId,
        side: party === client ? ("CLIENT" as const) : ("DEVELOPER" as const),
        statement: { text, sha256: hash(text) },
        files:
          party === client
            ? [
                {
                  key: "https://example.org/api/uploads?key=client%2Fproof",
                  name: "proof.txt",
                  sha256: hash("proof"),
                  size: 5,
                  mime: "text/plain",
                },
              ]
            : [],
        chatRange: null,
      };
      const evidenceManifestHash = computeEvidenceManifestHash(manifest);
      await prisma.evidenceManifest.create({
        data: {
          issueId,
          side: party.role,
          submittedById: party.id,
          manifestHash: evidenceManifestHash,
          storageKey: "private-location",
          manifest,
        },
      });
      await prisma.$transaction((tx) =>
        applyDispute(
          tx,
          party === client
            ? { kind: "DISPUTE_RAISED", escrowIdHash, raisedBy: party.walletAddress as Hex, evidenceManifestHash }
            : {
                kind: "COUNTERPARTY_EVIDENCE_SUBMITTED",
                escrowIdHash,
                submittedBy: party.walletAddress as Hex,
                evidenceManifestHash,
              },
          meta(),
        ),
      );
      const dispute = await row();
      disputeId = dispute.id;
      expect(dispute.aiStatus).toBe("QUEUED");
      if (party === client) await set("ANALYZING", now);
    }
  });

  afterEach(async () => {
    request.mockRestore();
    process.env.PATH = originalPath;
    await rm(directory, { recursive: true, force: true });
    for (const [key, value] of original) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await prisma.aILog.deleteMany({ where: { disputeId } });
    await prisma.notification.deleteMany({
      where: {
        OR: [{ data: { path: ["issueId"], equals: issueId } }, { dedupeKey: { startsWith: `dispute-ai:${disputeId}:` } }],
      },
    });
    await prisma.evidenceManifest.deleteMany({ where: { issueId } });
    await prisma.escrowProjection.deleteMany({ where: { issueId } });
    await prisma.attachment.deleteMany({ where: { issueId } });
    await prisma.issue.delete({ where: { id: issueId } });
    await prisma.token.delete({ where: { id: tokenId } });
    await prisma.user.deleteMany({ where: { id: { in: [client, developer, ...admins].map((user) => user.id) } } });
  });

  test("a single worker publishes an audited report for both verified statements", async () => {
    await Promise.all([run(), run()]);
    expect(request).toHaveBeenCalledTimes(2);
    const prompt = JSON.stringify(request.mock.calls[0]?.[1]?.body);
    expect(prompt).toContain("CLIENT account");
    expect(prompt).toContain("DEVELOPER account");
    expect(prompt).not.toContain("private-location");
    expect(await row()).toMatchObject({
      status: "OPEN",
      aiStatus: "COMPLETED",
      aiStartedAt: null,
      suggestedClientBps: null,
      aiReport: { version: 3, recommendationStatus: "INSUFFICIENT_EVIDENCE" },
    });
    expect(await prisma.aILog.count({ where: { disputeId, status: "SUCCESS" } })).toBe(3);
    for (const admin of admins)
      expect(
        await prisma.notification.count({
          where: { userId: admin.id, dedupeKey: { startsWith: "dispute-ai:" + disputeId + ":" } },
        }),
      ).toBe(1);
  });

  test("keeps early agreements and excludes other rooms, deleted, system and former developer messages", async () => {
    const room = await prisma.conversation.create({
      data: {
        issueId,
        kind: "ISSUE_WORK",
        participants: {
          create: [
            { userId: developer.id, role: "DEVELOPER" },
            { userId: client.id, role: "CLIENT" },
          ],
        },
      },
    });
    const message = { issueId, conversationId: room.id, senderId: client.id, content: "should be excluded" };
    const other = await prisma.conversation.create({ data: { issueId, kind: "APPLICATION" } });
    await prisma.message.createMany({
      data: [
        { ...message, content: "original promise", createdAt: new Date(100) },
        ...Array.from({ length: 500 }, (_, i) => ({ ...message, content: "followup " + i })),
        { ...message, type: "SYSTEM" },
        { ...message, isDeleted: true },
        { ...message, senderId: admins[0]!.id },
        { ...message, conversationId: other.id },
      ],
    });
    const snapshot = await collectDisputeEvidence(prisma, disputeId, async (url) => {
      expect(new URL(url, "http://localhost").searchParams.get("key")).toBe("client/proof");
      return Buffer.from("proof");
    });
    expect(snapshot.chat).toHaveLength(501);
    expect(snapshot.chat[0]?.text).toBe("original promise");
    expect(JSON.stringify(snapshot.chat)).not.toContain("should be excluded");
    expect(snapshot.files[0]).toMatchObject({ status: "Analyzed", integrity: "Verified" });
    const tampered = await collectDisputeEvidence(prisma, disputeId, async () => Buffer.from("wrong"));
    expect(tampered.files[0]?.integrity).toBe("Mismatch");
    expect(tampered.sources.some((s) => s.type === "FILE")).toBe(false);
  });

  test("matches run, bundle and delivered patch and masks secrets", async () => {
    const bytes = Buffer.from("diff --git\nexample@example.com\n");
    const sha256 = hash(bytes);
    const fileUrl = "/api/uploads?key=review/delivery.patch";
    await prisma.attachment.create({
      data: {
        issueId,
        uploaderId: developer.id,
        purpose: "DELIVERY",
        status: "ATTACHED",
        fileName: "delivery.patch",
        fileUrl,
        fileSize: bytes.length,
        fileMime: "text/plain",
        sha256,
      },
    });
    const manifest = {
      issueId,
      submissionId,
      descriptionSha256: hash(""),
      prUrl: "",
      commitSha: "",
      attachments: [{ key: fileUrl, sha256, size: bytes.length, mime: "text/plain" }],
    };
    const deliveryHash = computeDeliveryHash(manifest);
    await prisma.escrowProjection.update({ where: { issueId }, data: { deliveryHash } });
    await prisma.submission.update({ where: { id: submissionId }, data: { manifest, deliveryHash } });
    const testCase = await prisma.testCase.create({
      data: {
        issueId,
        title: "export",
        description: "csv",
        given: "data",
        when: "export",
        then: "file",
        testCode: "expect(exported).toBe(true)",
        isApproved: true,
      },
    });
    await prisma.testRun.create({
      data: {
        issueId,
        submissionId,
        kind: "SUBMISSION",
        status: "PASSED",
        bundleSha256: testBundleSha256([testCase]),
        patchSha256: sha256,
        results: { test: "checks passed" },
      },
    });
    const read = () => collectDisputeEvidence(prisma, disputeId, async () => bytes);
    const snapshot = await read();
    expect(snapshot.sources.find((s) => s.type === "TEST_RUN")?.text).toContain("checks passed");
    expect(snapshot.sources.find((s) => s.type === "PATCH")?.text).toContain("diff --git");
    expect(snapshot.sources.filter((s) => s.type === "TEST_RUN" || s.type === "PATCH").map((s) => s.patchSha256)).toEqual([
      sha256,
      sha256,
    ]);
    expect(JSON.stringify(snapshot)).not.toContain("example@example.com");
    await prisma.testCase.update({ where: { id: testCase.id }, data: { testCode: "modified" } });
    expect((await read()).sources.some((s) => s.type === "TEST_RUN")).toBe(false);
  });

  test("stores a supported split exactly once without changing the escrow phase", async () => {
    await prisma.evidenceManifest.deleteMany({ where: { issueId } });
    await prisma.dispute.update({
      where: { issueId },
      data: { evidenceManifestHash: null, counterpartyEvidenceHash: null, evidenceResponseDeadline: null },
    });
    const room = await prisma.conversation.create({
      data: {
        issueId,
        kind: "ISSUE_WORK",
        participants: {
          create: [
            { userId: developer.id, role: "DEVELOPER" },
            { userId: client.id, role: "CLIENT" },
          ],
        },
      },
    });
    const message = await prisma.message.create({
      data: { issueId, conversationId: room.id, senderId: client.id, content: "I tested CSV and accept the delivery." },
    });
    const criterion = await prisma.testCase.create({
      data: { issueId, title: "Export", description: "csv", given: "data", when: "export", then: "file", isApproved: true },
    });
    const assessment = {
      summary: "The client explicitly accepted the delivered CSV functionality.",
      suggestedClientBps: 1750,
      confidenceScore: 0.82,
      reasoning: "The original conversation records explicit acceptance after testing.",
      findings: [
        {
          side: "CLIENT",
          kind: "FACT",
          evidenceType: "MESSAGE",
          evidenceId: message.id,
          quote: message.content,
          finding: "Client confirmed testing the delivery.",
        },
      ],
      criteria: [{ id: criterion.id, verdict: "met", evidenceIds: [message.id], note: "Confirmed" }],
      integrityConcerns: [],
      missingEvidence: [],
      agreement: [],
      disagreements: [],
      questionsForAdmin: [],
    };
    await fakeCli(JSON.stringify(assessment));
    request.mockImplementation(async (_, init) => {
      const scan = String(init?.body).includes("Read chronological work chat");
      const output = scan ? { events: [{ type: "ACCEPTANCE", messageIds: [message.id], note: "Accepted" }] } : assessment;
      return Response.json({ choices: [{ message: { content: JSON.stringify(output) } }] });
    });
    await Promise.all([run(), run()]);
    expect(await row()).toMatchObject({
      aiStatus: "COMPLETED",
      status: "OPEN",
      phase: "DISPUTED",
      suggestedClientBps: 1750,
      aiConfidenceScore: 0.82,
    });
    expect(request).toHaveBeenCalledTimes(3);
    expect(await prisma.aILog.count({ where: { disputeId, status: "SUCCESS" } })).toBe(4);
  });

  test("a challenged dispute carries the first ruling and the challenge into the evidence", async () => {
    const decisionHash = hex(32),
      proposedAt = new Date("2030-01-02T00:00:00Z"),
      challengedAt = new Date("2030-01-04T00:00:00Z");
    await prisma.rulingDraft.create({
      data: {
        issueId,
        kind: "INITIAL",
        clientBps: 3000,
        rationale: "The first ruling weighed the missing tests.",
        decisionHash,
        draftedById: admins[0]!.id,
      },
    });
    await prisma.dispute.update({
      where: { issueId },
      data: {
        status: "CHALLENGED",
        phase: "CHALLENGED",
        proposedClientBps: 3000,
        initialDecisionHash: decisionHash,
        proposedAt,
        challengedAt,
        challengedById: developer.id,
      },
    });
    const evidence = await collectDisputeEvidence(prisma, disputeId, async () => new Uint8Array());
    expect(evidence.round).toBe("FINAL");
    expect(evidence.rulingHistory).toEqual({
      proposedClientBps: 3000,
      decisionHash,
      rationale: "The first ruling weighed the missing tests.",
      proposedAt,
      challengedAt,
      challenger: "DEVELOPER",
    });
    await prisma.rulingDraft.delete({ where: { decisionHash } });
  });

  describe("evidence file contents", () => {
    const stored = new Map<string, Uint8Array>();
    const add = (name: string, body: Uint8Array | string, extra: { mime?: string; sha256?: string; size?: number } = {}) => {
      const bytes = typeof body === "string" ? Buffer.from(body) : body;
      const key = `evidence/${crypto.randomUUID()}`;
      stored.set(key, bytes);
      return {
        key,
        name,
        mime: extra.mime ?? "text/plain",
        size: extra.size ?? bytes.length,
        sha256: extra.sha256 ?? createHash("sha256").update(bytes).digest("hex"),
      };
    };
    const attach = async (files: ReturnType<typeof add>[]) => {
      const row = await prisma.evidenceManifest.findFirstOrThrow({ where: { disputeId, side: "CLIENT" } });
      const manifest = { ...(row.manifest as object), files } as Parameters<typeof computeEvidenceManifestHash>[0];
      const manifestHash = computeEvidenceManifestHash(manifest);
      await prisma.evidenceManifest.update({ where: { id: row.id }, data: { manifest, manifestHash } });
      await prisma.dispute.update({ where: { id: disputeId }, data: { evidenceManifestHash: manifestHash } });
    };
    const read = async () => {
      const evidence = await collectDisputeEvidence(
        prisma,
        disputeId,
        async (url) =>
          stored.get(new URL(url, "http://localhost").searchParams.get("key")!) ?? Promise.reject(new Error("missing")),
      );
      return {
        content: evidence.sources
          .filter((s) => s.type === "FILE")
          .map((s) => s.text)
          .join("\n"),
        evidence,
      };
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
      expect(content).toContain("build failed at step 3");
      expect(content).toContain("the client changed scope");
      expect(content).not.toMatch(/example@example.com|forged body/);
      expect(evidence.files.slice(0, 6).map((f) => [f.name, f.integrity, f.status])).toEqual([
        ["run.log", "Verified", "Analyzed"],
        ["notes.md", "Verified", "Analyzed"],
        ["forged.txt", "Mismatch", "Manual review"],
        ["huge.txt", "Verified", "Size limit"],
        ["shot.png", "Verified", "Manual review"],
        ["spec.pdf", "Verified", "Manual review"],
      ]);
    });

    test("bounds total extracted file content to 200 KB", async () => {
      await attach(Array.from({ length: 5 }, (_, i) => add("part-" + i + ".txt", ("part-" + i + " ").padEnd(51200, "y"))));
      const { content, evidence } = await read();
      for (const i of [0, 1, 2, 3]) expect(content).toContain("part-" + i + " ");
      expect(content).not.toContain("part-4 ");
      expect(evidence.files[4]?.status).toBe("Size limit");
    });
  });

  test("expires stalled claims without retry", async () => {
    await set("ANALYZING", new Date(now.getTime() - 601000));
    await run();
    expect(await row()).toMatchObject({ aiStatus: "FAILED", aiStartedAt: null });
    expect(request).not.toHaveBeenCalled();
  });

  test("a superseded worker cannot publish a report or notification", async () => {
    const newer = new Date(now.getTime() + 1);
    request.mockImplementationOnce(async () => {
      await set("ANALYZING", newer);
      return reply();
    });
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

  test("uses Flash, Sol high and Pro thinking", async () => {
    await run();
    expect(await row()).toMatchObject({ aiStatus: "COMPLETED", aiReport: { degraded: false } });
    const calls = request.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
    expect(calls.map((c) => c.model)).toEqual(["deepseek-flash", "deepseek-v4-pro"]);
    expect(calls[1]).toMatchObject({ thinking: { type: "enabled" }, reasoning_effort: "high" });
    expect(await prisma.aILog.findFirst({ where: { disputeId, provider: "codex" } })).toMatchObject({
      model: "gpt-6.2-sol",
      status: "SUCCESS",
      promptTokens: 20,
      completionTokens: 10,
    });
  });

  test.each(["claude-opus-5-5", "wrong-model"])(
    "checks the default Claude CLI model and audit record for %s",
    async (model) => {
      delete process.env.DISPUTE_JUDGE;
      const script = join(directory, "claude");
      const response = {
        type: "result",
        subtype: "success",
        is_error: false,
        stop_reason: "end_turn",
        result: (await reply().json()).choices[0].message.content,
        modelUsage: { [model]: { inputTokens: 35, outputTokens: 13, cacheReadInputTokens: 4, cacheCreationInputTokens: 2 } },
      };
      await writeFile(
        script,
        `#!/bin/sh
[ -n "$USER" ] && [ -z "$DEEPSEEK_API_KEY" ] || exit 1
[ "$CLAUDE_CODE_MAX_OUTPUT_TOKENS" = "${demoTokenBoost() ? "128000" : ""}" ] || exit 1
case "$*" in
  *'--safe-mode --strict-mcp-config --tools  --no-session-persistence --model claude-opus-5-5 --effort high'*) ;;
  *) exit 1 ;;
esac
/bin/cat >/dev/null
/bin/cat <<'END'
${JSON.stringify(response)}
END
`,
        { mode: 0o700 },
      );
      await run();
      const success = model === "claude-opus-5-5";
      expect((await row()).aiStatus).toBe(success ? "COMPLETED" : "FAILED");
      expect(await prisma.aILog.findFirst({ where: { disputeId, provider: "claude" } })).toMatchObject(
        success
          ? { model, status: "SUCCESS", promptTokens: 41, completionTokens: 13, cacheHitTokens: 4 }
          : { status: "ERROR" },
      );
      expect(request).toHaveBeenCalledTimes(2);
    },
  );

  test("Claude auth errors are actionable without storing CLI output", async () => {
    process.env.DISPUTE_JUDGE = "claude";
    await writeFile(
      join(directory, "claude"),
      `#!/bin/sh
/bin/cat >/dev/null
echo '{"is_error":true,"result":"Not logged in. fake-private-output"}'
exit 1
`,
      { mode: 0o700 },
    );
    await run();
    expect((await row()).aiStatus).toBe("FAILED");
    expect(await prisma.aILog.findFirst({ where: { disputeId, provider: "claude" } })).toMatchObject({
      status: "ERROR",
      errorMessage: "Claude authentication required",
    });
  });

  test.each(["timeout", "invalid", "unauthenticated"])(
    "Codex %s keeps the judge budget and redacts CLI diagnostics",
    async (scenario) => {
      if (scenario === "timeout") process.env.DISPUTE_AI_TIMEOUT_MS = "1600";
      const script = join(directory, "codex");
      const command =
        scenario === "timeout"
          ? "exec /bin/sleep 10"
          : scenario === "invalid"
            ? "echo '{}'"
            : "echo 'Not logged in: private data' >&2\nexit 1";
      await writeFile(
        script,
        `#!/bin/sh
/bin/cat >/dev/null
${command}
`,
      );
      await run();
      expect(await row()).toMatchObject({ aiStatus: "COMPLETED", aiReport: { degraded: true } });
      expect(request).toHaveBeenCalledTimes(2);
      const audit = await prisma.aILog.findFirstOrThrow({ where: { disputeId, provider: "codex" } });
      expect(audit.status).toBe("ERROR");
      expect(audit.errorMessage).not.toContain("private data");
      if (scenario === "unauthenticated") expect(audit.errorMessage).toBe("Codex login required");
      if (scenario === "timeout") expect(audit.errorMessage).toContain("timed out");
    },
  );

  test("missing Codex CLI degrades the report", async () => {
    await rm(join(directory, "codex"));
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
