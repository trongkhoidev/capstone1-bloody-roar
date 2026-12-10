// @vitest-environment node
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@bloody-roar/database";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { accessibleConversation } from "../lib/conversations";

type Actor = "client" | "developer" | "rejected" | "outsider" | "admin";
type Access = "RW" | "R" | "-";

const address = () => `0x${randomBytes(20).toString("hex")}`;

describe.skipIf(!process.env.TEST_DATABASE_URL)("chat permission matrix (real database)", () => {
  const users = {} as Record<Actor, Awaited<ReturnType<typeof prisma.user.create>>>;
  let tokenId = "";
  const issueIds: string[] = [];

  beforeAll(async () => {
    assertTestDatabase(process.env.TEST_DATABASE_URL);
    for (const [actor, role] of [["client", "CLIENT"], ["developer", "DEVELOPER"], ["rejected", "DEVELOPER"], ["outsider", "DEVELOPER"], ["admin", "ADMIN"]] as const)
      users[actor] = await prisma.user.create({ data: { walletAddress: address(), role } });
    tokenId = (await prisma.token.create({ data: { name: "Matrix", symbol: "MTX", address: address(), chainId: 31337, decimals: 6 } })).id;
  }, 60_000);

  afterAll(async () => {
    await prisma.issue.deleteMany({ where: { id: { in: issueIds } } });
    if (tokenId) await prisma.token.delete({ where: { id: tokenId } });
    await prisma.user.deleteMany({ where: { id: { in: Object.values(users).map((u) => u.id) } } });
    await prisma.$disconnect();
  });

  const access = async (conversationId: string, actor: Actor): Promise<Access> => {
    const user = { id: users[actor].id, role: users[actor].role };
    const can = (write: boolean) => accessibleConversation(prisma, conversationId, user, write).then(() => true, () => false);
    const [read, write] = await Promise.all([can(false), can(true)]);
    return write ? "RW" : read ? "R" : "-";
  };

  const newIssue = async (status: string, developerId: string | null) => {
    const issue = await prisma.issue.create({ data: { title: `Matrix ${status}`, description: "Chat permission matrix", category: "BUG_FIX", clientId: users.client.id, developerId, status: status as "OPEN", tokenId, bountyAmount: "100" } });
    issueIds.push(issue.id);
    return issue.id;
  };

  it.each([
    ["AWAITING_FUNDING", { client: "RW", developer: "RW", rejected: "-", outsider: "-", admin: "-" }],
    ["IN_PROGRESS", { client: "RW", developer: "RW", rejected: "-", outsider: "-", admin: "-" }],
    ["DISPUTED", { client: "RW", developer: "RW", rejected: "-", outsider: "-", admin: "R" }],
    ["COMPLETED", { client: "R", developer: "R", rejected: "-", outsider: "-", admin: "-" }],
    ["CANCELLED", { client: "R", developer: "R", rejected: "-", outsider: "-", admin: "-" }],
  ] as const)("ISSUE_WORK room while the task is %s", async (status, expected) => {
    const issueId = await newIssue(status, status === "AWAITING_FUNDING" ? null : users.developer.id);
    const room = await prisma.conversation.create({ data: { issueId, kind: "ISSUE_WORK", participants: { create: [{ userId: users.client.id, role: "CLIENT" }, { userId: users.developer.id, role: "DEVELOPER" }] } } });
    const actual = Object.fromEntries(await Promise.all((Object.keys(expected) as Actor[]).map(async (actor) => [actor, await access(room.id, actor)])));
    expect(actual).toEqual(expected);
  });

  it("keeps a client who is not in the ISSUE_WORK room out, even on their own task", async () => {
    const issueId = await newIssue("IN_PROGRESS", users.developer.id);
    const room = await prisma.conversation.create({ data: { issueId, kind: "ISSUE_WORK", participants: { create: [{ userId: users.developer.id, role: "DEVELOPER" }] } } });
    expect(await access(room.id, "client")).toBe("-");
    expect(await access(room.id, "developer")).toBe("RW");
  });

  it.each([
    ["OPEN", "PENDING", { client: "RW", developer: "RW", rejected: "-", outsider: "-", admin: "-" }],
    ["OPEN", "WITHDRAWN", { client: "R", developer: "R", rejected: "-", outsider: "-", admin: "-" }],
    ["AWAITING_FUNDING", "ACCEPTED", { client: "R", developer: "R", rejected: "-", outsider: "-", admin: "-" }],
    ["IN_PROGRESS", "ACCEPTED", { client: "R", developer: "R", rejected: "-", outsider: "-", admin: "-" }],
    ["DISPUTED", "ACCEPTED", { client: "R", developer: "R", rejected: "-", outsider: "-", admin: "-" }],
    ["COMPLETED", "ACCEPTED", { client: "R", developer: "R", rejected: "-", outsider: "-", admin: "-" }],
    ["CANCELLED", "PENDING", { client: "R", developer: "R", rejected: "-", outsider: "-", admin: "-" }],
  ] as const)("APPLICATION room of the chosen applicant while the task is %s and the application is %s", async (status, applicationStatus, expected) => {
    const issueId = await newIssue(status, status === "OPEN" || status === "CANCELLED" || status === "AWAITING_FUNDING" ? null : users.developer.id);
    const application = await prisma.application.create({ data: { issueId, developerId: users.developer.id, status: applicationStatus } });
    const room = await prisma.conversation.create({ data: { issueId, kind: "APPLICATION", applicationId: application.id, participants: { create: [{ userId: users.client.id, role: "CLIENT" }, { userId: users.developer.id, role: "DEVELOPER" }] } } });
    const actual = Object.fromEntries(await Promise.all((Object.keys(expected) as Actor[]).map(async (actor) => [actor, await access(room.id, actor)])));
    expect(actual).toEqual(expected);
  });

  it.each([
    ["OPEN", "PENDING", "RW"],
    ["IN_PROGRESS", "REJECTED", "R"],
    ["COMPLETED", "REJECTED", "R"],
  ] as const)("APPLICATION room of another applicant while the task is %s and that application is %s", async (status, applicationStatus, own) => {
    const issueId = await newIssue(status, status === "OPEN" ? null : users.developer.id);
    const application = await prisma.application.create({ data: { issueId, developerId: users.rejected.id, status: applicationStatus } });
    const room = await prisma.conversation.create({ data: { issueId, kind: "APPLICATION", applicationId: application.id, participants: { create: [{ userId: users.client.id, role: "CLIENT" }, { userId: users.rejected.id, role: "DEVELOPER" }] } } });
    expect(await access(room.id, "rejected")).toBe(own);
    expect(await access(room.id, "client")).toBe(own);
    expect(await access(room.id, "developer")).toBe("-");
    expect(await access(room.id, "admin")).toBe("-");
  });
});
