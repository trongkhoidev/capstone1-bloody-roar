// @vitest-environment node
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { prisma } from "@bloody-roar/database";
import { execute, loadSchema } from "./graphql-execute";

const gate = vi.hoisted(() => ({ token: "", reached: () => {}, release: Promise.resolve() }));
vi.mock("../lib/escrow/token", () => ({ readEscrowToken: async () => { gate.reached(); await gate.release; return gate.token; } }));
const address = () => `0x${randomBytes(20).toString("hex")}`;
const SELECT = `mutation($issue: ID!, $application: ID!, $deadline: String!) { selectDeveloper(issueId: $issue, applicationId: $application, deliveryDeadline: $deadline) { id } }`;
const BAN = `mutation($id: ID!) { banUser(input: { userId: $id, reason: "fraud report" }) { id } }`;

describe.skipIf(!process.env.TEST_DATABASE_URL)("ban during developer selection (US-204)", () => {
  let admin: Awaited<ReturnType<typeof prisma.user.create>>, client: typeof admin, developer: typeof admin, tokenId = "", issueId = "", applicationId = "";
  beforeAll(async () => {
    assertTestDatabase(process.env.TEST_DATABASE_URL);
    vi.stubEnv("CHAIN_ID", "31337"); vi.stubEnv("ESCROW_ADDRESS", address()); await loadSchema();
    const create = (role: "ADMIN" | "CLIENT" | "DEVELOPER") => prisma.user.create({ data: { walletAddress: address(), role } });
    admin = await create("ADMIN"); client = await create("CLIENT"); developer = await create("DEVELOPER");
    const token = await prisma.token.create({ data: { name: "Ban race", symbol: "BRC", address: address(), decimals: 6, chainId: 31337 } });
    tokenId = token.id; gate.token = token.address;
    issueId = (await prisma.issue.create({ data: { title: "Ban race", description: "Ban while selecting", category: "BUG_FIX", clientId: client.id, tokenId, bountyAmount: "100", requiredSkills: [] } })).id;
    await prisma.testCase.create({ data: { issueId, title: "Approved", description: "Approved criterion", given: "given", when: "when", then: "then", isApproved: true } });
    applicationId = (await prisma.application.create({ data: { issueId, developerId: developer.id, status: "PENDING" } })).id;
  }, 60_000);
  afterAll(async () => {
    const ids = [admin.id, client.id, developer.id];
    await prisma.notification.deleteMany({ where: { userId: { in: ids } } });
    await prisma.adminLog.deleteMany({ where: { adminId: admin.id } });
    await prisma.session.deleteMany({ where: { userId: { in: ids } } });
    await prisma.issue.deleteMany({ where: { id: issueId } });
    if (tokenId) await prisma.token.deleteMany({ where: { id: tokenId } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    vi.unstubAllEnvs();
    await prisma.$disconnect();
  }, 60_000);

  it("does not leave the bounty reserved for a developer banned mid-selection", async () => {
    let release!: () => void;
    gate.release = new Promise((resolve) => { release = resolve; });
    const reached = new Promise<void>((resolve) => { gate.reached = resolve; });
    const selection = execute(SELECT, { user: client, db: prisma }, { issue: issueId, application: applicationId, deadline: new Date(Date.now() + 30 * 86_400_000).toISOString() });
    await reached;
    gate.reached = () => {}; gate.release = Promise.resolve();
    const ban = execute(BAN, { user: admin, db: prisma }, { id: developer.id });
    await Promise.race([ban, new Promise((resolve) => setTimeout(resolve, 500))]);
    release();
    const [, banned] = await Promise.all([selection, ban]);
    expect(banned.errors).toBeUndefined();
    expect(await prisma.fundingReservation.count({ where: { issueId, status: "AWAITING_FUNDING" } })).toBe(0);
    expect((await prisma.issue.findUniqueOrThrow({ where: { id: issueId } })).status).toBe("OPEN");
    expect((await prisma.application.findUniqueOrThrow({ where: { id: applicationId } })).status).toBe("REJECTED");
  }, 60_000);
});
