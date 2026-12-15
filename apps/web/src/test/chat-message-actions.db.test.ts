// @vitest-environment node
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma, ensureWorkConversation } from "@bloody-roar/database";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { execute, loadSchema } from "./graphql-execute";

const address = () => `0x${randomBytes(20).toString("hex")}`;
const HISTORY = `query($id: ID!) { messages(conversationId: $id) { edges { node { id content isDeleted } } } }`;
const PINS = `query($id: ID!) { pinnedMessages(conversationId: $id) { id } }`;
const INBOX = `query { myConversations { id lastMessage { id } } }`;
const RECALL = `mutation($id: ID!) { deleteMessage(id: $id) }`;
const CLEAR = `mutation($id: ID!) { clearConversation(conversationId: $id) }`;

describe.skipIf(!process.env.TEST_DATABASE_URL)("chat message actions", () => {
  let client: Awaited<ReturnType<typeof prisma.user.create>>, developer: typeof client, outsider: typeof client;
  let issue: Awaited<ReturnType<typeof prisma.issue.create>>;
  let tokenId = "", conversationId = "";

  beforeAll(async () => {
    assertTestDatabase(process.env.TEST_DATABASE_URL);
    await loadSchema();
    client = await prisma.user.create({ data: { walletAddress: address(), role: "CLIENT" } });
    developer = await prisma.user.create({ data: { walletAddress: address(), role: "DEVELOPER" } });
    outsider = await prisma.user.create({ data: { walletAddress: address(), role: "DEVELOPER" } });
    tokenId = (await prisma.token.create({ data: { symbol: "CMA", name: "Actions token", address: address(), decimals: 6, chainId: 31337 } })).id;
    issue = await prisma.issue.create({ data: { title: "Actions", description: "Chat actions fixture", category: "BUG_FIX", clientId: client.id, developerId: developer.id, status: "IN_PROGRESS", tokenId, bountyAmount: "100" } });
    conversationId = (await prisma.$transaction((tx) => ensureWorkConversation(tx, issue))).id;
  }, 60_000);

  afterAll(async () => {
    const ids = [client?.id, developer?.id, outsider?.id].filter(Boolean);
    await prisma.notification.deleteMany({ where: { userId: { in: ids } } });
    if (issue) await prisma.issue.deleteMany({ where: { id: issue.id } });
    if (tokenId) await prisma.token.deleteMany({ where: { id: tokenId } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    await prisma.$disconnect();
  });

  const say = async (senderId: string, content: string, createdAt = new Date()) => {
    const row = await prisma.message.create({ data: { conversationId, issueId: issue.id, senderId, content, createdAt } });
    await prisma.conversation.update({ where: { id: conversationId }, data: { lastMessageAt: createdAt } });
    return row.id;
  };
  const run = (query: string, user: typeof client, id?: string) => execute(query, { user, db: prisma }, id ? { id } : {});
  const history = async (user: typeof client) => ((await run(HISTORY, user, conversationId)).data?.messages as { edges: Array<{ node: { id: string; content: string; isDeleted: boolean } }> }).edges.map(({ node }) => node);

  it("keeps a recalled message in the history as an empty placeholder for both sides", async () => {
    const id = await say(developer.id, "wrong link");
    expect((await run(RECALL, client, id)).errors?.[0]?.extensions?.code).toBe("FORBIDDEN");
    expect((await run(RECALL, developer, id)).data).toEqual({ deleteMessage: true });
    for (const user of [client, developer]) expect((await history(user)).find((message) => message.id === id)).toEqual({ id, content: "", isDeleted: true });
  });

  it("clears the history only for the user who deletes the conversation", async () => {
    const old = await say(client.id, "before clearing", new Date(Date.now() - 60_000));
    await prisma.message.update({ where: { id: old }, data: { pinnedById: client.id, pinnedAt: new Date() } });
    expect((await run(CLEAR, outsider, conversationId)).errors?.[0]?.extensions?.code).toMatch(/FORBIDDEN|NOT_FOUND/);
    expect((await run(CLEAR, developer, conversationId)).data).toEqual({ clearConversation: true });

    expect(await history(developer)).toEqual([]);
    expect((await run(PINS, developer, conversationId)).data).toEqual({ pinnedMessages: [] });
    expect((await run(INBOX, developer)).data?.myConversations).not.toContainEqual(expect.objectContaining({ id: conversationId }));
    expect((await history(client)).map((message) => message.id)).toContain(old);

    const fresh = await say(client.id, "after clearing", new Date(Date.now() + 1000));
    expect((await history(developer)).map((message) => message.id)).toEqual([fresh]);
    expect((await run(INBOX, developer)).data?.myConversations).toContainEqual({ id: conversationId, lastMessage: { id: fresh } });
  });
});
