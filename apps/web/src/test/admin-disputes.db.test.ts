// @vitest-environment node
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@bloody-roar/database";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { execute, loadSchema } from "./graphql-execute";

const hex = (n: number) => `0x${randomBytes(n).toString("hex")}`;
const adminDisputes = (fields: string) => `query { adminDisputes { id ${fields} } }`;
describe.skipIf(!process.env.TEST_DATABASE_URL)("adminDisputes on test database", () => {
  let admin: Awaited<ReturnType<typeof prisma.user.create>>, client: typeof admin, developer: typeof admin;
  let issueId = "", tokenId = "", escrowHash = "", disputeId = "";
  const now = new Date("2030-01-01T00:00:00Z");
  const run = async (fields: string) => {
    const result = await execute(adminDisputes(fields), { user: admin, db: prisma });
    expect(result.errors).toBeUndefined();
    return (result.data?.adminDisputes as Array<Record<string, unknown>>).find((row) => row.id === disputeId)!;
  };
  beforeAll(async () => {
    assertTestDatabase(process.env.TEST_DATABASE_URL);
    const contract = hex(20);
    vi.stubEnv("CHAIN_ID", "31337"); vi.stubEnv("ESCROW_ADDRESS", contract); await loadSchema();
    admin = await prisma.user.create({ data: { walletAddress: hex(20), role: "ADMIN" } });
    client = await prisma.user.create({ data: { walletAddress: hex(20), role: "CLIENT" } });
    developer = await prisma.user.create({ data: { walletAddress: hex(20), role: "DEVELOPER" } });
    tokenId = (await prisma.token.create({ data: { name: "AdminDisputes", symbol: "ADS", address: hex(20), decimals: 6, chainId: 31337 } })).id;
    issueId = (await prisma.issue.create({ data: { title: "Admin disputes", description: "Dispute list test", category: "BUG_FIX", status: "DISPUTED", clientId: client.id, developerId: developer.id, tokenId, bountyAmount: "100", requiredSkills: [] } })).id;
    escrowHash = hex(32);
    await prisma.escrowProjection.create({ data: { issueId, escrowKey: `ad-${issueId}`, escrowIdHash: escrowHash, chainId: 31337, contractAddress: contract, client: client.walletAddress, developer: developer.walletAddress, arbiter: hex(20), feeRecipient: hex(20), amountRaw: "100000000", depositedAt: now, deliveryDeadline: now, reviewDeadline: now, termsHash: hex(32), phase: "DISPUTED", disputeRaisedBy: client.walletAddress, disputeRaisedAt: now, lastProjectedBlock: 1n } });
    disputeId = (await prisma.dispute.create({ data: { issueId, raisedById: client.id, reason: "Not delivered", status: "OPEN", phase: "DISPUTED", raisedAt: now } })).id;
  }, 60_000);
  afterAll(async () => {
    await prisma.rulingRecord.deleteMany({ where: { escrowIdHash: escrowHash } });
    await prisma.rulingDraft.deleteMany({ where: { issueId } });
    await prisma.dispute.deleteMany({ where: { issueId } });
    await prisma.submission.deleteMany({ where: { issueId } });
    await prisma.escrowProjection.deleteMany({ where: { escrowIdHash: escrowHash } });
    if (issueId) await prisma.issue.deleteMany({ where: { id: issueId } });
    if (tokenId) await prisma.token.deleteMany({ where: { id: tokenId } });
    await prisma.user.deleteMany({ where: { id: { in: [admin?.id, client?.id, developer?.id].filter(Boolean) } } });
    await prisma.$disconnect();
  }, 60_000);

  it("shows the pull request link of the latest submission", async () => {
    expect((await run("pullRequestUrl")).pullRequestUrl).toBeNull();
    await prisma.submission.create({ data: { issueId, developerId: developer.id, status: "SUBMITTED", submittedAt: now, pullRequestUrl: "https://github.com/acme/app/pull/5" } });
    expect((await run("pullRequestUrl")).pullRequestUrl).toBe("https://github.com/acme/app/pull/5");
  });
  it("returns the latest draft and the latest on-chain ruling", async () => {
    const fields = "latestDraft { kind clientBps rationale decisionHash } latestRuling { kind clientBps decisionHash }";
    expect(await run(fields)).toMatchObject({ latestDraft: null, latestRuling: null });
    await prisma.rulingDraft.create({ data: { issueId, kind: "INITIAL", clientBps: 4000, rationale: "An older draft of the ruling.", decisionHash: hex(32), draftedById: admin.id, createdAt: new Date("2020-01-01T00:00:00Z") } });
    const decisionHash = hex(32);
    await prisma.rulingDraft.create({ data: { issueId, kind: "INITIAL", clientBps: 6000, rationale: "The latest draft of the ruling.", decisionHash, draftedById: admin.id } });
    expect(await run(fields)).toMatchObject({ latestDraft: { kind: "INITIAL", clientBps: 6000, rationale: "The latest draft of the ruling.", decisionHash }, latestRuling: null });
    await prisma.rulingRecord.create({ data: { escrowIdHash: escrowHash, kind: "INITIAL", clientBps: 6000, decisionHash, arbiter: hex(20), postedAt: now, noticeEndsAt: now, chainEventId: hex(32) } });
    expect(await run(fields)).toMatchObject({ latestRuling: { kind: "INITIAL", clientBps: 6000, decisionHash } });
  });

  it("refuses to queue an AI analysis for a resolved dispute", async () => {
    const analyze = () => execute(`mutation($issue: String!) { analyzeDispute(issueId: $issue) { id aiStatus } }`, { user: admin, db: prisma }, { issue: issueId });
    await prisma.dispute.update({ where: { id: disputeId }, data: { status: "RESOLVED", aiStatus: "COMPLETED" } });
    expect((await analyze()).errors?.[0]?.extensions?.code).toBe("INVALID_PHASE");
    expect((await prisma.dispute.findUniqueOrThrow({ where: { id: disputeId } })).aiStatus).toBe("COMPLETED");
    await prisma.dispute.update({ where: { id: disputeId }, data: { status: "OPEN" } });
    expect((await analyze()).data?.analyzeDispute).toMatchObject({ aiStatus: "QUEUED" });
  });

});
