// @vitest-environment node
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma, ensureWorkConversation } from "@bloody-roar/database";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { saveConversationMessage } from "../lib/chat-messages";
import { execute, loadSchema } from "./graphql-execute";

const address = () => `0x${randomBytes(20).toString("hex")}`;
const HISTORY = `query($id: ID!) { messages(conversationId: $id) { edges { node { id content isDeleted } } } }`;
const PINS = `query($id: ID!) { pinnedMessages(conversationId: $id) { id } }`;
const INBOX = `query { myConversations { id lastMessage { id } } }`;
const RECALL = `mutation($id: ID!) { deleteMessage(id: $id) }`;
const FILES = `query($id: ID!) { messages(conversationId: $id) { edges { node { id attachments { id } } } } }`;
const PAGE = `query { myConversations(first: 1) { id } }`;
const CLEAR = `mutation($id: ID!) { clearConversation(conversationId: $id) }`;

describe.skipIf(!process.env.TEST_DATABASE_URL)("chat message actions", () => {
  let client: Awaited<ReturnType<typeof prisma.user.create>>, developer: typeof client, outsider: typeof client;
  let issue: Awaited<ReturnType<typeof prisma.issue.create>>, other: typeof issue, third: typeof issue;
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
    await prisma.attachment.deleteMany({ where: { uploaderId: { in: ids } } });
    await prisma.issue.deleteMany({ where: { id: { in: [issue?.id, other?.id, third?.id].filter(Boolean) } } });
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
    const mine = await say(developer.id, "my old line", new Date(Date.now() - 60_000));
    await prisma.message.update({ where: { id: old }, data: { pinnedById: client.id, pinnedAt: new Date() } });
    expect((await run(CLEAR, outsider, conversationId)).errors?.[0]?.extensions?.code).toMatch(/FORBIDDEN|NOT_FOUND/);
    expect((await run(CLEAR, developer, conversationId)).data).toEqual({ clearConversation: true });

    expect(await history(developer)).toEqual([]);
    expect((await run(PINS, developer, conversationId)).data).toEqual({ pinnedMessages: [] });
    expect((await run(INBOX, developer)).data?.myConversations).not.toContainEqual(expect.objectContaining({ id: conversationId }));
    expect((await history(client)).map((message) => message.id)).toContain(old);
    for (const query of [`mutation($id: ID!) { pinMessage(messageId: $id) { content } }`, `mutation($id: ID!) { unpinMessage(messageId: $id) { content } }`]) expect((await run(query, developer, old)).errors?.[0]?.extensions?.code).toBe("NOT_FOUND");
    expect((await execute(`mutation($id: ID!) { editMessage(id: $id, content: "peek") { content } }`, { user: developer, db: prisma }, { id: mine })).errors?.[0]?.extensions?.code).toBe("NOT_FOUND");
    expect((await run(RECALL, developer, mine)).errors?.[0]?.extensions?.code).toBe("NOT_FOUND");

    const fresh = await say(client.id, "after clearing", new Date(Date.now() + 1000));
    expect((await history(developer)).map((message) => message.id)).toEqual([fresh]);
    expect((await run(INBOX, developer)).data?.myConversations).toContainEqual({ id: conversationId, lastMessage: { id: fresh } });
  });

  it("keeps a recalled message's text for admins in a dispute and hides it from everyone else", async () => {
    const admin = await prisma.user.create({ data: { walletAddress: address(), role: "ADMIN" } });
    const disputed = await prisma.issue.create({ data: { title: "Recall evidence", description: "Recall evidence fixture", category: "BUG_FIX", clientId: client.id, developerId: developer.id, status: "IN_PROGRESS", tokenId, bountyAmount: "100" } });
    const room = (await prisma.$transaction((tx) => ensureWorkConversation(tx, disputed))).id;
    const post = async (data: { content: string; type?: "TEXT" | "SECRET"; replyToId?: string }, at: number) =>
      (await prisma.message.create({ data: { conversationId: room, issueId: disputed.id, senderId: developer.id, createdAt: new Date(Date.now() + at), ...data } })).id;
    const text = await post({ content: "I never agreed to a 50% split" }, 0);
    const secret = await post({ content: "v1.sealed.secret.blob", type: "SECRET" }, 1);
    const reply = await post({ content: "see above", replyToId: text }, 2);
    for (const id of [text, secret]) expect((await run(RECALL, developer, id)).data).toEqual({ deleteMessage: true });
    expect((await prisma.message.findUniqueOrThrow({ where: { id: text } })).content).toBe("I never agreed to a 50% split");

    const ROOM = `query($id: ID!) { messages(conversationId: $id) { edges { node { id content recalledContent replyTo { content } } } } }`;
    type Node = { id: string; content: string; recalledContent: string | null; replyTo: { content: string } | null };
    const read = async (user: typeof client) => new Map(((await run(ROOM, user, room)).data?.messages as { edges: Array<{ node: Node }> }).edges.map(({ node }) => [node.id, node]));
    for (const user of [client, developer]) {
      const seen = await read(user);
      expect(seen.get(text)).toMatchObject({ content: "", recalledContent: null });
      expect(seen.get(reply)?.replyTo).toEqual({ content: "" });
    }
    expect((await run(ROOM, admin, room)).errors?.[0]?.extensions?.code).toBe("FORBIDDEN");

    await prisma.issue.update({ where: { id: disputed.id }, data: { status: "DISPUTED" } });
    const audit = await read(admin);
    expect(audit.get(text)).toMatchObject({ content: "", recalledContent: "I never agreed to a 50% split" });
    expect(audit.get(secret)).toMatchObject({ content: "", recalledContent: null });
    await prisma.issue.delete({ where: { id: disputed.id } });
    await prisma.user.delete({ where: { id: admin.id } });
  });

  it("removes a recalled message's text from the recipient's notification", async () => {
    const { message } = await saveConversationMessage(prisma, developer, { conversationId, issueId: issue.id, type: "TEXT", content: "withdraw this note" });
    await run(RECALL, developer, message.id);
    const bodies = (await prisma.notification.findMany({ where: { userId: client.id, data: { path: ["messageId"], equals: message.id } } })).map((n) => n.body);
    expect(bodies.length).toBeGreaterThan(0);
    expect(bodies).not.toContain("withdraw this note");
  });

  it("quotes the replied message without leaking recalled, secret, cleared or foreign text", async () => {
    const QUOTES = `query($id: ID!) { messages(conversationId: $id) { edges { node { id replyTo { senderName content type isDeleted } } } } }`;
    const reply = async (replyToId: string) => (await prisma.message.create({ data: { conversationId, issueId: issue.id, senderId: developer.id, content: "re", replyToId, createdAt: new Date(Date.now() + 10_000) } })).id;
    const quoteOf = async (id: string) => ((await run(QUOTES, client, conversationId)).data?.messages as { edges: Array<{ node: { id: string; replyTo: unknown } }> }).edges.find(({ node }) => node.id === id)?.node.replyTo;
    const plain = await say(client.id, "Offer 100", new Date(Date.now() + 5000));
    const secret = (await prisma.message.create({ data: { conversationId, issueId: issue.id, senderId: client.id, content: "sealed", type: "SECRET", createdAt: new Date(Date.now() + 5000) } })).id;
    const recalled = (await prisma.message.create({ data: { conversationId, issueId: issue.id, senderId: client.id, content: "", isDeleted: true, createdAt: new Date(Date.now() + 5000) } })).id;
    third = await prisma.issue.create({ data: { title: "Third", description: "Foreign room fixture", category: "BUG_FIX", clientId: client.id, developerId: developer.id, status: "IN_PROGRESS", tokenId, bountyAmount: "100" } });
    const foreignRoom = await prisma.$transaction((tx) => ensureWorkConversation(tx, third));
    const foreign = (await prisma.message.create({ data: { conversationId: foreignRoom.id, issueId: third.id, senderId: client.id, content: "elsewhere" } })).id;
    const [toPlain, toSecret, toRecalled, toForeign] = [await reply(plain), await reply(secret), await reply(recalled), await reply(foreign)];

    expect(await quoteOf(toPlain)).toEqual({ senderName: null, content: "Offer 100", type: "TEXT", isDeleted: false });
    expect(await quoteOf(toSecret)).toEqual({ senderName: null, content: "", type: "SECRET", isDeleted: false });
    expect(await quoteOf(toRecalled)).toEqual({ senderName: null, content: "", type: "TEXT", isDeleted: true });
    expect(await quoteOf(toForeign)).toBeNull();
    await prisma.conversationParticipant.update({ where: { conversationId_userId: { conversationId, userId: client.id } }, data: { clearedAt: new Date(Date.now() + 7000) } });
    expect(await quoteOf(toPlain)).toBeNull();
    await prisma.conversationParticipant.update({ where: { conversationId_userId: { conversationId, userId: client.id } }, data: { clearedAt: null } });
  });

  it("loads every quote on a page with one query instead of one per reply", async () => {
    const QUOTES = `query($id: ID!) { messages(conversationId: $id) { edges { node { replyTo { content } } } } pinnedMessages(conversationId: $id) { replyTo { content } } }`;
    const parent = await say(client.id, "quoted", new Date(Date.now() + 20_000));
    for (let i = 0; i < 5; i++) await prisma.message.create({ data: { conversationId, issueId: issue.id, senderId: developer.id, content: "re", replyToId: parent, pinnedById: client.id, pinnedAt: new Date(), createdAt: new Date(Date.now() + 21_000 + i) } });
    const calls: string[] = [];
    const db = prisma.$extends({ query: { $allModels: { $allOperations: ({ model, operation, args, query }) => { calls.push(`${model}.${operation}`); return query(args); } } } });
    const result = await execute(QUOTES, { user: client, db }, { id: conversationId });
    expect(result.errors).toBeUndefined();
    expect(calls.filter((call) => call === "Message.findMany")).toHaveLength(4);
    expect(calls.filter((call) => call.startsWith("Message.findFirst") || call.startsWith("ConversationParticipant."))).toEqual([]);
  });

  it("drops the files of a recalled message from the history", async () => {
    const id = await say(developer.id, "file");
    await prisma.attachment.create({ data: { issueId: issue.id, conversationId, messageId: id, uploaderId: developer.id, fileName: "a.txt", fileUrl: `/api/uploads?key=${developer.id}/a.txt`, fileSize: 1, fileMime: "text/plain", purpose: "CHAT", status: "ATTACHED" } });
    await run(RECALL, developer, id);
    for (const user of [client, developer]) {
      const nodes = ((await run(FILES, user, conversationId)).data?.messages as { edges: Array<{ node: { id: string; attachments: unknown[] } }> }).edges.map(({ node }) => node);
      expect(nodes.find((message) => message.id === id)).toEqual({ id, attachments: [] });
    }
  });

  it("fills an inbox page past conversations the user cleared", async () => {
    await say(client.id, "still here", new Date(Date.now() + 2000));
    other = await prisma.issue.create({ data: { title: "Other", description: "Cleared room fixture", category: "BUG_FIX", clientId: client.id, developerId: developer.id, status: "IN_PROGRESS", tokenId, bountyAmount: "100" } });
    const cleared = await prisma.$transaction((tx) => ensureWorkConversation(tx, other));
    await prisma.conversation.update({ where: { id: cleared.id }, data: { lastMessageAt: new Date(Date.now() + 3000) } });
    await prisma.conversationParticipant.update({ where: { conversationId_userId: { conversationId: cleared.id, userId: developer.id } }, data: { clearedAt: new Date(Date.now() + 4000) } });
    expect((await run(PAGE, developer)).data?.myConversations).toEqual([{ id: conversationId }]);
  });
});
