// @vitest-environment node
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@bloody-roar/database";
import { ACTIVE_CHAIN_ID } from "@bloody-roar/shared";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { execute, loadSchema } from "./graphql-execute";

const hex = (n: number) => `0x${randomBytes(n).toString("hex")}`;
const createMutation = `mutation($input: CreateIssueInput!) { createIssue(input: $input) { id } }`;

describe.skipIf(!process.env.TEST_DATABASE_URL)("createIssue daily limit on test database", () => {
  let client: Awaited<ReturnType<typeof prisma.user.create>>;
  let other: typeof client;
  let tokenId = "";

  beforeAll(async () => {
    assertTestDatabase(process.env.TEST_DATABASE_URL);
    await loadSchema();
    client = await prisma.user.create({ data: { walletAddress: hex(20), role: "CLIENT" } });
    other = await prisma.user.create({ data: { walletAddress: hex(20), role: "CLIENT" } });
    tokenId = (await prisma.token.create({ data: { name: "Limit", symbol: "LMT", address: hex(20), decimals: 6, chainId: ACTIVE_CHAIN_ID } })).id;
  }, 60_000);

  afterAll(async () => {
    await prisma.issue.deleteMany({ where: { clientId: { in: [client.id, other.id] } } });
    await prisma.token.deleteMany({ where: { id: tokenId } });
    await prisma.user.deleteMany({ where: { id: { in: [client.id, other.id] } } });
    await prisma.$disconnect();
  }, 60_000);

  const create = (user: unknown, isDraft = false) => execute(createMutation, { user, db: prisma }, { input: {
    title: "Fix the flaky payment webhook", description: "The payment webhook retries forever when the signature header is missing.",
    category: "BUG_FIX", bountyAmount: "100", tokenId, isDraft,
  } });

  it("allows 5 bounties per client in 24 hours, drafts included, and refuses the sixth", async () => {
    for (const draft of [false, true, false, false, false]) expect((await create(client, draft)).errors).toBeUndefined();
    const sixth = await create(client);
    expect(sixth.errors?.[0]?.extensions?.code).toBe("RATE_LIMITED");
    expect(await prisma.issue.count({ where: { clientId: client.id } })).toBe(5);
    expect((await create(other)).errors).toBeUndefined();
  });

  it("counts only the last 24 hours", async () => {
    await prisma.issue.updateMany({ where: { clientId: client.id }, data: { createdAt: new Date(Date.now() - 25 * 3_600_000) } });
    expect((await create(client)).errors).toBeUndefined();
  });
});
