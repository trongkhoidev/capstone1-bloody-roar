// @vitest-environment node
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { prisma, probeCallHash, probeVersion } from "@bloody-roar/database";
import { BugBriefV2, briefHash } from "@bloody-roar/shared/testgen";
import { execute, loadSchema } from "./graphql-execute";
import { releasedSourceSecurity } from "./helpers/source-security";

const address = () => `0x${randomBytes(20).toString("hex")}`;
const quote = "VIP pays 100 basis points out of 10000 and the minimum fee of 50 cents never applies to VIP";
const call = (amount: string, tier: string) => ({ file: "src/fees.ts", export: "computeFee", args: [amount, JSON.stringify(tier)] });
const candidate = (id: string, extra: Record<string, unknown>) => ({
  id, obligation: "O-1", partition: `partition ${id}`, kind: "bug", target: call("49", "VIP"), condition: "a VIP amount", observable: "the fee",
  hypothesis: `hypothesis ${id}`, reason: "protects the rule", technique: "decision_table", ...extra,
});
const plan = {
  behavior: { summary: "Fees are basis points", validInputs: "cents", preconditions: "none", observable: "fee" },
  impact: { level: "low", reasons: ["money"], affected: ["fees"], evidence: ["report"], confidence: "high" },
  obligations: [{ id: "O-1", text: "VIP never pays the minimum", priority: "high", technique: "decision_table" }],
  candidates: [
    candidate("SC-1", { expected: "0", expectedSource: { type: "rule", quote, appliesWhen: "VIP, 49 cents", derivation: "floor($1 * 100 / 10000)" } }),
    candidate("SC-2", { target: call("5000", "VIP"), expected: "50", expectedSource: { type: "rule", quote, appliesWhen: "VIP, 5000 cents" } }),
    candidate("SC-3", { target: call("0", "STANDARD"), expectedSource: { type: "open", question: "What is the fee for zero?", readings: [{ expected: "0", because: "nothing to charge" }, { expected: "50", because: "minimum applies" }] } }),
  ],
  gaps: [], notRead: [],
};
const PLAN = "query($i:String!){testPlan(issueId:$i){id plan review confirmations report}}";
const CONFIRM = "mutation($i:String!,$p:String!,$c:String!,$e:String!){confirmPlanExpected(issueId:$i,planId:$p,candidateId:$c,expected:$e){review confirmations}}";
const START = "mutation($i:String!,$c:Boolean,$r:Boolean){startTestGeneration(issueId:$i,coverage:$c,replan:$r){id status}}";

describe.skipIf(!process.env.TEST_DATABASE_URL)("coverage plan on the test database", () => {
  let owner: Awaited<ReturnType<typeof prisma.user.create>>, other: typeof owner, tokenId = "", issueId = "";
  const as = (user: typeof owner) => ({ user, db: prisma });
  beforeAll(async () => {
    assertTestDatabase(process.env.TEST_DATABASE_URL);
    await loadSchema();
    owner = await prisma.user.create({ data: { walletAddress: address(), role: "CLIENT" } });
    other = await prisma.user.create({ data: { walletAddress: address(), role: "CLIENT" } });
    tokenId = (await prisma.token.create({ data: { name: "Plan", symbol: "PLN", address: address(), decimals: 6, chainId: 31337 } })).id;
    const description = `computeFee: ${quote}.`;
    const issue = await prisma.issue.create({ data: { title: "Fee plan", description, category: "BUG_FIX", clientId: owner.id, tokenId, bountyAmount: "100", requiredSkills: [] } });
    issueId = issue.id;
    const source = await prisma.sourceSnapshot.create({ data: { ...releasedSourceSecurity, issueId, status: "READY", framework: "VITEST", sha256: "b".repeat(64), storagePath: "/tmp/plan.tar.gz", fileTree: [{ path: "src/fees.ts", size: 10 }], skeleton: {} } });
    const probe = await prisma.bugProbe.create({ data: { issueId, ownerId: owner.id, snapshotId: source.id, sourceAttempt: source.attempt, framework: "VITEST", sourceSha256: "b".repeat(64), version: probeVersion, call: call("1000", "VIP"), callHash: probeCallHash(call("1000", "VIP")), status: "DONE", actual: "50" } });
    const brief = BugBriefV2.parse({ version: 2, kind: "BUG", description, examples: [{ id: "EX-1", kind: "bug", call: call("1000", "VIP"), probeId: probe.id, actualSource: "probe", actual: "50", expected: "10" }] });
    await prisma.issue.update({ where: { id: issueId }, data: { brief, briefHash: briefHash(brief) } });
    await prisma.testPlan.create({ data: { issueId, briefHash: briefHash(brief), sourceSha256: "b".repeat(64), plan } });
  }, 60_000);
  afterAll(async () => {
    await prisma.issue.deleteMany({ where: { id: issueId } });
    await prisma.token.deleteMany({ where: { id: tokenId } });
    await prisma.user.deleteMany({ where: { id: { in: [owner.id, other.id] } } });
    await prisma.$disconnect();
  }, 60_000);

  it("shows the plan with what each case waits for, to the owner only", async () => {
    expect((await execute(PLAN, as(other), { i: issueId })).errors?.[0]?.extensions?.code).toBe("FORBIDDEN");
    const result = await execute(PLAN, as(owner), { i: issueId });
    expect(result.errors).toBeUndefined();
    const { review } = (result.data!.testPlan as { review: string });
    const parsed = JSON.parse(review);
    expect(parsed.selected).toEqual([]);
    expect(parsed.range).toEqual([5, 8]);
    const report = JSON.parse((result.data!.testPlan as { report: string }).report);
    expect(report).toMatchObject({ planned: 1, verified: 0, needsInfo: 3, notRun: 1, severity: "low" });
    expect(report.uncovered.map((item: { id: string }) => item.id)).toEqual(["O-1"]);
    expect(parsed.decisions.map((item: { id: string; status: string; reason?: string }) => [item.id, item.status, item.reason])).toEqual([
      ["SC-1", "needs_confirmation", "DERIVATION_REQUIRES_REVIEW"], ["SC-2", "needs_confirmation", "NO_DERIVATION"], ["SC-3", "needs_info", undefined],
    ]);
  });

  it("stores a client's concrete expected value and refuses cases that wait for nothing", async () => {
    const run = async (candidateId: string, expected: string, user = owner) => execute(CONFIRM, as(user), { i: issueId, p: (await prisma.testPlan.findUniqueOrThrow({ where: { issueId } })).id, c: candidateId, e: expected });
    expect((await run("SC-2", "50", other)).errors?.[0]?.extensions?.code).toBe("FORBIDDEN");
    expect((await run("SC-1", "0")).errors).toBeUndefined();
    expect((await run("SC-1", "0")).errors?.[0]?.extensions?.code).toBe("BAD_USER_INPUT");
    expect((await run("SC-2", "fee(100) + 1")).errors?.[0]?.extensions?.code).toBe("BAD_USER_INPUT");
    const confirmed = await run("SC-2", "50");
    expect(confirmed.errors).toBeUndefined();
    const data = confirmed.data!.confirmPlanExpected as { review: string; confirmations: string };
    expect(JSON.parse(data.confirmations)).toEqual({ "SC-1": "0", "SC-2": "50" });
    expect(JSON.parse(data.review).decisions[1]).toMatchObject({ id: "SC-2", status: "eligible", basis: "client", expected: "50" });
    expect(JSON.parse(data.review).selected).toEqual(["SC-1", "SC-2"]);
    const withAnswer = await run("SC-3", "0");
    expect(JSON.parse((withAnswer.data!.confirmPlanExpected as { review: string }).review).selected).toEqual(["SC-1", "SC-2", "SC-3"]);
  });

  it("starts a coverage run by default for a call brief, can skip it, and replan drops the stored plan", async () => {
    const run = await execute(START, as(owner), { i: issueId, c: false });
    expect(run.errors, JSON.stringify(run.errors)).toBeUndefined();
    expect(await prisma.testGenRun.findFirstOrThrow({ where: { issueId }, orderBy: { createdAt: "desc" } })).toMatchObject({ coverage: false });
    await prisma.testGenRun.updateMany({ where: { issueId }, data: { status: "FAILED" } });
    const planned = await execute(START, as(owner), { i: issueId, r: true });
    expect(planned.errors, JSON.stringify(planned.errors)).toBeUndefined();
    expect(await prisma.testGenRun.findFirstOrThrow({ where: { issueId }, orderBy: { createdAt: "desc" } })).toMatchObject({ coverage: true });
    expect(await prisma.testPlan.count({ where: { issueId } })).toBe(0);
    expect((await execute(PLAN, as(owner), { i: issueId })).data?.testPlan).toBeNull();
  });

  it("refuses an answer sent from a tab that shows an older plan, and keeps a stale case from counting as covered", async () => {
    const hashes = (await prisma.issue.findUniqueOrThrow({ where: { id: issueId } })).briefHash!;
    const oldPlan = await prisma.testPlan.create({ data: { issueId, briefHash: hashes, sourceSha256: "b".repeat(64), plan } });
    await prisma.testPlan.delete({ where: { id: oldPlan.id } });
    const newPlan = await prisma.testPlan.create({ data: { issueId, briefHash: hashes, sourceSha256: "b".repeat(64), plan } });
    const answer = (planId: string) => execute(CONFIRM, as(owner), { i: issueId, p: planId, c: "SC-2", e: "50" });
    expect((await answer(oldPlan.id)).errors?.[0]?.extensions?.code).toBe("CONFLICT");
    expect((await prisma.testPlan.findUniqueOrThrow({ where: { id: newPlan.id } })).confirmations).toEqual({});
    expect((await answer(newPlan.id)).errors).toBeUndefined();

    const base = { issueId, source: "AI" as const, title: "SC-2 case", description: "a derived case", given: "a VIP amount", when: "the fee is computed", then: "the fee is zero", criterionRef: "SC-2" };
    const stale = await prisma.testCase.create({ data: { ...base, validation: { planId: oldPlan.id, rerun: "stable", briefHash: hashes, sourceSha256: "b".repeat(64) } } });
    const read = async () => JSON.parse(((await execute(PLAN, as(owner), { i: issueId })).data!.testPlan as { report: string }).report);
    expect(await read()).toMatchObject({ verified: 0, unconfirmed: 0 });
    await prisma.testCase.update({ where: { id: stale.id }, data: { validation: { planId: newPlan.id, rerun: "budget", briefHash: hashes, sourceSha256: "b".repeat(64) } } });
    expect(await read()).toMatchObject({ verified: 0, unconfirmed: 1 });
    await prisma.testCase.delete({ where: { id: stale.id } });
  });
});
