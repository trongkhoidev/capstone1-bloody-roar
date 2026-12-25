// @vitest-environment node
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@bloody-roar/database";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { execute, loadSchema } from "./graphql-execute";
const hex = (n: number) => `0x${randomBytes(n).toString("hex")}`;
const query = `mutation($issue: String!) { analyzeDispute(issueId: $issue) { id status aiStatus suggestedClientBps aiReport } }`;
describe.skipIf(!process.env.TEST_DATABASE_URL)("dispute AI locking on test database", () => {
  let admin: Awaited<ReturnType<typeof prisma.user.create>>, client: typeof admin, tokenId = "", issueId = "", disputeId = "";
  beforeAll(async () => {
    assertTestDatabase(process.env.TEST_DATABASE_URL); await loadSchema();
    admin = await prisma.user.create({ data: { walletAddress: hex(20), role: "ADMIN" } });
    client = await prisma.user.create({ data: { walletAddress: hex(20), role: "CLIENT" } });
    tokenId = (await prisma.token.create({ data: { name: "AI test", symbol: "AIT", address: hex(20), decimals: 6, chainId: 31337 } })).id;
    issueId = (await prisma.issue.create({ data: { title: "AI dispute", description: "Test advisory analysis", category: "BUG_FIX", status: "DISPUTED", bountyAmount: "100", tokenId, clientId: client.id, requiredSkills: [] } })).id;
    disputeId = (await prisma.dispute.create({ data: { issueId, raisedById: client.id, reason: "Evidence is disputed", aiStatus: "ANALYZING", aiStartedAt: new Date(Date.now() - 6 * 60_000) } })).id;
  }, 60_000);
  afterAll(async () => {
    await prisma.aILog.deleteMany({ where: { disputeId } });
    await prisma.dispute.deleteMany({ where: { id: disputeId } });
    await prisma.issue.deleteMany({ where: { id: issueId } });
    await prisma.token.deleteMany({ where: { id: tokenId } });
    await prisma.user.deleteMany({ where: { id: { in: [admin?.id, client?.id].filter(Boolean) } } });
    await prisma.$disconnect();
  }, 60_000);
  const run = (user: typeof admin) => execute(query, { user, db: prisma }, { issue: issueId });
  it("reserves active claims for ten minutes and only lets admins requeue older ones", async () => {
    expect((await run(client)).errors?.[0]?.extensions?.code).toBe("FORBIDDEN");
    expect((await run(admin)).errors?.[0]?.extensions?.code).toBe("DISPUTE_ALREADY_CHANGING");
    const aiReport = { summary: "Earlier analysis" };
    await prisma.dispute.update({ where: { id: disputeId }, data: {
      aiStartedAt: new Date(Date.now() - 11 * 60_000), aiReport, suggestedClientBps: 4000,
    } });
    const result = await run(admin);
    expect(result.errors).toBeUndefined();
    expect(result.data?.analyzeDispute).toMatchObject({
      status: "OPEN", aiStatus: "QUEUED", aiReport: JSON.stringify(aiReport), suggestedClientBps: 4000,
    });
    expect(await prisma.aILog.count({ where: { disputeId } })).toBe(0);
  }, 60_000);
  it("limits the detail query to the selected dispute and prevents a resolved rerun",async()=>{
    const result=await execute(`query($id:ID!){ adminDisputes(id:$id){id tokenSymbol tokenDecimals principalRaw} }`,{user:admin,db:prisma},{id:disputeId});
    expect(result.errors).toBeUndefined();
    expect(result.data?.adminDisputes).toEqual([{id:disputeId,tokenSymbol:"AIT",tokenDecimals:6,principalRaw:null}]);
    await prisma.dispute.update({where:{id:disputeId},data:{status:"RESOLVED"}});
    expect((await run(admin)).errors?.[0]?.extensions?.code).toBe("INVALID_PHASE");
  });
});
