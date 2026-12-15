// @vitest-environment node
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@bloody-roar/database";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { execute, loadSchema } from "./graphql-execute";

const hex = (bytes: number) => `0x${randomBytes(bytes).toString("hex")}`;
const CONTRACT = hex(20);
const BAN = `mutation($id: ID!) { banUser(input: { userId: $id, reason: "fraud report" }) { id } }`;
const PREPARE = `mutation($id: ID!) { prepareEscrowDeposit(reservationId: $id) { steps { method } } }`;

describe.skipIf(!process.env.TEST_DATABASE_URL)("deposit eligibility after a ban (US-204)", () => {
  const userIds: string[] = [], issueIds: string[] = [];
  let tokenId = "", admin: Awaited<ReturnType<typeof prisma.user.create>>;
  const user = async (role: "CLIENT" | "DEVELOPER" | "ADMIN") => {
    const created = await prisma.user.create({ data: { walletAddress: hex(20), role } });
    userIds.push(created.id);
    return created;
  };

  beforeAll(async () => {
    assertTestDatabase(process.env.TEST_DATABASE_URL);
    vi.stubEnv("CHAIN_ID", "84532"); vi.stubEnv("ESCROW_ADDRESS", CONTRACT);
    await loadSchema();
    admin = await user("ADMIN");
    tokenId = (await prisma.token.create({ data: { symbol: "DEP", name: "Deposit eligibility", address: hex(20), decimals: 6, chainId: 84532 } })).id;
  }, 60_000);

  afterAll(async () => {
    await prisma.issue.deleteMany({ where: { id: { in: issueIds } } });
    if (tokenId) await prisma.token.deleteMany({ where: { id: tokenId } });
    await prisma.adminLog.deleteMany({ where: { adminId: admin?.id } });
    await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    vi.unstubAllEnvs();
    await prisma.$disconnect();
  });

  const awaitingFunding = async () => {
    const [client, developer] = [await user("CLIENT"), await user("DEVELOPER")];
    const issue = await prisma.issue.create({ data: { title: "Deposit eligibility", description: "Reserved and awaiting the deposit", category: "BUG_FIX", status: "AWAITING_FUNDING", clientId: client.id, tokenId, bountyAmount: "100", requiredSkills: [] } });
    issueIds.push(issue.id);
    const application = await prisma.application.create({ data: { issueId: issue.id, developerId: developer.id, status: "PENDING" } });
    const reservation = await prisma.fundingReservation.create({ data: {
      issueId: issue.id, applicationId: application.id, clientId: client.id, developerId: developer.id, escrowKey: `br_${issue.id}_1`, escrowIdHash: hex(32),
      chainId: 84532, contractAddress: CONTRACT, tokenAddress: hex(20), amountRaw: "100000000", deliveryDeadline: new Date(Date.now() + 7 * 86_400_000),
      termsHash: hex(32), termsVersion: 1, intentSignature: hex(65), intentNonce: randomBytes(8).toString("hex"), intentExpiresAt: new Date(Date.now() + 600_000),
      expiresAt: new Date(Date.now() + 86_400_000) } });
    return { client, developer, issue, application, reservation };
  };
  const state = async (s: Awaited<ReturnType<typeof awaitingFunding>>) => ({
    reservation: (await prisma.fundingReservation.findUniqueOrThrow({ where: { id: s.reservation.id } })).status,
    issue: (await prisma.issue.findUniqueOrThrow({ where: { id: s.issue.id } })).status,
    application: (await prisma.application.findUniqueOrThrow({ where: { id: s.application.id } })).status,
  });

  it("cancels the reservation and reopens the bounty when the chosen developer is banned", async () => {
    const s = await awaitingFunding();
    expect((await execute(BAN, { user: admin, db: prisma }, { id: s.developer.id })).errors).toBeUndefined();
    expect(await state(s)).toEqual({ reservation: "CANCELLED", issue: "OPEN", application: "REJECTED" });
    expect((await execute(PREPARE, { user: s.client, db: prisma }, { id: s.reservation.id })).errors?.[0]?.extensions?.code).toBe("RESERVATION_NOT_FUNDABLE");
  }, 30_000);

  it("cancels the reservation and the bounty when the client is banned", async () => {
    const s = await awaitingFunding();
    expect((await execute(BAN, { user: admin, db: prisma }, { id: s.client.id })).errors).toBeUndefined();
    expect(await state(s)).toEqual({ reservation: "CANCELLED", issue: "CANCELLED", application: "REJECTED" });
  }, 30_000);

  it("ends consistent when the client and the developer are banned at the same time", async () => {
    for (let round = 0; round < 5; round++) {
      const s = await awaitingFunding();
      const results = await Promise.all([s.client, s.developer].map((target) => execute(BAN, { user: admin, db: prisma }, { id: target.id })));
      expect(results.map((result) => result.errors)).toEqual([undefined, undefined]);
      expect(await state(s)).toEqual({ reservation: "CANCELLED", issue: "CANCELLED", application: "REJECTED" });
    }
  }, 60_000);

  it("refuses to prepare a deposit while either party is suspended", async () => {
    const s = await awaitingFunding();
    await prisma.user.update({ where: { id: s.developer.id }, data: { isBanned: true } });
    const result = await execute(PREPARE, { user: s.client, db: prisma }, { id: s.reservation.id });
    expect(result.errors?.[0]?.extensions?.code).toBe("PARTY_SUSPENDED");
    expect(await prisma.transactionIntent.count({ where: { issueId: s.issue.id } })).toBe(0);
  }, 30_000);
});
