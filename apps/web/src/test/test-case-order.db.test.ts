// @vitest-environment node
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { prisma } from "@bloody-roar/database";
import { execute, loadSchema } from "./graphql-execute";

const address = () => `0x${randomBytes(20).toString("hex")}`;
const REORDER = `mutation($issueId: String!, $ids: [ID!]!) { reorderTestCases(issueId: $issueId, ids: $ids) { id } }`;
const LIST = `query($issueId: String!) { testCases(issueId: $issueId) { id } }`;
const CREATE = `mutation($input: CreateTestCaseInput!) { createTestCase(input: $input) { id } }`;
const criterion = (issueId: string, title: string, isApproved = true) => prisma.testCase.create({ data: { issueId, title, description: `${title} description`, given: "given input", when: "when action", then: "then result", isApproved } });

describe.skipIf(!process.env.TEST_DATABASE_URL)("reordering acceptance criteria (US-211)", () => {
  let client: Awaited<ReturnType<typeof prisma.user.create>>, developer: typeof client, issueId = "", tokenId = "";
  const asClient = (query: string, vars: Record<string, unknown>) => execute(query, { user: client, db: prisma }, vars);
  const asDeveloper = (query: string, vars: Record<string, unknown>) => execute(query, { user: developer, db: prisma }, vars);
  const ids = async (run = asClient) => ((await run(LIST, { issueId })).data as { testCases: Array<{ id: string }> }).testCases.map((item) => item.id);

  beforeAll(async () => {
    assertTestDatabase(process.env.TEST_DATABASE_URL);
    vi.stubEnv("CHAIN_ID", "31337"); vi.stubEnv("ESCROW_ADDRESS", address()); await loadSchema();
    client = await prisma.user.create({ data: { walletAddress: address(), role: "CLIENT" } });
    developer = await prisma.user.create({ data: { walletAddress: address(), role: "DEVELOPER" } });
    tokenId = (await prisma.token.create({ data: { name: "Order test", symbol: "ORD", address: address(), decimals: 6, chainId: 31337 } })).id;
    issueId = (await prisma.issue.create({ data: { title: "Order criteria", description: "Reorder acceptance criteria", category: "BUG_FIX", clientId: client.id, tokenId, bountyAmount: "100", requiredSkills: [] } })).id;
  }, 60_000);

  afterAll(async () => {
    if (issueId) {
      await prisma.fundingReservation.deleteMany({ where: { issueId } });
      await prisma.application.deleteMany({ where: { issueId } });
      await prisma.issue.deleteMany({ where: { id: issueId } });
    }
    if (tokenId) await prisma.token.deleteMany({ where: { id: tokenId } });
    await prisma.user.deleteMany({ where: { id: { in: [client.id, developer.id] } } });
    await prisma.$disconnect();
  }, 60_000);

  it("lets the client reorder, keeps the order for every viewer, leaves the terms version alone and puts new criteria last", async () => {
    const [a, b, c] = [await criterion(issueId, "First criterion"), await criterion(issueId, "Second criterion"), await criterion(issueId, "Third criterion")];
    expect(await ids()).toEqual([a.id, b.id, c.id]);
    const before = (await prisma.issue.findUniqueOrThrow({ where: { id: issueId } })).termsVersion;
    const result = await asClient(REORDER, { issueId, ids: [c.id, a.id, b.id] });
    expect(result.errors).toBeUndefined();
    expect((result.data as { reorderTestCases: Array<{ id: string }> }).reorderTestCases.map((item) => item.id)).toEqual([c.id, a.id, b.id]);
    expect(await ids()).toEqual([c.id, a.id, b.id]);
    expect(await ids(asDeveloper)).toEqual([c.id, a.id, b.id]);
    expect((await prisma.issue.findUniqueOrThrow({ where: { id: issueId } })).termsVersion).toBe(before);
    const created = await asClient(CREATE, { input: { issueId, title: "Fourth criterion", description: "Added after the reorder", given: "given input", when: "when action", then: "then result" } });
    expect(created.errors).toBeUndefined();
    expect((await ids()).at(-1)).toBe((created.data as { createTestCase: { id: string } }).createTestCase.id);
  }, 60_000);

  it("rejects a list that is not exactly the issue's criteria, a non-owner and a funded bounty", async () => {
    const current = await ids();
    const other = await prisma.issue.create({ data: { title: "Other issue", description: "Another issue", category: "BUG_FIX", clientId: client.id, tokenId, bountyAmount: "100", requiredSkills: [] } });
    const foreign = await criterion(other.id, "Foreign criterion");
    for (const list of [current.slice(1), [...current, current[0]!], [...current.slice(1), foreign.id]]) {
      expect((await asClient(REORDER, { issueId, ids: list })).errors?.[0]?.extensions?.code).toBe("BAD_USER_INPUT");
    }
    await prisma.issue.delete({ where: { id: other.id } });
    expect((await asDeveloper(REORDER, { issueId, ids: [...current].reverse() })).errors?.[0]?.extensions?.code).toBe("FORBIDDEN");
    const application = await prisma.application.create({ data: { issueId, developerId: developer.id, status: "PENDING" } });
    const reservation = await prisma.fundingReservation.create({ data: { issueId, applicationId: application.id, clientId: client.id, developerId: developer.id, escrowKey: `order-${issueId}`,
      escrowIdHash: `0x${"cd".repeat(32)}`, chainId: 31337, contractAddress: process.env.ESCROW_ADDRESS!, tokenAddress: address(), amountRaw: "100000000", deliveryDeadline: new Date(Date.now() + 86400_000),
      termsHash: `0x${"ab".repeat(32)}`, termsVersion: 1, expiresAt: new Date(Date.now() + 3600_000), status: "AWAITING_FUNDING" } });
    expect((await asClient(REORDER, { issueId, ids: [...current].reverse() })).errors?.[0]?.extensions?.code).toBe("ISSUE_NOT_EDITABLE");
    await prisma.fundingReservation.delete({ where: { id: reservation.id } });
    expect(await ids()).toEqual(current);
  }, 60_000);
});
