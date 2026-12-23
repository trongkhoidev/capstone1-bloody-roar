// @vitest-environment node
import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { prisma } from "@bloody-roar/database";
import { localUploadPath } from "../lib/storage";
import { openTestgenSession } from "../lib/testgen-session";
import { execute, loadSchema } from "./graphql-execute";
import { releasedSourceSecurity } from "./helpers/source-security";

const { completeAI } = vi.hoisted(() => ({ completeAI: vi.fn() }));
vi.mock("../ai/model-router", async () => ({ ...(await vi.importActual<Record<string, unknown>>("../ai/model-router")), completeAI }));
vi.mock("../lib/source-archive", async () => ({ ...(await vi.importActual<Record<string, unknown>>("../lib/source-archive")), focusedSourceContext: async () => "--- src/fee.ts ---\nexport const fee = (a: number) => Math.floor(a * 0.025);" }));

const address = () => `0x${randomBytes(20).toString("hex")}`;
const reply = (body: unknown) => completeAI.mockResolvedValueOnce({ text: typeof body === "string" ? body : JSON.stringify(body), model: "mock", provider: "mock", latencyMs: 1, promptTokens: null, completionTokens: null, cacheHitTokens: null, status: "SUCCESS" });
const ANALYZE = "mutation($i:String!,$e:String!,$n:Boolean){analyzeBugForTests(issueId:$i,expectedResult:$e,ignoreImages:$n)}";
const NORMALIZE = "mutation($i:String!,$c:String!,$t:String!){normalizeExpected(issueId:$i,call:$c,text:$t)}";
const CONFIRM = "mutation($i:String!,$e:String!,$r:String){confirmBugBriefV2(issueId:$i,description:\"Fee is rounded down\",examples:$e,expectedResult:$r){errors briefHash}}";
const call = { file: "src/fee.ts", export: "fee", args: ["100"] };
const expectedResult = "fee(100) should return 2.5, not 2";
const visionKeys = (on: boolean) => {
  for (const name of ["AI_BASE_URL", "AI_MODEL_VISION", "GROQ_API_KEY", "GROQ_MODEL_VISION", "OPENAI_API_KEY", "DEEPSEEK_API_KEY"]) vi.stubEnv(name, "");
  if (on) vi.stubEnv("DEEPSEEK_API_KEY", "deepseek-test-key");
};

describe.skipIf(!process.env.TEST_DATABASE_URL)("analyzeBugForTests on the test database", () => {
  let owner: Awaited<ReturnType<typeof prisma.user.create>>, other: typeof owner, tokenId = "", issueId = "";
  const imageKey = `test-${randomUUID()}/screen.png`;
  const analyze = (user = owner, e = expectedResult, n?: boolean) => execute(ANALYZE, { user, db: prisma }, { i: issueId, e, n });
  const data = async (result: Awaited<ReturnType<typeof analyze>>) => {
    expect(result.errors).toBeUndefined();
    return JSON.parse(String(result.data?.analyzeBugForTests));
  };

  beforeAll(async () => {
    assertTestDatabase(process.env.TEST_DATABASE_URL);
    await loadSchema();
    owner = await prisma.user.create({ data: { walletAddress: address(), role: "CLIENT" } });
    other = await prisma.user.create({ data: { walletAddress: address(), role: "CLIENT" } });
    tokenId = (await prisma.token.create({ data: { name: "Analyze", symbol: "ANZ", address: address(), decimals: 6, chainId: 31337 } })).id;
    issueId = (await prisma.issue.create({ data: { title: "Checkout fee is wrong", description: "The checkout fee is rounded down to a whole number.", category: "BUG_FIX", clientId: owner.id, tokenId, bountyAmount: "100", requiredSkills: ["TypeScript"] } })).id;
    await prisma.sourceSnapshot.create({ data: { ...releasedSourceSecurity, issueId, status: "READY", framework: "VITEST", sha256: "a".repeat(64), storagePath: "fixture.zip", fileTree: [{ path: "src/fee.ts", size: 42 }], skeleton: {} } });
  }, 60_000);
  afterEach(() => { completeAI.mockReset(); vi.unstubAllEnvs(); });
  afterAll(async () => {
    await rm(path.dirname(localUploadPath(imageKey)!.destination), { recursive: true, force: true });
    await prisma.issue.deleteMany({ where: { id: issueId } });
    await prisma.token.deleteMany({ where: { id: tokenId } });
    await prisma.user.deleteMany({ where: { id: { in: [owner.id, other.id] } } });
    await prisma.$disconnect();
  }, 60_000);

  it("keeps a suggested expected literal only when its quote is the client's own words", async () => {
    visionKeys(false);
    reply({ calls: [
      { ...call, expected: "2.5", quote: "should return 2.5" },
      { ...call, args: ["200"], expected: "5", quote: "fee(200) should return 5" },
      { ...call, args: ["300"], expected: "Math.round(7.5)", quote: "fee(100)" },
      { ...call, args: ["400"], expected: "10" },
      { ...call, args: ["500"], expected: "1", quote: "1" },
      { ...call, file: "src/ghost.ts" },
    ] });
    const result = await data(await analyze());
    expect(result.calls).toEqual([
      { ...call, expected: "2.5", quote: "should return 2.5" },
      { ...call, args: ["200"] },
      { ...call, args: ["300"] },
      { ...call, args: ["400"] },
      { ...call, args: ["500"] },
    ]);
    expect(result.images).toEqual({ count: 0, status: "NONE" });
    const sent = JSON.stringify(completeAI.mock.calls[0]![0].messages);
    expect(completeAI.mock.calls[0]![0].task).toBe("TESTGEN");
    for (const text of ["Checkout fee is wrong", "rounded down to a whole number", "TypeScript", expectedResult, "Math.floor"]) expect(sent).toContain(text);
  });

  it("passes display-only suspect and fields through even when expected is dropped", async () => {
    visionKeys(false);
    reply({ calls: [
      { ...call, expected: "2.5", quote: "not in the client's words", suspect: "You said fee(100) returns 2 instead of 2.5", fields: ["accepted", "score"] },
      { ...call, args: ["9"], suspect: "x".repeat(400), fields: Array.from({ length: 11 }, (_, i) => `f${i}`) },
    ] });
    const result = await data(await analyze());
    expect(result.calls).toEqual([{ ...call, suspect: "You said fee(100) returns 2 instead of 2.5", fields: ["accepted", "score"] }, { ...call, args: ["9"] }]);
    expect(result.failures ?? []).toHaveLength(0);
  });

  it("lets the model infer expected from prose but still demands the client's own words as quote", async () => {
    visionKeys(false);
    const prose = "Off-topic transcripts must be rejected, even when the score is borderline";
    reply({ calls: [
      { ...call, args: ["1"], expected: "false", quote: "Off-topic transcripts must be rejected" },
      { ...call, args: ["2"], expected: "false", quote: "must be rejected by the moon" },
    ] });
    const result = await data(await analyze(owner, prose));
    expect(result.calls).toEqual([{ ...call, args: ["1"], expected: "false", quote: "Off-topic transcripts must be rejected" }, { ...call, args: ["2"] }]);
    const system = completeAI.mock.calls[0]![0].messages[0].content as string;
    expect(system).toContain("or make it follow");
    expect(system).not.toContain("Never guess expected values");
  });

  it("reads attached screenshots through a vision provider and masks what it saw", async () => {
    const local = localUploadPath(imageKey)!;
    await mkdir(path.dirname(local.destination), { recursive: true });
    await writeFile(local.destination, Buffer.from("iVBORw0KGgo=", "base64"));
    await prisma.attachment.create({ data: { issueId, uploaderId: owner.id, fileName: "screen.png", fileUrl: `http://localhost/api/uploads?key=${encodeURIComponent(imageKey)}`, fileSize: 8, fileMime: "image/png", purpose: "ISSUE_IMAGE", status: "ATTACHED" } });
    await prisma.attachment.create({ data: { issueId, uploaderId: owner.id, fileName: "proof.png", fileUrl: "http://localhost/api/uploads?key=x%2Fproof.png", fileSize: 8, fileMime: "image/png", purpose: "EVIDENCE", status: "ATTACHED" } });
    visionKeys(true);
    reply("Ticket T-881 fee shows 2. Contact ops@example.com");
    reply({ calls: [call], imageQuestion: "Your screenshot shows a fee of 2. Same bug?" });
    const result = await data(await analyze());
    expect(result.images).toEqual({ count: 1, status: "READ" });
    expect(result.imageQuestion).toBe("Your screenshot shows a fee of 2. Same bug?");
    const vision = completeAI.mock.calls[0]![0];
    expect(vision.task).toBe("VISION");
    expect(JSON.stringify(vision.messages)).toContain("data:image/png;base64,iVBORw0KGgo=");
    const prompt = JSON.stringify(completeAI.mock.calls[1]![0].messages);
    expect(prompt).toContain("Ticket T-881 fee shows 2");
    expect(prompt).not.toContain("ops@example.com");

    reply({ calls: [call] });
    const ignored = await data(await analyze(owner, expectedResult, true));
    expect(ignored.images).toEqual({ count: 1, status: "IGNORED" });
    expect(completeAI.mock.calls.at(-1)![0].task).toBe("TESTGEN");
    expect(completeAI).toHaveBeenCalledTimes(3);
  });

  it("keeps going when no provider can read images", async () => {
    visionKeys(false);
    reply({ calls: [call] });
    const result = await data(await analyze());
    expect(result.images).toEqual({ count: 1, status: "UNAVAILABLE" });
    expect(result.calls).toEqual([call]);
    expect(completeAI).toHaveBeenCalledTimes(1);
  });

  it("returns NEEDS_SETUP when the model finds nothing it can run", async () => {
    visionKeys(false);
    reply({ calls: [], reason: "NEEDS_SETUP" });
    expect(await data(await analyze())).toMatchObject({ calls: [], reason: "NEEDS_SETUP" });
  });

  it("only lets the owner of an open bug fix with a ready source analyze", async () => {
    expect((await analyze(other)).errors?.[0]?.extensions?.code).toBe("FORBIDDEN");
    expect((await analyze(owner, " ")).errors?.[0]?.extensions?.code).toBe("BAD_USER_INPUT");
    await prisma.issue.update({ where: { id: issueId }, data: { category: "FEATURE" } });
    expect((await analyze()).errors?.[0]?.extensions?.code).toBe("BAD_USER_INPUT");
    await prisma.issue.update({ where: { id: issueId }, data: { category: "BUG_FIX" } });
    await prisma.sourceSnapshot.update({ where: { issueId }, data: { status: "PROCESSING" } });
    expect((await analyze()).errors?.[0]?.extensions?.code).toBe("BAD_USER_INPUT");
    await prisma.sourceSnapshot.update({ where: { issueId }, data: { status: "READY" } });
    expect(completeAI).not.toHaveBeenCalled();
  });

  it("turns a typed answer into a literal and refuses anything that is not one", async () => {
    reply({ literal: "2.5" });
    const ok = await execute(NORMALIZE, { user: owner, db: prisma }, { i: issueId, c: JSON.stringify(call), t: "two and a half" });
    expect(ok.errors).toBeUndefined();
    expect(ok.data?.normalizeExpected).toBe("2.5");
    expect(JSON.stringify(completeAI.mock.calls[0]![0].messages)).toContain("two and a half");
    reply({ literal: "Math.round(2.5)" });
    expect((await execute(NORMALIZE, { user: owner, db: prisma }, { i: issueId, c: JSON.stringify(call), t: "round it" })).errors?.[0]?.extensions?.code).toBe("AI_INVALID_RESPONSE");
    expect((await execute(NORMALIZE, { user: other, db: prisma }, { i: issueId, c: JSON.stringify(call), t: "2.5" })).errors?.[0]?.extensions?.code).toBe("FORBIDDEN");
    expect((await execute(NORMALIZE, { user: owner, db: prisma }, { i: issueId, c: JSON.stringify({ ...call, file: "src/ghost.ts" }), t: "2.5" })).errors?.[0]?.extensions?.code).toBe("BAD_USER_INPUT");
  });

  it("stores the expected result with the confirmed examples and rejects a stale probe", async () => {
    const probe = await prisma.bugProbe.findFirst({ where: { issueId } }) ?? (await execute("mutation($i:String!,$c:String!){enqueueBugProbes(issueId:$i,calls:$c){id}}", { user: owner, db: prisma }, { i: issueId, c: JSON.stringify([call]) }), await prisma.bugProbe.findFirstOrThrow({ where: { issueId } }));
    await prisma.bugProbe.update({ where: { id: probe.id }, data: { status: "DONE", actual: "2" } });
    const examples = JSON.stringify([{ id: "EX-1", kind: "bug", call, probeId: probe.id, expected: "2.5" }]);
    const confirmed = await execute(CONFIRM, { user: owner, db: prisma }, { i: issueId, e: examples, r: expectedResult });
    expect(confirmed.errors).toBeUndefined();
    expect((await prisma.issue.findUniqueOrThrow({ where: { id: issueId } })).brief).toMatchObject({ version: 2, expectedResult, examples: [{ actual: "2", expected: "2.5" }] });
    await prisma.sourceSnapshot.update({ where: { issueId }, data: { attempt: { increment: 1 } } });
    expect((await execute(CONFIRM, { user: owner, db: prisma }, { i: issueId, e: examples, r: expectedResult })).errors?.[0]?.extensions?.code).toBe("STALE_PROBE");
  });

  const admin = () => ({ ...owner, role: "ADMIN" as const });
  it("accepts a quote from the description and drops a screenshot question when no screenshot was read", async () => {
    visionKeys(false);
    reply({ calls: [{ ...call, expected: "2", quote: "rounded down to a whole number" }], imageQuestion: "Same bug?" });
    const result = await data(await analyze(admin()));
    expect(result.calls).toEqual([{ ...call, expected: "2", quote: "rounded down to a whole number" }]);
    expect(result.images.status).toBe("UNAVAILABLE");
    expect(result.imageQuestion).toBeUndefined();
  });

  it("sends at most three attached, supported and small screenshots and survives a vision failure", async () => {
    const url = `http://localhost/api/uploads?key=${encodeURIComponent(imageKey)}`;
    const base = { issueId, uploaderId: owner.id, fileName: "s.png", fileUrl: url, fileSize: 8, fileMime: "image/png", purpose: "ISSUE_IMAGE" as const, status: "ATTACHED" as const };
    await prisma.attachment.createMany({ data: [
      { ...base, status: "PENDING" }, { ...base, fileMime: "image/svg+xml" }, { ...base, fileSize: 5_000_000 }, base, base, base,
    ] });
    visionKeys(true);
    reply("Fee shows 2");
    reply({ calls: [call] });
    const result = await data(await analyze(admin()));
    expect(result.images).toEqual({ count: 3, status: "READ" });
    const parts = completeAI.mock.calls[0]![0].messages[1].content as Array<{ type: string }>;
    expect(parts.filter((part) => part.type === "image_url")).toHaveLength(3);

    completeAI.mockRejectedValueOnce(new Error("vision down"));
    reply({ calls: [call] });
    const fallback = await data(await analyze(admin()));
    expect(fallback.images).toEqual({ count: 3, status: "UNAVAILABLE" });
    expect(fallback.calls).toEqual([call]);
  });

  it("rejects bad input before calling AI and reports AI failures by code", async () => {
    visionKeys(false);
    expect((await analyze(admin(), "x".repeat(2001))).errors?.[0]?.extensions?.code).toBe("BAD_USER_INPUT");
    expect((await execute(NORMALIZE, { user: admin(), db: prisma }, { i: issueId, c: JSON.stringify(call), t: "x".repeat(501) })).errors?.[0]?.extensions?.code).toBe("BAD_USER_INPUT");
    const typed = await execute(NORMALIZE, { user: admin(), db: prisma }, { i: issueId, c: JSON.stringify(call), t: " 2.5 " });
    expect(typed.data?.normalizeExpected).toBe("2.5");
    expect(completeAI).not.toHaveBeenCalled();
    reply("not json at all");
    reply("not json at all");
    expect(await data(await analyze(admin()))).toMatchObject({ calls: [], reason: "PROBES_REJECTED", failures: [{ label: "Probe response", error: expect.stringContaining("INVALID_RESPONSE") }] });
    completeAI.mockRejectedValueOnce(new Error("No AI provider is configured"));
    expect((await analyze(admin())).errors?.[0]?.extensions?.code).toBe("AI_UNAVAILABLE");
  });

  it("refuses calls when the source changes during analysis or the bounty is not open", async () => {
    visionKeys(false);
    completeAI.mockImplementationOnce(async () => {
      await prisma.sourceSnapshot.update({ where: { issueId }, data: { attempt: { increment: 1 } } });
      return { text: JSON.stringify({ calls: [call] }) };
    });
    expect((await analyze(admin())).errors?.[0]?.extensions?.code).toBe("CONFLICT");
    await prisma.issue.update({ where: { id: issueId }, data: { status: "IN_PROGRESS" } });
    expect((await analyze(admin())).errors?.[0]?.extensions?.code).toBe("BAD_USER_INPUT");
    await prisma.issue.update({ where: { id: issueId }, data: { status: "OPEN" } });
  });

  it("needs a bug example, masks the stored expected result and only starts on fresh probes", async () => {
    await execute("mutation($i:String!,$c:String!){enqueueBugProbes(issueId:$i,calls:$c,fresh:true){id}}", { user: admin(), db: prisma }, { i: issueId, c: JSON.stringify([call]) });
    const probe = await prisma.bugProbe.findFirstOrThrow({ where: { issueId, status: "QUEUED" }, orderBy: { createdAt: "desc" } });
    await prisma.bugProbe.update({ where: { id: probe.id }, data: { status: "DONE", actual: "2" } });
    const confirm = (examples: unknown[], r = expectedResult) => execute(CONFIRM, { user: admin(), db: prisma }, { i: issueId, e: JSON.stringify(examples), r });
    const guard = { id: "EX-1", kind: "guard", call, probeId: probe.id, expected: "2" };
    expect((await confirm([guard])).errors?.[0]?.extensions?.code).toBe("BAD_USER_INPUT");
    const bug = { id: "EX-1", kind: "bug", call, probeId: probe.id, expected: "2.5" };
    expect((await confirm([bug, { ...bug, expected: "3" }])).errors?.[0]?.extensions?.code).toBe("BAD_USER_INPUT");
    const saved = await confirm([bug], "fee(100) should return 2.5. Ask ops@example.com");
    expect(saved.errors).toBeUndefined();
    const brief = (await prisma.issue.findUniqueOrThrow({ where: { id: issueId } })).brief as { expectedResult: string };
    expect(brief.expectedResult).toContain("should return 2.5");
    expect(brief.expectedResult).not.toContain("ops@example.com");
    const START = "mutation($i:String!){startTestGeneration(issueId:$i){id status}}";
    await prisma.sourceSnapshot.update({ where: { issueId }, data: { attempt: { increment: 1 } } });
    expect((await execute(START, { user: admin(), db: prisma }, { i: issueId })).errors?.[0]?.extensions?.code).toBe("BAD_USER_INPUT");
  });

  it("keeps partial rejection and reports the exact expected source-literal field on one repair", async () => {
    visionKeys(false);
    reply({ calls: [call, { ...call, args: ["200"], expected: 30 }] });
    const partial = await data(await analyze(admin()));
    expect(partial.calls).toEqual([call]);
    expect(partial.failures).toEqual([expect.objectContaining({ error: expect.stringContaining("expected: Expected string, received number") })]);
    expect(completeAI).toHaveBeenCalledTimes(1);
    completeAI.mockClear();
    reply({ calls: [{ ...call, expected: 30 }] });
    reply({ calls: [{ ...call, expected: 30 }] });
    const rejected = await data(await analyze(admin()));
    expect(rejected.reason).toBe("PROBES_REJECTED");
    expect(rejected.failures[0].error).toContain("expected: Expected string, received number");
    expect(JSON.stringify(completeAI.mock.calls[1]![0].messages)).toContain("expected: Expected string, received number");
    expect(completeAI).toHaveBeenCalledTimes(2);
  });

  it("repairs output exhaustion once even when the partial reply happens to be valid JSON", async () => {
    visionKeys(false);
    completeAI.mockResolvedValueOnce({ text: JSON.stringify({ calls: [call] }), finishReason: "length" });
    reply({ calls: [call] });
    const result = await data(await analyze(admin()));
    expect(result.calls).toEqual([call]);
    expect(completeAI).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(completeAI.mock.calls[1]![0].messages)).toContain("OUTPUT_TRUNCATED");
    expect(completeAI.mock.calls[1]![0].messages[0].content).toContain("up to 3 probes");
  });

  it("keeps the first round's rejections and gives the retry more room when it is cut off", async () => {
    visionKeys(false);
    reply({ calls: [{ ...call, expected: 30 }] });
    completeAI.mockResolvedValueOnce({ text: "{\"calls\": [", finishReason: "length" });
    const result = await data(await analyze(admin()));
    expect(result.reason).toBe("PROBES_REJECTED");
    expect(result.failures.map((f: { error: string }) => f.error)).toEqual([expect.stringContaining("expected: Expected string, received number"), expect.stringMatching(/^OUTPUT_TRUNCATED: .*at most 3 short probes/)]);
    expect(completeAI.mock.calls.map(([args]) => args.maxTokens)).toEqual([2500, 4000]);
  });

  it("repairs an interrupted provider response before accepting its complete-looking probes", async () => {
    visionKeys(false);
    completeAI.mockResolvedValueOnce({ text: JSON.stringify({ calls: [call] }), finishReason: "content_filter" });
    reply({ calls: [call] });
    const result = await data(await analyze(admin()));
    expect(result.calls).toEqual([call]);
    expect(completeAI).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(completeAI.mock.calls[1]![0].messages)).toContain("OUTPUT_INCOMPLETE");
  });

  describe("incomplete oracle and fallback completions", () => {
    let completionUser: typeof owner, completionIssueId = "", criteriaIssueId = "", criteriaDraftId = "";
    beforeAll(async () => {
      completionUser = await prisma.user.create({ data: { walletAddress: address(), role: "ADMIN" } });
      completionIssueId = (await prisma.issue.create({ data: { title: "Completion boundary", description: "Fee should retain the confirmed decimal result", category: "BUG_FIX", clientId: completionUser.id, tokenId, bountyAmount: "100" } })).id;
      await prisma.sourceSnapshot.create({ data: { ...releasedSourceSecurity, issueId: completionIssueId, status: "READY", framework: "VITEST", sha256: "c".repeat(64), storagePath: "fixture.zip", fileTree: [{ path: "src/fee.ts", size: 42 }], skeleton: {} } });
      criteriaIssueId = (await prisma.issue.create({ data: { title: "Draft acceptance criteria", description: "Confirm the feature acceptance criteria", category: "FEATURE", clientId: completionUser.id, tokenId, bountyAmount: "100" } })).id;
      criteriaDraftId = (await prisma.testCase.create({ data: { issueId: criteriaIssueId, source: "AI", title: "Existing client-reviewed draft", description: "Keep this draft until a complete response is available", given: "A valid input", when: "The feature is executed", then: "The confirmed outcome remains", isApproved: false } })).id;
    });
    afterAll(async () => {
      await prisma.issue.deleteMany({ where: { id: { in: [completionIssueId, criteriaIssueId] } } });
      await prisma.user.deleteMany({ where: { id: completionUser.id } });
    });

    it.each(["length", "content_filter", "tool_calls"])("rejects incomplete expected normalization (%s)", async finishReason => {
      visionKeys(false);
      completeAI.mockResolvedValueOnce({ text: JSON.stringify({ literal: "2.5" }), finishReason });
      const result = await execute(NORMALIZE, { user: completionUser, db: prisma }, { i: completionIssueId, c: JSON.stringify(call), t: "two and a half" });
      expect(result.errors?.[0]?.extensions?.code).toBe("AI_INVALID_RESPONSE");
      expect(result.data?.normalizeExpected).toBeFalsy();
      expect(completeAI).toHaveBeenCalledTimes(1);
    });

    it.each(["length", "content_filter", "tool_calls"])("rejects an incomplete fallback brief (%s)", async finishReason => {
      visionKeys(false);
      completeAI.mockResolvedValueOnce({ text: JSON.stringify({ actual: "The fee is rounded down", expected: expectedResult, steps: ["Call fee(100)"], examples: [{ input: "fee(100)", expected: "2.5" }], focusFiles: ["src/fee.ts"] }), finishReason });
      const result = await execute("mutation($i:String!,$e:String!){draftBugBrief(issueId:$i,expectedResult:$e)}", { user: completionUser, db: prisma }, { i: completionIssueId, e: expectedResult });
      expect(result.errors?.[0]?.extensions?.code).toBe("AI_INVALID_RESPONSE");
      expect(result.data?.draftBugBrief).toBeFalsy();
      expect(completeAI).toHaveBeenCalledTimes(1);
    });

    it("accepts completed normalization and fallback output", async () => {
      visionKeys(false);
      completeAI.mockResolvedValueOnce({ text: JSON.stringify({ literal: "2.5" }), finishReason: "stop" });
      const normalized = await execute(NORMALIZE, { user: completionUser, db: prisma }, { i: completionIssueId, c: JSON.stringify(call), t: "two and a half" });
      expect(normalized.errors).toBeUndefined();
      expect(normalized.data?.normalizeExpected).toBe("2.5");
      completeAI.mockResolvedValueOnce({ text: JSON.stringify({ actual: "The fee is rounded down", expected: expectedResult, steps: ["Call fee(100)"], examples: [{ input: "fee(100)", expected: "2.5" }], focusFiles: ["src/fee.ts"] }), finishReason: "stop" });
      const drafted = await execute("mutation($i:String!,$e:String!){draftBugBrief(issueId:$i,expectedResult:$e)}", { user: completionUser, db: prisma }, { i: completionIssueId, e: expectedResult });
      expect(drafted.errors).toBeUndefined();
      expect(JSON.parse(String(drafted.data?.draftBugBrief))).toMatchObject({ expected: expectedResult, examples: [{ input: "fee(100)", expected: "2.5" }] });
    });

    it.each(["length", "content_filter", "tool_calls"])("rejects incomplete clarification (%s)", async finishReason => {
      visionKeys(false);
      completeAI.mockResolvedValueOnce({ text: JSON.stringify({ questions: [] }), finishReason });
      const brief = { actual: "The fee is rounded down", expected: expectedResult, steps: ["Call fee(100)"], examples: [], focusFiles: ["src/fee.ts"] };
      const result = await execute("mutation($i:String!,$b:String!){clarifyBugBrief(issueId:$i,brief:$b)}", { user: completionUser, db: prisma }, { i: completionIssueId, b: JSON.stringify(brief) });
      expect(result.errors?.[0]?.extensions?.code).toBe("AI_INVALID_RESPONSE");
      expect(result.data?.clarifyBugBrief).toBeFalsy();
    });

    it.each(["length", "content_filter", "tool_calls"])("never stores acceptance criteria from incomplete output (%s)", async finishReason => {
      visionKeys(false);
      const candidate = { title: "Valid acceptance criterion", description: "Client confirms this observable outcome", given: "A valid input", when: "The feature is executed", then: "The expected result is returned", priority: "NORMAL", isEdgeCase: false };
      completeAI.mockResolvedValueOnce({ text: JSON.stringify({ testCases: [candidate, candidate, candidate] }), finishReason });
      const result = await execute("mutation($i:String!){generateTestCases(issueId:$i){id}}", { user: completionUser, db: prisma }, { i: criteriaIssueId });
      expect(result.errors?.[0]?.extensions?.code).toBe("AI_INVALID_RESPONSE");
      expect(await prisma.testCase.count({ where: { issueId: criteriaIssueId } })).toBe(1);
      expect(await prisma.testCase.findUnique({ where: { id: criteriaDraftId } })).not.toBeNull();
    });
  });

  it("shows a source string argument as escaped JSON and identifies the invalid argument during repair", async () => {
    visionKeys(false);
    reply({ calls: [{ ...call, args: ["Hello World"] }] });
    reply({ calls: [{ ...call, args: ["Hello World"] }] });
    const result = await data(await analyze(admin()));
    expect(result.failures[0].error).toContain("args.0:");
    expect(completeAI.mock.calls[0]![0].messages[0].content).toContain(JSON.stringify({ file: "src/example.ts", export: "format_text", args: [JSON.stringify("Hello World")] }));
    expect(JSON.stringify(completeAI.mock.calls[1]![0].messages)).toContain("args.0:");
    expect(completeAI.mock.calls[0]![0].messages[0].content).not.toContain("asyncio.run");
  });

  it("keeps the field path when canonical import lifting exceeds the scenario schema", async () => {
    visionKeys(false);
    const source = await prisma.sourceSnapshot.findUniqueOrThrow({ where: { issueId } });
    await prisma.sourceSnapshot.update({ where: { issueId }, data: { framework: "PYTEST", fileTree: [{ path: "src/fee.py" }] } });
    const scenario = { title: "Calculate the fee", imports: ["fee", "helper", "value", "other"].map(name => ({ file: "src/fee.py", names: [name] })), body: "import math\nreturn fee(100)" };
    try {
      reply({ calls: [scenario] });
      reply({ calls: [scenario] });
      const result = await data(await analyze(admin()));
      expect(result.calls).toEqual([]);
      expect(result.failures[0].error).toContain("imports:");
      expect(JSON.stringify(completeAI.mock.calls[1]![0].messages)).toContain("imports:");
      expect(completeAI.mock.calls[0]![0].messages[0].content).toContain("The body already runs inside an async function: call async code with await. Never import asyncio or call asyncio.run.");
    } finally {
      await prisma.sourceSnapshot.update({ where: { issueId }, data: { framework: source.framework, fileTree: source.fileTree! } });
    }
  });

  it("keeps the full expected result and unknown fixture answers in symptom intake", async () => {
    visionKeys(false);
    const expected = "Login should open the dashboard. " + "Preserve the signed in session. ".repeat(25);
    reply({ calls: [], questions: [{ text: "Which actions fail and what error appears?" }] });
    const result = await data(await analyze(admin(), expected));
    expect(result.questions).toHaveLength(1);
    const messages = completeAI.mock.calls[0]![0].messages;
    expect(JSON.parse(messages[1].content).expectedResult).toBe(expected);
    expect(messages[0].content).toContain("symptoms");
    expect(messages[0].content).not.toContain("which function or file holds the bug");
  });

  it("enforces typed oracle confirmation at the API and preserves a legitimate type change", async () => {
    await execute("mutation($i:String!,$c:String!){enqueueBugProbes(issueId:$i,calls:$c,fresh:true){id}}", { user: admin(), db: prisma }, { i: issueId, c: JSON.stringify([call]) });
    const probe = await prisma.bugProbe.findFirstOrThrow({ where: { issueId, status: "QUEUED" }, orderBy: { createdAt: "desc" } });
    await prisma.bugProbe.update({ where: { id: probe.id }, data: { status: "DONE", actual: '\"0\"' } });
    const example = { id: "EX-1", kind: "bug", call, probeId: probe.id, expected: "1" };
    const confirm = (e: unknown) => execute(CONFIRM, { user: admin(), db: prisma }, { i: issueId, e: JSON.stringify([e]), r: "Return numeric one" });
    const held = await confirm(example);
    expect(held.errors).toBeUndefined();
    expect(held.data?.confirmBugBriefV2).toMatchObject({ briefHash: null, errors: [expect.stringContaining("ORACLE_TYPE_CONFIRMATION")] });
    expect((await confirm({ ...example, oracleConfirmation: { actual: '\"0\"', expected: "1", contract: "The public result must be a number, not text." } })).data?.confirmBugBriefV2).toMatchObject({ errors: [], briefHash: expect.any(String) });
  });

  it("redacts invalid probe diagnostics on partial success before returning them", async () => {
    visionKeys(false);
    reply({ calls: [call, { ...call, expected: 30, note: "ops@example.com" }] });
    const result = await data(await analyze(admin()));
    expect(result.calls).toEqual([call]);
    expect(result.failures).toHaveLength(1);
    expect(JSON.stringify(result.failures)).not.toContain("ops@example.com");
    expect(result.failures[0].error).toContain("expected: Expected string");
  });

  it("rejects a no-op hook through analysis, enqueue and direct confirmation", async () => {
    visionKeys(false);
    const noop = { title: "Render hook after timeout", imports: [{ file: "src/fee.ts", names: ["fee"] }], body: "return typeof fee;" };
    reply({ calls: [call, noop] });
    const result = await data(await analyze(admin()));
    expect(result.calls).toEqual([call]);
    expect(result.failures[0].error).toContain("NO_BEHAVIOR_OBSERVED");
    const enqueue = await execute("mutation($i:String!,$c:String!){enqueueBugProbes(issueId:$i,calls:$c){id}}", { user: admin(), db: prisma }, { i: issueId, c: JSON.stringify([noop]) });
    expect(enqueue.errors?.[0]?.extensions?.code).toBe("BAD_USER_INPUT");
    const confirm = await execute(CONFIRM, { user: admin(), db: prisma }, { i: issueId, e: JSON.stringify([{ id: "EX-1", kind: "bug", call: noop, probeId: "old-probe", expected: "1" }]) });
    expect(confirm.errors?.[0]?.extensions?.code).toBe("BAD_USER_INPUT");
  });

  const retryAnalysis = () => execute(
    "mutation($i:String!,$e:String!,$s:String!){analyzeBugForTests(issueId:$i,expectedResult:$e,session:$s)}",
    { user: owner, db: prisma },
    { i: issueId, e: expectedResult, s: openTestgenSession(owner.id, issueId) },
  );

  it("keeps offline Python scenarios when the provider note says no setup is needed", async () => {
    visionKeys(false);
    const snapshot = await prisma.sourceSnapshot.findUniqueOrThrow({ where: { issueId } });
    const file = "app/integrations/stt/local.py";
    await prisma.sourceSnapshot.update({ where: { issueId }, data: { framework: "PYTEST", fileTree: [{ path: file }] } });
    const scenario = { title: "Measure PCM budget", imports: [{ file, names: ["LocalWhisperService"] }], body: "class Model:\n    def transcribe(self, audio, **kwargs):\n        self.args = kwargs\n        return [], SimpleNamespace(duration=1)\nmodel = Model()\nawait LocalWhisperService(model).transcribe(bytes(32000))\nreturn model.args.get('max_new_tokens')" };
    try {
      reply({ calls: [scenario], setup: { capability: "http_provider", action: "No external setup is needed for an offline injected model; the probes above run locally." } });
      const result = await data(await retryAnalysis());
      expect(result.calls).toEqual([scenario]);
      expect(result.setup).toBeUndefined();
      expect(result.reason).toBeUndefined();
      const enqueue = await execute("mutation($i:String!,$c:String!,$s:String!){enqueueBugProbes(issueId:$i,calls:$c,session:$s){call}}", { user: owner, db: prisma }, { i: issueId, c: JSON.stringify(result.calls), s: result.session });
      expect(enqueue.errors).toBeUndefined();
      expect(JSON.stringify(enqueue.data)).toContain("python:types");
    } finally {
      await prisma.sourceSnapshot.update({ where: { issueId }, data: { framework: snapshot.framework, fileTree: snapshot.fileTree! } });
    }
  });

  it("requests a corrected probe once for a contradictory empty response", async () => {
    visionKeys(false);
    reply({ calls: [], reason: "NEEDS_SETUP", setup: { capability: "http_provider", action: "No external service is required." } });
    reply({ calls: [call] });
    const result = await data(await retryAnalysis());
    expect(result.calls).toEqual([call]);
    expect(result.setup).toBeUndefined();
    expect(completeAI).toHaveBeenCalledTimes(2);
  });

  it("keeps an actual HTTP dependency blocking substitute probes", async () => {
    visionKeys(false);
    const setup = { capability: "http_provider", action: "Provide an authenticated local HTTP fixture for the live request." };
    reply({ calls: [call], setup });
    expect(await data(await retryAnalysis())).toMatchObject({ calls: [], reason: "NEEDS_SETUP", setup });
  });

  it("returns an actionable missing capability instead of a substitute call", async () => {
    visionKeys(false);
    reply({ calls: [call], setup: { capability: "browser_storage", action: "Provide an isolated browser storage fixture and local session." } });
    const result = await data(await analyze(admin()));
    expect(result.calls).toEqual([]);
    expect(result.reason).toBe("NEEDS_SETUP");
    expect(result.setup).toEqual({ capability: "browser_storage", action: "Provide an isolated browser storage fixture and local session." });
  });

  it("routes a repeatedly rejected hook observation to a component and clock fixture", async () => {
    visionKeys(false);
    const snapshot = await prisma.sourceSnapshot.findUniqueOrThrow({ where: { issueId } });
    const hook = { title: "Wait for timeout", imports: [{ file: "src/hooks/use-progress.ts", names: ["useProgress"] }], body: "return typeof useProgress;" };
    await prisma.sourceSnapshot.update({ where: { issueId }, data: { fileTree: [{ path: "src/hooks/use-progress.ts" }], symbols: { useProgress: ["src/hooks/use-progress.ts"] } } });
    try {
      reply({ calls: [hook] });
      reply({ calls: [hook] });
      expect(await data(await analyze(admin(), "useProgress() should keep waiting until the next poll"))).toMatchObject({ calls: [], reason: "NEEDS_SETUP", setup: { capability: "component_clock", action: expect.stringContaining("deterministic clock") } });
    } finally { await prisma.sourceSnapshot.update({ where: { issueId }, data: { fileTree: snapshot.fileTree!, symbols: snapshot.symbols! } }); }
  });

  it("rate limits analysis", async () => {
    visionKeys(false);
    completeAI.mockResolvedValue({ text: JSON.stringify({ calls: [call] }) });
    const codes: unknown[] = [];
    for (let i = 0; i < 12; i += 1) codes.push((await analyze()).errors?.[0]?.extensions?.code);
    expect(codes).toContain("RATE_LIMITED");
  });
});
