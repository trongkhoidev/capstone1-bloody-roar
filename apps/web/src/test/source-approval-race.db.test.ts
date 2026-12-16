// @vitest-environment node
import { randomUUID } from "node:crypto";
import { prisma } from "@bloody-roar/database";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { beforeAll, expect, it } from "vitest";
import { execute, loadSchema } from "./graphql-execute";

beforeAll(loadSchema, 60_000);

it.skipIf(!process.env.TEST_DATABASE_URL)("replacing a snapshot during approval cancels verification and keeps the stale generated case unapproved", async () => {
  assertTestDatabase(process.env.TEST_DATABASE_URL);
  const owner = await prisma.user.create({ data: { walletAddress: randomUUID() } });
  const token = await prisma.token.create({ data: { name: "Race", symbol: "RACE", address: randomUUID(), decimals: 6, chainId: 31337 } });
  const issue = await prisma.issue.create({ data: { title: "Source race", description: "Concurrent approval", category: "BUG_FIX", clientId: owner.id, tokenId: token.id, bountyAmount: 1, briefHash: "brief" } });
  try {
    await prisma.sourceSnapshot.create({ data: { issueId: issue.id, framework: "VITEST", sha256: "previous", status: "READY" } });
    const run = await prisma.testGenRun.create({ data: { issueId: issue.id, status: "RUNNING", createdById: owner.id, briefHash: "brief", sourceSha256: "previous" } });
    const test = await prisma.testCase.create({ data: { issueId: issue.id, title: "Generated", description: "Old snapshot", given: "base", when: "called", then: "returns one", source: "AI", generationRunId: run.id, testFilePath: "__bloodyroar__/fee.test.ts", testCode: "old", expectBaseFail: true, baseStatus: "failed", baseFailureKind: "ASSERTION", validation: { rerun: "budget" } } });
    const ctx = { user: owner, db: prisma };
    const approve = () => execute("mutation($input:UpdateTestCaseInput!){updateTestCase(input:$input){isApproved}}", ctx, { input: { id: test.id, isApproved: true } });
    const [replacement] = await Promise.all([
      execute('mutation($id:ID!){setIssueSource(issueId:$id,repoUrl:"https://github.com/example/changed"){status}}', ctx, { id: issue.id }),
      approve(),
    ]);
    expect(replacement.errors).toBeUndefined();
    expect((await approve()).errors?.[0]?.extensions?.code).toBe("TEST_NOT_VERIFIED");
    expect(await prisma.testGenRun.findUniqueOrThrow({ where: { id: run.id } })).toMatchObject({ status: "CANCELLED" });
    expect(await prisma.testCase.findUniqueOrThrow({ where: { id: test.id } })).toMatchObject({ isApproved: false, generationRunId: run.id });
  } finally {
    await prisma.issue.delete({ where: { id: issue.id } });
    await prisma.token.delete({ where: { id: token.id } });
    await prisma.user.delete({ where: { id: owner.id } });
  }
});
