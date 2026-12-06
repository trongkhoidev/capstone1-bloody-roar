// @vitest-environment node
import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { prisma } from "@bloody-roar/database";
import { localUploadPath } from "../lib/storage";
import { execute, loadSchema } from "./graphql-execute";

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
    await prisma.sourceSnapshot.create({ data: { issueId, status: "READY", framework: "VITEST", sha256: "a".repeat(64), storagePath: "fixture.zip", fileTree: [{ path: "src/fee.ts", size: 42 }], skeleton: {} } });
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
      { ...call, file: "src/ghost.ts" },
    ] });
    const result = await data(await analyze());
    expect(result.calls).toEqual([
      { ...call, expected: "2.5", quote: "should return 2.5" },
      { ...call, args: ["200"] },
      { ...call, args: ["300"] },
      { ...call, args: ["400"] },
    ]);
    expect(result.images).toEqual({ count: 0, status: "NONE" });
    const sent = JSON.stringify(completeAI.mock.calls[0]![0].messages);
    expect(completeAI.mock.calls[0]![0].task).toBe("TESTGEN");
    for (const text of ["Checkout fee is wrong", "rounded down to a whole number", "TypeScript", expectedResult, "Math.floor"]) expect(sent).toContain(text);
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

  it("rate limits analysis", async () => {
    visionKeys(false);
    completeAI.mockResolvedValue({ text: JSON.stringify({ calls: [call] }) });
    const codes: unknown[] = [];
    for (let i = 0; i < 12; i += 1) codes.push((await analyze()).errors?.[0]?.extensions?.code);
    expect(codes).toContain("RATE_LIMITED");
  });
});
