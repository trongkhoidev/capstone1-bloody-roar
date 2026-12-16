// @vitest-environment node
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma, ensureWorkConversation } from "@bloody-roar/database";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { saveConversationMessage } from "../lib/chat-messages";
import { execute, loadSchema } from "./graphql-execute";

const address = () => `0x${randomBytes(20).toString("hex")}`;
const PLAINTEXT = "Correct-Horse-Battery-42";

describe.skipIf(!process.env.TEST_DATABASE_URL)("secret chat messages (real database)", () => {
  let client: Awaited<ReturnType<typeof prisma.user.create>>, developer: typeof client, outsider: typeof client, admin: typeof client;
  let issueId = "", openIssueId = "", tokenId = "", conversationId = "", applicationRoomId = "", secretId = "";

  beforeAll(async () => {
    assertTestDatabase(process.env.TEST_DATABASE_URL);
    vi.stubEnv("AI_EXTERNAL_GUARD", "");
    vi.stubEnv("CHAT_SECRET_KEY", "cd".repeat(32));
    await loadSchema();
    client = await prisma.user.create({ data: { walletAddress: address(), role: "CLIENT" } });
    developer = await prisma.user.create({ data: { walletAddress: address(), role: "DEVELOPER" } });
    outsider = await prisma.user.create({ data: { walletAddress: address(), role: "DEVELOPER" } });
    admin = await prisma.user.create({ data: { walletAddress: address(), role: "ADMIN" } });
    tokenId = (await prisma.token.create({ data: { symbol: "CSM", name: "Chat secret", address: address(), decimals: 6, chainId: 31337 } })).id;
    const issue = await prisma.issue.create({ data: { title: "Chat secret", description: "Chat secret fixture", category: "BUG_FIX", clientId: client.id, developerId: developer.id, status: "IN_PROGRESS", tokenId, bountyAmount: "100" } });
    issueId = issue.id;
    conversationId = (await prisma.$transaction((tx) => ensureWorkConversation(tx, issue))).id;
    openIssueId = (await prisma.issue.create({ data: { title: "Chat secret open", description: "Chat secret open fixture", category: "BUG_FIX", clientId: client.id, status: "OPEN", tokenId, bountyAmount: "100" } })).id;
    const application = await prisma.application.create({ data: { issueId: openIssueId, developerId: developer.id, status: "PENDING" } });
    applicationRoomId = (await prisma.conversation.create({ data: { kind: "APPLICATION", issueId: openIssueId, applicationId: application.id, participants: { create: [{ userId: client.id, role: "CLIENT" }, { userId: developer.id, role: "APPLICANT" }] } } })).id;
    secretId = (await saveConversationMessage(prisma, client, { conversationId, issueId, type: "SECRET", content: `staging key ${PLAINTEXT}` })).message.id;
  }, 60_000);

  afterAll(async () => {
    vi.unstubAllEnvs();
    const ids = [client?.id, developer?.id, outsider?.id, admin?.id].filter(Boolean);
    await prisma.notification.deleteMany({ where: { userId: { in: ids } } });
    await prisma.issue.deleteMany({ where: { id: { in: [issueId, openIssueId] } } });
    if (tokenId) await prisma.token.deleteMany({ where: { id: tokenId } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    await prisma.$disconnect();
  });

  it("stores only ciphertext and keeps the secret out of the notification", async () => {
    const stored = await prisma.message.findUniqueOrThrow({ where: { id: secretId } });
    expect(stored.type).toBe("SECRET");
    expect(stored.content).not.toContain(PLAINTEXT);
    const notification = await prisma.notification.findFirstOrThrow({ where: { userId: developer.id, data: { path: ["messageId"], equals: secretId } } });
    expect(notification.body).not.toContain(PLAINTEXT);
  });

  it("lists the message with empty content", async () => {
    const result = await execute(`query($id: ID!) { messages(conversationId: $id, first: 50) { edges { node { id type content } } } }`, { user: developer, db: prisma }, { id: conversationId });
    const node = (result.data as { messages: { edges: Array<{ node: { id: string; type: string; content: string } }> } }).messages.edges.find((edge) => edge.node.id === secretId)?.node;
    expect(node).toEqual({ id: secretId, type: "SECRET", content: "" });
  });

  it("reveals the plaintext to both participants only", async () => {
    const reveal = (user: typeof client) => execute(`mutation($id: ID!) { revealSecretMessage(id: $id) }`, { user, db: prisma }, { id: secretId });
    expect((await reveal(developer)).data).toEqual({ revealSecretMessage: `staging key ${PLAINTEXT}` });
    expect((await reveal(client)).data).toEqual({ revealSecretMessage: `staging key ${PLAINTEXT}` });
    expect((await reveal(outsider)).errors?.[0]?.extensions?.code).toBe("NOT_FOUND");
    expect((await reveal(admin)).errors?.[0]?.extensions?.code).toBe("NOT_FOUND");
  });

  it("keeps leading and trailing spaces in a secret", async () => {
    const id = (await saveConversationMessage(prisma, client, { conversationId, issueId, type: "SECRET", content: "  pa ss  " })).message.id;
    expect((await execute(`mutation($id: ID!) { revealSecretMessage(id: $id) }`, { user: developer, db: prisma }, { id })).data).toEqual({ revealSecretMessage: "  pa ss  " });
    await expect(saveConversationMessage(prisma, client, { conversationId, issueId, type: "SECRET", content: "   " })).rejects.toMatchObject({ extensions: { code: "BAD_USER_INPUT" } });
  });

  it("refuses a secret in an application room", async () => {
    await expect(saveConversationMessage(prisma, client, { conversationId: applicationRoomId, issueId: openIssueId, type: "SECRET", content: PLAINTEXT })).rejects.toMatchObject({ extensions: { code: "FORBIDDEN" } });
  });

  it("does not let the sender edit a secret", async () => {
    const edit = await execute(`mutation($id: ID!) { editMessage(id: $id, content: "changed") { id } }`, { user: client, db: prisma }, { id: secretId });
    expect(edit.errors?.[0]?.extensions?.code).toBe("FORBIDDEN");
  });

  it("does not reveal a secret from history the reader cleared", async () => {
    await prisma.conversationParticipant.updateMany({ where: { conversationId, userId: developer.id }, data: { clearedAt: new Date(Date.now() + 1000) } });
    const reveal = (user: typeof client) => execute(`mutation($id: ID!) { revealSecretMessage(id: $id) }`, { user, db: prisma }, { id: secretId });
    expect((await reveal(developer)).errors?.[0]?.extensions?.code).toBe("NOT_FOUND");
    expect((await reveal(client)).data).toEqual({ revealSecretMessage: `staging key ${PLAINTEXT}` });
  });
});
