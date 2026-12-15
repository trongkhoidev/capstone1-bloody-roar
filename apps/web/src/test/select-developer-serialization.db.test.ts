// @vitest-environment node
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { prisma } from "@bloody-roar/database";
import { execute, loadSchema } from "./graphql-execute";

const mock = vi.hoisted(() => ({ token: "" }));
vi.mock("../lib/escrow/token", () => ({ readEscrowToken: async () => mock.token }));
const address = () => `0x${randomBytes(20).toString("hex")}`;
const SELECT = `mutation($issue: ID!, $application: ID!, $deadline: String!) { selectDeveloper(issueId: $issue, applicationId: $application, deliveryDeadline: $deadline) { id } }`;
const BOUNTIES = 8;

describe.skipIf(!process.env.TEST_DATABASE_URL)("selectDeveloper under concurrent serializable transactions", () => {
  let client: Awaited<ReturnType<typeof prisma.user.create>>, developer: typeof client, tokenId = "";
  const issueIds: string[] = [];
  const applicationIds: string[] = [];
  beforeAll(async () => {
    assertTestDatabase(process.env.TEST_DATABASE_URL);
    vi.stubEnv("CHAIN_ID", "31337"); vi.stubEnv("ESCROW_ADDRESS", address()); await loadSchema();
    client = await prisma.user.create({ data: { walletAddress: address(), role: "CLIENT" } });
    developer = await prisma.user.create({ data: { walletAddress: address(), role: "DEVELOPER" } });
    const token = await prisma.token.create({ data: { name: "Serial test", symbol: "SER", address: address(), decimals: 6, chainId: 31337 } });
    tokenId = token.id; mock.token = token.address;
    for (let i = 0; i < BOUNTIES; i++) {
      const issue = await prisma.issue.create({ data: { title: `Serial ${i}`, description: "Concurrent selection", category: "BUG_FIX", clientId: client.id, tokenId, bountyAmount: "100", requiredSkills: [] } });
      await prisma.testCase.create({ data: { issueId: issue.id, title: "Approved", description: "Approved criterion", given: "given", when: "when", then: "then", isApproved: true } });
      issueIds.push(issue.id);
      applicationIds.push((await prisma.application.create({ data: { issueId: issue.id, developerId: developer.id, status: "PENDING" } })).id);
    }
  }, 60_000);
  afterAll(async () => {
    await prisma.notification.deleteMany({ where: { userId: { in: [client.id, developer.id] } } });
    await prisma.fundingReservation.deleteMany({ where: { issueId: { in: issueIds } } });
    await prisma.issue.deleteMany({ where: { id: { in: issueIds } } });
    if (tokenId) await prisma.token.deleteMany({ where: { id: tokenId } });
    await prisma.user.deleteMany({ where: { id: { in: [client.id, developer.id] } } });
    await prisma.$disconnect();
  }, 60_000);

  it("reserves every bounty when selections for different bounties run at once", async () => {
    const deadline = new Date(Date.now() + 30 * 86400_000).toISOString();
    const results = await Promise.all(issueIds.map((issue, i) =>
      execute(SELECT, { user: client, db: prisma }, { issue, application: applicationIds[i], deadline })));
    expect(results.map((result) => result.errors?.[0]?.extensions?.code ?? "OK")).toEqual(issueIds.map(() => "OK"));
    expect(await prisma.fundingReservation.count({ where: { issueId: { in: issueIds }, status: "AWAITING_FUNDING" } })).toBe(BOUNTIES);
  }, 60_000);
});
