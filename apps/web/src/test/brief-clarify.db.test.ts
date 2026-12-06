// @vitest-environment node
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { prisma } from "@bloody-roar/database";
import { execute, loadSchema } from "./graphql-execute";

const { completeAI } = vi.hoisted(() => ({ completeAI: vi.fn() }));
vi.mock("../ai/model-router", async () => ({ ...(await vi.importActual<Record<string, unknown>>("../ai/model-router")), completeAI }));
vi.mock("../lib/source-archive", async () => ({ ...(await vi.importActual<Record<string, unknown>>("../lib/source-archive")), focusedSourceContext: async () => "--- src/fee.ts ---\nexport const fee = (a: number) => a * 0.02;" }));

const address = () => `0x${randomBytes(20).toString("hex")}`;
const CLARIFY = `mutation($issueId: String!, $brief: String!) { clarifyBugBrief(issueId: $issueId, brief: $brief) }`;
const vague = JSON.stringify({ actual: "Cannot login", expected: "Can login", steps: ["login"], examples: [], focusFiles: ["src/fee.ts"] });
const reply = (questions: unknown[]) => completeAI.mockResolvedValueOnce({ text: JSON.stringify({ questions }), model: "mock", provider: "mock", latencyMs: 1, promptTokens: null, completionTokens: null, cacheHitTokens: null, status: "SUCCESS" });

describe.skipIf(!process.env.TEST_DATABASE_URL)("clarifyBugBrief on the test database", () => {
  let owner: Awaited<ReturnType<typeof prisma.user.create>>, other: typeof owner, tokenId = "", issueId = "";
  const run = (user: typeof owner, brief = vague, id = issueId) => execute(CLARIFY, { user, db: prisma }, { issueId: id, brief });
  beforeAll(async () => {
    assertTestDatabase(process.env.TEST_DATABASE_URL);
    await loadSchema();
    owner = await prisma.user.create({ data: { walletAddress: address(), role: "CLIENT" } });
    other = await prisma.user.create({ data: { walletAddress: address(), role: "CLIENT" } });
    tokenId = (await prisma.token.create({ data: { name: "Clarify", symbol: "CLR", address: address(), decimals: 6, chainId: 31337 } })).id;
    issueId = (await prisma.issue.create({ data: { title: "Login fails", description: "Fee is wrong at checkout", category: "BUG_FIX", clientId: owner.id, tokenId, bountyAmount: "100", requiredSkills: [] } })).id;
    await prisma.sourceSnapshot.create({ data: { issueId, status: "READY", framework: "VITEST", fileTree: [{ path: "src/fee.ts", size: 42 }], skeleton: {} } });
  }, 60_000);
  afterAll(async () => {
    await prisma.issue.deleteMany({ where: { id: issueId } });
    await prisma.token.deleteMany({ where: { id: tokenId } });
    await prisma.user.deleteMany({ where: { id: { in: [owner.id, other.id] } } });
    await prisma.$disconnect();
  }, 60_000);

  it("returns picked-answer questions and drops invented files", async () => {
    reply([
      { question: "What does fee(100) return today?", target: "example", options: [{ label: "2 instead of 2.5", example: { input: "fee(100)", expected: "2.5", actual: "2" } }, { label: "0", example: { input: "fee(100)", expected: "2.5", actual: "0" } }] },
      { question: "Which file holds the fee?", target: "focusFile", options: [{ label: "src/fee.ts" }, { label: "src/ghost.ts" }] },
    ]);
    const result = await run(owner);
    expect(result.errors).toBeUndefined();
    const questions = JSON.parse((result.data as { clarifyBugBrief: string }).clarifyBugBrief);
    expect(questions).toHaveLength(1);
    expect(questions[0].options.map((option: { label: string }) => option.label)).toEqual(["2 instead of 2.5", "0"]);
    const sent = JSON.stringify(completeAI.mock.calls.at(-1)![0].messages);
    expect(sent).toContain("<brief>");
    expect(sent).toContain("Cannot login");
    expect(sent).toContain("a * 0.02");
  });

  it("only lets the owner of an open bug fix with a ready source ask", async () => {
    expect((await run(other)).errors?.[0]?.extensions?.code).toBe("FORBIDDEN");
    expect((await run(owner, "not json")).errors?.[0]?.extensions?.code).toBe("BAD_USER_INPUT");
    await prisma.issue.update({ where: { id: issueId }, data: { category: "FEATURE" } });
    expect((await run(owner)).errors?.[0]?.extensions?.code).toBe("BAD_USER_INPUT");
    await prisma.issue.update({ where: { id: issueId }, data: { category: "BUG_FIX" } });
  });

  it("suggests only calls inside the saved snapshot without accepting a model-supplied actual", async () => {
    const call = { file: "src/fee.ts", export: "fee", args: ["100"] };
    completeAI.mockResolvedValueOnce({ text: JSON.stringify({ calls: [call, { ...call, file: "missing.ts" }, { ...call, args: ["101"], actual: "9" }] }) });
    const mutation = "mutation($id:String!){suggestBugCalls(issueId:$id,description:\"Fee rounds down at checkout\")}";
    const denied = await execute(mutation, { user: other, db: prisma }, { id: issueId });
    expect(denied.errors?.[0]?.extensions?.code).toBe("FORBIDDEN");
    const result = await execute(mutation, { user: owner, db: prisma }, { id: issueId });
    expect(result.errors).toBeUndefined();
    expect(JSON.parse(String(result.data?.suggestBugCalls))).toEqual({ calls: [call] });
  });

  it("reports an unsupported AI reply instead of returning junk", async () => {
    completeAI.mockResolvedValueOnce({ text: "{\"questions\":\"none\"}", model: "mock", provider: "mock", latencyMs: 1, promptTokens: null, completionTokens: null, cacheHitTokens: null, status: "SUCCESS" });
    expect((await run(owner)).errors?.[0]?.extensions?.code).toBe("AI_INVALID_RESPONSE");
  });
});
