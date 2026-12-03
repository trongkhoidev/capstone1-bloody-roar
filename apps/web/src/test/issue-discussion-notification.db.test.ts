// @vitest-environment node
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@bloody-roar/database";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { execute, loadSchema } from "./graphql-execute";

const address = () => `0x${randomBytes(20).toString("hex")}`;
const POST = `mutation($input: CreateIssueCommentInput!) { createIssueComment(input: $input) { id } }`;
const POST_REPLY = `mutation($input: CreateIssueCommentInput!) { createIssueComment(input: $input) { id parentId } }`;
const UNREAD = `query($issue: ID!) { unreadNotificationIds(discussionIssueId: $issue) }`;

describe.skipIf(!process.env.TEST_DATABASE_URL)("bounty discussion notifications", () => {
  let owner: Awaited<ReturnType<typeof prisma.user.create>>, developer: typeof owner, reviewer: typeof owner;
  let tokenId = "", issueId = "", otherIssueId = "";

  beforeAll(async () => {
    assertTestDatabase(process.env.TEST_DATABASE_URL);
    await loadSchema();
    owner = await prisma.user.create({ data: { walletAddress: address(), role: "CLIENT" } });
    developer = await prisma.user.create({ data: { walletAddress: address(), role: "DEVELOPER" } });
    reviewer = await prisma.user.create({ data: { walletAddress: address(), role: "DEVELOPER" } });
    tokenId = (await prisma.token.create({ data: { symbol: "DISC", name: "Test token", address: address(), decimals: 6, chainId: 31337 } })).id;
    issueId = (await prisma.issue.create({ data: { title: "Fix addition", description: "Fix the sum function", category: "BUG_FIX", clientId: owner.id, status: "OPEN", tokenId, bountyAmount: "100" } })).id;
    otherIssueId = (await prisma.issue.create({ data: { title: "Fix rounding", description: "Fix the round function", category: "BUG_FIX", clientId: owner.id, status: "OPEN", tokenId, bountyAmount: "100" } })).id;
  }, 60_000);

  beforeEach(async () => {
    await prisma.notification.deleteMany({ where: { userId: { in: [owner.id, developer.id, reviewer.id] } } });
  });

  afterAll(async () => {
    const userIds = [owner?.id, developer?.id, reviewer?.id].filter(Boolean);
    await prisma.notification.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.issue.deleteMany({ where: { id: { in: [issueId, otherIssueId].filter(Boolean) } } });
    if (tokenId) await prisma.token.delete({ where: { id: tokenId } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.$disconnect();
  });

  it("stores replies under the root and sends one Bell notification per other participant", async () => {
    const post = (user: typeof owner, issue: string, body: string, parentId?: string) =>
      execute(parentId ? POST_REPLY : POST, { user, db: prisma }, { input: { issueId: issue, body, parentId } });
    const root = await post(developer, issueId, "What is the rounding rule?");
    const parent = root.data?.createIssueComment as { id: string };
    const result = await post(reviewer, issueId, "Round to two places.", parent.id);
    expect(result.errors).toBeUndefined();
    const reply = result.data?.createIssueComment as { id: string; parentId: string };
    expect(reply.parentId).toBe(parent.id);
    const listed = await execute(`query($issue: String!) { issueComments(issueId: $issue) { id parentId } }`, { user: developer, db: prisma }, { issue: issueId });
    expect(listed.data?.issueComments).toEqual(expect.arrayContaining([{ id: parent.id, parentId: null }, reply]));
    const notifications = await prisma.notification.findMany({ where: { link: `/issues/${issueId}?discussion=${reply.id}` } });
    expect(notifications.map((notice) => notice.userId).sort()).toEqual([owner.id, developer.id].sort());
    expect(notifications.every((notice) => notice.title === "New reply on “Fix addition”")).toBe(true);

    const ownerRoot = await post(owner, issueId, "The client handles validation.");
    const ownerParent = ownerRoot.data?.createIssueComment as { id: string };
    const deduped = await post(developer, issueId, "Got it.", ownerParent.id);
    const ownerReply = deduped.data?.createIssueComment as { id: string };
    expect(await prisma.notification.count({ where: { link: `/issues/${issueId}?discussion=${ownerReply.id}`, userId: owner.id } })).toBe(1);

    const self = await post(developer, issueId, "Adding another example.", parent.id);
    const selfReply = self.data?.createIssueComment as { id: string };
    expect(await prisma.notification.findMany({ where: { link: `/issues/${issueId}?discussion=${selfReply.id}` }, select: { userId: true } })).toEqual([{ userId: owner.id }]);
    expect((await post(reviewer, otherIssueId, "Different issue.", parent.id)).errors?.[0]?.extensions?.code).toBe("NOT_FOUND");
    expect((await post(reviewer, issueId, "Another level.", reply.id)).errors?.[0]?.extensions?.code).toBe("BAD_USER_INPUT");
  });

  it("notifies only the owner with a link to the exact comment and counts it as unread for that bounty", async () => {
    const input = { issueId, body: "Does this cover decimal amounts?" };
    const posted = await execute(POST, { user: developer, db: prisma }, { input });
    expect(posted.errors).toBeUndefined();
    const comment = posted.data?.createIssueComment as { id: string };
    const notifications = await prisma.notification.findMany({ where: { userId: { in: [owner.id, developer.id] } } });
    expect(notifications).toMatchObject([{
      userId: owner.id, actorId: developer.id, type: "ISSUE_COMMENT_POSTED", isRead: false,
      title: "New comment on “Fix addition”", body: input.body, link: `/issues/${issueId}?discussion=${comment.id}`,
    }]);
    const [notice] = notifications;
    if (!notice) throw new Error("Expected a discussion notification");
    expect((await execute(UNREAD, { user: owner, db: prisma }, { issue: issueId })).data?.unreadNotificationIds).toEqual([notice.id]);
    expect((await execute(UNREAD, { user: owner, db: prisma }, { issue: "other" })).data?.unreadNotificationIds).toEqual([]);
    expect((await execute(UNREAD, { user: developer, db: prisma }, { issue: issueId })).data?.unreadNotificationIds).toEqual([]);

    expect((await execute(POST, { user: owner, db: prisma }, { input: { issueId, body: "Yes, decimals are in scope." } })).errors).toBeUndefined();
    expect(await prisma.notification.count({ where: { userId: { in: [owner.id, developer.id] } } })).toBe(1);

    const marked = await execute(`mutation($ids: [String!]!) { markAllNotificationsRead(ids: $ids) }`, { user: owner, db: prisma }, { ids: [notice.id] });
    expect(marked.data?.markAllNotificationsRead).toBe(1);
    expect((await execute(UNREAD, { user: owner, db: prisma }, { issue: issueId })).data?.unreadNotificationIds).toEqual([]);
  });
});
