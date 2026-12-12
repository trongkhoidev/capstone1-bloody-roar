// @vitest-environment node
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@bloody-roar/database";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { BugBrief, briefHash, testContentHash } from "@bloody-roar/shared/testgen";
import { execute, loadSchema } from "./graphql-execute";
import { releasedSourceSecurity } from "./helpers/source-security";

describe.skipIf(!process.env.TEST_DATABASE_URL)("reverifyTestCase on the test database", () => {
  let owner: Awaited<ReturnType<typeof prisma.user.create>>;
  let issueId = "", tokenId = "", budgetId = "", approvedId = "", legacyId = "", stableId = "";
  const sha = "a".repeat(64);
  const mutation = `mutation($id: String!) { reverifyTestCase(id: $id) { id status reverifyCaseId } }`;

  beforeAll(async () => {
    assertTestDatabase(process.env.TEST_DATABASE_URL);
    await loadSchema();
    owner = await prisma.user.create({ data: { walletAddress: `0x${randomBytes(20).toString("hex")}`, role: "CLIENT" } });
    tokenId = (await prisma.token.create({ data: { name: "Reverify", symbol: "RV", address: `0x${randomBytes(20).toString("hex")}`, decimals: 6, chainId: 31337 } })).id;
    const brief = BugBrief.parse({ kind: "BUG", actual: "The fee is too low for an amount of 100.", expected: "The fee should be 2.5 for an amount of 100.", steps: ["Call fee(100)"], focusFiles: ["src/fee.ts"], examples: [{ id: "EX-1", input: "fee(100)", actual: "2", expected: "2.5" }] });
    const hash = briefHash(brief);
    issueId = (await prisma.issue.create({ data: { title: "Reverify", description: "Re-run one case", category: "BUG_FIX", status: "OPEN", clientId: owner.id, tokenId, bountyAmount: "100", requiredSkills: [], brief, briefHash: hash } })).id;
    await prisma.sourceSnapshot.create({ data: { ...releasedSourceSecurity, issueId, status: "READY", framework: "VITEST", sha256: sha, storagePath: "/tmp/none.tar.gz", fileTree: [{ path: "src/fee.ts", size: 1 }] } });
    const run = await prisma.testGenRun.create({ data: { issueId, createdById: owner.id, briefHash: hash, sourceSha256: sha, status: "DONE" } });
    const base = { issueId, given: "g", when: "w", then: "t", description: "d", source: "AI" as const, generationRunId: run.id, criterionRef: "EX-1", testCode: "code", expectBaseFail: true, baseStatus: "failed", baseFailureKind: "ASSERTION" };
    budgetId = randomUUID();
    const testFilePath = "__bloodyroar__/a.test.ts";
    const template = { exampleId: "EX-1", title: "Test fee", given: "fee amount", when: "called", then: "fee checked", testFilePath, testCode: "expect(fee(100)).toBe(__BR_EXPECT__)", actualLiteral: "2", expectedLiteral: "2.5" };
    const testCode = "expect(fee(100)).toBe(2.5)";
    const evidence = { version: 1, kind: "bug", templateVersion: "legacy-generated-v1", template, briefHash: hash, sourceSha256: sha, exampleId: "EX-1", runId: run.id, caseId: budgetId, testFilePath, testSha256: testContentHash(testCode), first: { nonce: randomUUID(), obs: "passed", fin: "assertion_failed" }, rerun: "budget" };
    await prisma.testCase.create({ data: { ...base, id: budgetId, title: "Budget", testCode, testFilePath, validation: evidence } });
    legacyId = (await prisma.testCase.create({ data: { ...base, title: "Legacy budget", validation: { briefHash: hash, sourceSha256: sha, exampleId: "EX-1", rerun: "budget" } } })).id;
    stableId = randomUUID();
    await prisma.testCase.create({ data: { ...base, id: stableId, title: "Stable", testCode, testFilePath, validation: { ...evidence, caseId: stableId, rerun: "stable" } } });
    approvedId = (await prisma.testCase.create({ data: { ...base, title: "Approved", isApproved: true, testFilePath: "__bloodyroar__/b.test.ts", validation: { briefHash: hash, sourceSha256: sha, exampleId: "EX-1", rerun: "stable" } } })).id;
  }, 60_000);

  afterAll(async () => {
    if (issueId) await prisma.issue.deleteMany({ where: { id: issueId } });
    if (tokenId) await prisma.token.deleteMany({ where: { id: tokenId } });
    if (owner) await prisma.user.deleteMany({ where: { id: owner.id } });
    await prisma.$disconnect();
  });

  it("queues a run for one unapproved case, refuses approved cases, other users and a second active run", async () => {
    const ctx = { user: owner, db: prisma };
    expect((await execute(mutation, ctx, { id: approvedId })).errors?.[0]?.extensions?.code).toBe("BAD_USER_INPUT");
    expect((await execute(mutation, { user: { ...owner, id: "someone-else" }, db: prisma }, { id: budgetId })).errors).toBeDefined();
    for (const id of [legacyId, stableId]) {
      expect((await execute(mutation, ctx, { id })).errors?.[0]?.extensions?.code).toBe("BAD_USER_INPUT");
    }
    const list = await execute(`query($issueId: String!) { testCases(issueId: $issueId) { id reverifyEligible } }`, ctx, { issueId });
    expect(list.errors).toBeUndefined();
    expect(list.data?.testCases).toEqual(expect.arrayContaining([
      { id: budgetId, reverifyEligible: true }, { id: legacyId, reverifyEligible: false }, { id: stableId, reverifyEligible: false },
    ]));
    const queued = await execute(mutation, ctx, { id: budgetId });
    expect(queued.errors).toBeUndefined();
    expect(queued.data?.reverifyTestCase).toMatchObject({ status: "QUEUED", reverifyCaseId: budgetId });
    expect(await prisma.testGenRun.findFirstOrThrow({ where: { issueId, status: "QUEUED" } })).toMatchObject({ reverifyCaseId: budgetId });
    expect((await execute(mutation, ctx, { id: budgetId })).errors?.[0]?.extensions?.code).toBe("TEST_RUN_ACTIVE");
  });
});
