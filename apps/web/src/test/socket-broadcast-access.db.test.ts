// @vitest-environment node
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createServer, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Server } from "socket.io";
import { io as createClient, type Socket as ClientSocket } from "socket.io-client";
import { prisma, ensureWorkConversation, type User } from "@bloody-roar/database";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { saveConversationMessage } from "../lib/chat-messages";
import { execute, loadSchema } from "./graphql-execute";

type Auth = { user: User; token: string };
type Handlers = {
  registerSocketHandlers: (io: Server) => void;
  broadcastConversationMessage: (io: Server, result: Awaited<ReturnType<typeof saveConversationMessage>>) => Promise<void>;
  broadcastMessageModified: (io: Server, message: Awaited<ReturnType<typeof saveConversationMessage>>["message"]) => Promise<void>;
};
type Bridge = {
  handleNotification: (io: Server, channel: string, rawPayload: string) => Promise<void>;
};

vi.mock("../lib/escrow/chain-time", () => ({ readChainTime: async () => new Date() }));

const address = () => `0x${randomBytes(20).toString("hex")}`;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe.skipIf(!process.env.TEST_DATABASE_URL)("socket broadcasts follow current database access", () => {
  let httpServer: HttpServer;
  let io: Server;
  let url = "";
  let handlers: Handlers;
  let bridge: Bridge;
  let signIn: (role: "CLIENT" | "DEVELOPER") => Promise<Auth>;
  let client: Auth, developer: Auth, rejected: Auth;
  let tokenId = "", issueId = "", conversationId = "";
  const sockets: ClientSocket[] = [];
  const users: string[] = [];
  const issues: string[] = [];
  const tokens: string[] = [];

  beforeAll(async () => {
    assertTestDatabase(process.env.TEST_DATABASE_URL);
    vi.stubEnv("AUTH_PRIVATE_KEY", `0x${"1".padStart(64, "0")}`);
    vi.stubEnv("AI_HASH_KEY", "socket-access-test");
    vi.stubEnv("AI_EXTERNAL_GUARD", "");
    const auth = await import("../lib/auth");
    handlers = await import("../socket/handlers");
    bridge = await import("../lib/realtime/escrow-bridge");
    signIn = async (role) => {
      const user = await prisma.user.create({ data: { role, walletAddress: address() } });
      users.push(user.id);
      const token = await auth.issueAuthToken(user.walletAddress);
      await prisma.session.create({ data: { userId: user.id, refreshHash: createHash("sha256").update(token).digest("hex"), nonce: randomUUID(), expiresAt: new Date(Date.now() + 60_000) } });
      return { user, token };
    };
    httpServer = createServer();
    io = new Server(httpServer);
    handlers.registerSocketHandlers(io);
    await loadSchema();
    await new Promise<void>((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
    url = `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}`;
  }, 60_000);

  beforeEach(async () => {
    [client, developer, rejected] = await Promise.all([signIn("CLIENT"), signIn("DEVELOPER"), signIn("DEVELOPER")]);
    tokenId = (await prisma.token.create({ data: { symbol: "BCA", name: "Socket access", address: address(), decimals: 6, chainId: 31337 } })).id;
    tokens.push(tokenId);
    const issue = await prisma.issue.create({ data: { title: "Socket access", description: "Socket access fixture", category: "BUG_FIX", clientId: client.user.id, developerId: rejected.user.id, status: "IN_PROGRESS", tokenId, bountyAmount: "100" } });
    issueId = issue.id;
    issues.push(issueId);
    conversationId = (await prisma.$transaction((tx) => ensureWorkConversation(tx, issue))).id;
  });

  afterAll(async () => {
    for (const socket of sockets) socket.disconnect();
    await new Promise<void>((resolve) => io.close(() => resolve()));
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    await prisma.notification.deleteMany({ where: { userId: { in: users } } });
    await prisma.issue.deleteMany({ where: { id: { in: issues } } });
    await prisma.token.deleteMany({ where: { id: { in: tokens } } });
    await prisma.session.deleteMany({ where: { userId: { in: users } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.$disconnect();
    vi.unstubAllEnvs();
  });

  const connect = (auth: Auth) => new Promise<ClientSocket>((resolve, reject) => {
    const socket = createClient(url, { auth: { token: auth.token }, transports: ["websocket"], forceNew: true });
    sockets.push(socket);
    socket.once("connect", () => resolve(socket));
    socket.once("connect_error", reject);
  });
  const joinTask = (socket: ClientSocket) => new Promise<string | undefined>((resolve) => socket.emit("task:join", issueId, resolve));
  const members = async (room: string) => (await io.in(room).fetchSockets()).map((socket) => (socket.data as { user: { id: string } }).user.id).sort();
  const moveToDeveloper = async () => {
    const issue = await prisma.issue.update({ where: { id: issueId }, data: { developerId: developer.user.id } });
    conversationId = (await prisma.$transaction((tx) => ensureWorkConversation(tx, issue))).id;
  };
  const record = (socket: ClientSocket) => {
    const events: string[] = [];
    for (const event of ["message:new", "message:modified", "escrow:invalidate", "inbox:update", "conversation:cleared"]) socket.on(event, () => events.push(event));
    return events;
  };

  it("stops new messages to a replaced developer and removes both chat rooms", async () => {
    const [clientSocket, developerSocket, rejectedSocket] = await Promise.all([connect(client), connect(developer), connect(rejected)]);
    expect(await joinTask(rejectedSocket)).toBeUndefined();
    await moveToDeveloper();
    expect(await joinTask(clientSocket)).toBeUndefined();
    expect(await joinTask(developerSocket)).toBeUndefined();
    const events = { client: record(clientSocket), developer: record(developerSocket), rejected: record(rejectedSocket) };

    const result = await saveConversationMessage(prisma, client.user, { conversationId, issueId, type: "TEXT", content: "terms update" });
    await handlers.broadcastConversationMessage(io, result);
    await sleep(100);

    expect(events.client).toContain("message:new");
    expect(events.developer).toContain("message:new");
    expect(events.rejected).not.toContain("message:new");
    expect(await members(`conv:${conversationId}`)).toEqual([client.user.id, developer.user.id].sort());
    expect(await members(`task:${issueId}`)).toEqual([client.user.id, developer.user.id].sort());
  });

  it("applies the same eviction before a message edit is broadcast", async () => {
    const [developerSocket, rejectedSocket] = await Promise.all([connect(developer), connect(rejected)]);
    expect(await joinTask(rejectedSocket)).toBeUndefined();
    await moveToDeveloper();
    expect(await joinTask(developerSocket)).toBeUndefined();
    const events = { developer: record(developerSocket), rejected: record(rejectedSocket) };
    const result = await saveConversationMessage(prisma, client.user, { conversationId, issueId, type: "TEXT", content: "before edit" });

    await handlers.broadcastMessageModified(io, result.message);
    await sleep(100);

    expect(events.developer).toContain("message:modified");
    expect(events.rejected).not.toContain("message:modified");
    expect(await members(`task:${issueId}`)).toEqual([developer.user.id]);
  });

  it("does not send an edit of a message older than the user's cleared history (US-207)", async () => {
    await moveToDeveloper();
    const [clientSocket, developerSocket] = await Promise.all([connect(client), connect(developer)]);
    expect(await joinTask(clientSocket)).toBeUndefined();
    expect(await joinTask(developerSocket)).toBeUndefined();
    const events = { client: record(clientSocket), developer: record(developerSocket) };
    const result = await saveConversationMessage(prisma, client.user, { conversationId, issueId, type: "TEXT", content: "old note" });
    await prisma.conversationParticipant.update({ where: { conversationId_userId: { conversationId, userId: developer.user.id } }, data: { clearedAt: new Date(Date.now() + 1000) } });

    await handlers.broadcastMessageModified(io, result.message);
    await sleep(100);

    expect(events.client).toContain("message:modified");
    expect(events.developer).not.toContain("message:modified");
    expect(events.client).toContain("inbox:update");
    expect(events.developer).not.toContain("inbox:update");
  });

  it("refreshes the inbox only when the modified message is the latest one (US-207)", async () => {
    await moveToDeveloper();
    const clientSocket = await connect(client);
    expect(await joinTask(clientSocket)).toBeUndefined();
    const events = record(clientSocket);
    const older = await saveConversationMessage(prisma, developer.user, { conversationId, issueId, type: "TEXT", content: "older" });
    const latest = await saveConversationMessage(prisma, developer.user, { conversationId, issueId, type: "TEXT", content: "latest" });
    await sleep(100);
    events.length = 0;

    await handlers.broadcastMessageModified(io, older.message);
    await sleep(100);
    expect(events).toContain("message:modified");
    expect(events).not.toContain("inbox:update");

    await handlers.broadcastMessageModified(io, latest.message);
    await sleep(100);
    expect(events).toContain("inbox:update");
  });

  it("refreshes the inbox after recalls and after editing the message that became the latest (US-207)", async () => {
    await moveToDeveloper();
    const clientSocket = await connect(client);
    expect(await joinTask(clientSocket)).toBeUndefined();
    const events = record(clientSocket);
    const a = await saveConversationMessage(prisma, developer.user, { conversationId, issueId, type: "TEXT", content: "A" });
    const b = await saveConversationMessage(prisma, developer.user, { conversationId, issueId, type: "TEXT", content: "B" });
    const recall = (id: string) => prisma.message.update({ where: { id }, data: { isDeleted: true }, include: { sender: true, attachments: true } });
    const step = async (message: Parameters<Handlers["broadcastMessageModified"]>[1]) => {
      await sleep(100);
      events.length = 0;
      await handlers.broadcastMessageModified(io, message);
      await sleep(100);
      return [...events];
    };

    expect(await step(await recall(b.message.id))).toContain("inbox:update");
    expect(await step(await prisma.message.update({ where: { id: a.message.id }, data: { content: "A2" }, include: { sender: true, attachments: true } }))).toContain("inbox:update");
    expect(await step(await recall(a.message.id))).toContain("inbox:update");
  });

  it("tells the user's other tabs that they cleared a conversation (US-207)", async () => {
    await moveToDeveloper();
    const [mine, theirs] = await Promise.all([connect(client), connect(developer)]);
    const events = { mine: record(mine), theirs: record(theirs) };
    (global as { __socketIO?: Server }).__socketIO = io;
    try {
      expect((await execute(`mutation($id: ID!) { clearConversation(conversationId: $id) }`, { user: client.user, db: prisma }, { id: conversationId })).data).toEqual({ clearConversation: true });
      await sleep(100);
    } finally {
      delete (global as { __socketIO?: Server }).__socketIO;
    }
    expect(events.mine).toContain("conversation:cleared");
    expect(events.theirs).not.toContain("conversation:cleared");
  });

  it("sends a live reply's quote only to members who have not cleared the original (US-207)", async () => {
    await moveToDeveloper();
    const [clientSocket, developerSocket] = await Promise.all([connect(client), connect(developer)]);
    expect(await joinTask(clientSocket)).toBeUndefined();
    expect(await joinTask(developerSocket)).toBeUndefined();
    const original = await saveConversationMessage(prisma, client.user, { conversationId, issueId, type: "TEXT", content: "Offer 100" });
    await prisma.conversationParticipant.update({ where: { conversationId_userId: { conversationId, userId: developer.user.id } }, data: { clearedAt: new Date() } });
    const got: Record<string, unknown> = {};
    clientSocket.on("message:new", (message: { replyQuote?: unknown }) => { got.client = message.replyQuote ?? null; });
    developerSocket.on("message:new", (message: { replyQuote?: unknown }) => { got.developer = message.replyQuote ?? null; });

    await handlers.broadcastConversationMessage(io, await saveConversationMessage(prisma, client.user, { conversationId, issueId, type: "TEXT", content: "Still valid?", replyToId: original.message.id }));
    await sleep(100);

    expect(got.client).toEqual({ senderId: client.user.id, senderName: null, content: "Offer 100", type: "TEXT", isDeleted: false });
    expect(got.developer).toBeNull();
  });

  it("does not replay a retried message to a member who cleared it (US-207)", async () => {
    await moveToDeveloper();
    const [clientSocket, developerSocket] = await Promise.all([connect(client), connect(developer)]);
    expect(await joinTask(clientSocket)).toBeUndefined();
    expect(await joinTask(developerSocket)).toBeUndefined();
    const input = { conversationId, issueId, type: "TEXT", content: "Message A", clientMessageId: randomUUID() };
    await saveConversationMessage(prisma, client.user, input);
    await prisma.conversationParticipant.update({ where: { conversationId_userId: { conversationId, userId: developer.user.id } }, data: { clearedAt: new Date(Date.now() + 1000) } });
    const events = { client: record(clientSocket), developer: record(developerSocket) };

    const retry = await saveConversationMessage(prisma, client.user, input);
    expect(retry.duplicate).toBe(true);
    await handlers.broadcastConversationMessage(io, retry);
    await sleep(100);

    expect(events.client).toContain("message:new");
    expect(events.developer).not.toContain("message:new");
  });

  it("tells an open application room to refresh when the bounty changes (US-172)", async () => {
    const application = await prisma.application.create({ data: { issueId, developerId: developer.user.id } });
    const room = await prisma.conversation.create({ data: { kind: "APPLICATION", issueId, applicationId: application.id, participants: { create: [{ userId: client.user.id, role: "CLIENT" }, { userId: developer.user.id, role: "APPLICANT" }] } } });
    const socket = await connect(developer);
    expect(await new Promise((resolve) => socket.emit("conversation:join", room.id, resolve))).toBeUndefined();
    let changed = 0;
    socket.on("conversation:changed", () => { changed += 1; });

    await bridge.handleNotification(io, "projection_changed", JSON.stringify({ issueId, escrowId: "esc_1", projectionVersion: 2 }));
    await sleep(100);

    expect(changed).toBe(1);
  });

  it("tells open rooms to refresh when the bounty changes outside escrow (US-194)", async () => {
    const admin = await prisma.user.create({ data: { role: "ADMIN", walletAddress: address() } });
    users.push(admin.id);
    const open = await prisma.issue.create({ data: { title: "Open bounty", description: "Open bounty fixture", category: "BUG_FIX", clientId: client.user.id, status: "OPEN", tokenId, bountyAmount: "100" } });
    issues.push(open.id);
    const application = await prisma.application.create({ data: { issueId: open.id, developerId: developer.user.id } });
    const room = await prisma.conversation.create({ data: { kind: "APPLICATION", issueId: open.id, applicationId: application.id, participants: { create: [{ userId: client.user.id, role: "CLIENT" }, { userId: developer.user.id, role: "APPLICANT" }] } } });
    const criterion = (isApproved: boolean) => prisma.testCase.create({ data: { issueId: open.id, title: "Sum works", description: "Adds two numbers", given: "two numbers", when: "adding", then: "returns the sum", isApproved } });
    const [approved, draft] = await Promise.all([criterion(true), criterion(false)]);
    const socket = await connect(client);
    expect(await new Promise((resolve) => socket.emit("conversation:join", room.id, resolve))).toBeUndefined();
    let changed = 0;
    socket.on("conversation:changed", () => { changed += 1; });
    (global as { __socketIO?: Server }).__socketIO = io;
    const run = async (user: User, query: string, variables: Record<string, unknown>) => {
      const before = changed;
      const result = await execute(query, { user, db: prisma }, variables);
      expect(result.errors).toBeUndefined();
      await sleep(150);
      return changed - before;
    };

    expect(await run(client.user, `mutation($id: ID!) { updateTestCase(input: { id: $id, title: "Sum still works" }) { id } }`, { id: approved.id })).toBe(1);
    expect(await run(client.user, `mutation($id: ID!) { deleteTestCase(id: $id) }`, { id: draft.id })).toBe(1);
    expect(await run(admin, `mutation($id: ID!) { adminHideIssue(issueId: $id, reason: "spam") }`, { id: open.id })).toBe(1);
    expect(await run(admin, `mutation($id: ID!) { adminUnhideIssue(issueId: $id) }`, { id: open.id })).toBe(1);
    expect(await run(client.user, `mutation($id: ID!) { cancelIssue(id: $id) { id } }`, { id: open.id })).toBe(1);
    delete (global as { __socketIO?: Server }).__socketIO;
  });

  const openBountyRoom = async () => {
    const open = await prisma.issue.create({ data: { title: "Open bounty", description: "Open bounty fixture", category: "BUG_FIX", clientId: client.user.id, status: "OPEN", tokenId, bountyAmount: "100" } });
    issues.push(open.id);
    const application = await prisma.application.create({ data: { issueId: open.id, developerId: developer.user.id } });
    return prisma.conversation.create({ data: { kind: "APPLICATION", issueId: open.id, applicationId: application.id, participants: { create: [{ userId: client.user.id, role: "CLIENT" }, { userId: developer.user.id, role: "APPLICANT" }] } } });
  };
  const countChanges = async (auth: Auth, roomIds: string[], action: () => Promise<void>) => {
    const socket = await connect(auth);
    for (const id of roomIds) expect(await new Promise((resolve) => socket.emit("conversation:join", id, resolve))).toBeUndefined();
    let changed = 0;
    socket.on("conversation:changed", () => { changed += 1; });
    (global as { __socketIO?: Server }).__socketIO = io;
    await action();
    await sleep(200);
    delete (global as { __socketIO?: Server }).__socketIO;
    return changed;
  };
  const banAs = async (target: User) => {
    const admin = await prisma.user.create({ data: { role: "ADMIN", walletAddress: address() } });
    users.push(admin.id);
    expect((await execute(`mutation($id: ID!) { banUser(input: { userId: $id, reason: "abuse of the platform" }) { id } }`, { user: admin, db: prisma }, { id: target.id })).errors).toBeUndefined();
  };

  it("refreshes the client's rooms when a developer with pending applications is banned (US-194)", async () => {
    const rooms = [await openBountyRoom(), await openBountyRoom()];
    expect(await countChanges(client, rooms.map((room) => room.id), () => banAs(developer.user))).toBe(2);
  });

  it("refreshes the applicant's rooms when the client of open bounties is banned (US-194)", async () => {
    const rooms = [await openBountyRoom(), await openBountyRoom()];
    expect(await countChanges(developer, rooms.map((room) => room.id), () => banAs(client.user))).toBe(2);
  });

  it("refreshes the work room when the client requests changes (US-194)", async () => {
    const deliveryHash = `0x${randomBytes(32).toString("hex")}`, deadline = new Date(Date.now() + 86_400_000);
    await prisma.escrowProjection.create({ data: { issueId, escrowKey: `test-${issueId}`, escrowIdHash: `0x${randomBytes(32).toString("hex")}`, chainId: 31337, contractAddress: address(), client: client.user.walletAddress, developer: rejected.user.walletAddress, arbiter: address(), feeRecipient: address(), amountRaw: "100000000", depositedAt: new Date(), deliveryDeadline: deadline, reviewDeadline: deadline, termsHash: `0x${randomBytes(32).toString("hex")}`, phase: "FUNDED", deliveryHash, lastProjectedBlock: 1n } });
    const submission = await prisma.submission.create({ data: { issueId, developerId: rejected.user.id, status: "SUBMITTED", deliveryHash } });
    const changed = await countChanges(client, [conversationId], async () => {
      expect((await execute(`mutation($id: ID!) { requestChanges(submissionId: $id, notes: "please revise") { changesRequested } }`, { user: client.user, db: prisma }, { id: submission.id })).data).toEqual({ requestChanges: { changesRequested: true } });
    });
    expect(changed).toBe(1);
  });

  it("removes a replaced developer from the task room before escrow events are sent", async () => {
    const [developerSocket, rejectedSocket] = await Promise.all([connect(developer), connect(rejected)]);
    expect(await joinTask(rejectedSocket)).toBeUndefined();
    await moveToDeveloper();
    expect(await joinTask(developerSocket)).toBeUndefined();
    const events = { developer: record(developerSocket), rejected: record(rejectedSocket) };

    await bridge.handleNotification(io, "projection_changed", JSON.stringify({ issueId, escrowId: "esc_1", projectionVersion: 2 }));
    await sleep(100);

    expect(events.developer).toContain("escrow:invalidate");
    expect(events.rejected).not.toContain("escrow:invalidate");
    expect(await members(`task:${issueId}`)).toEqual([developer.user.id]);
    expect(await members(`conv:${conversationId}`)).toEqual([developer.user.id]);
  });

  it("disconnects a banned user instead of trusting the handshake identity", async () => {
    const [clientSocket, rejectedSocket] = await Promise.all([connect(client), connect(rejected)]);
    expect(await joinTask(clientSocket)).toBeUndefined();
    expect(await joinTask(rejectedSocket)).toBeUndefined();
    const events = record(rejectedSocket);
    await prisma.user.update({ where: { id: rejected.user.id }, data: { isBanned: true } });

    const result = await saveConversationMessage(prisma, client.user, { conversationId, issueId, type: "TEXT", content: "still there?" });
    await handlers.broadcastConversationMessage(io, result);
    await sleep(100);

    expect(events).not.toContain("message:new");
    expect(rejectedSocket.connected).toBe(false);
    expect(await members(`conv:${conversationId}`)).toEqual([client.user.id]);
  });
});
