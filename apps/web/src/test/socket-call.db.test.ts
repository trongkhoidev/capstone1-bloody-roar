// @vitest-environment node
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createServer, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Server } from "socket.io";
import { io as createClient, type Socket as ClientSocket } from "socket.io-client";
import { prisma, ensureWorkConversation, type User } from "@bloody-roar/database";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";

type Auth = { user: User; token: string };
const address = () => `0x${randomBytes(20).toString("hex")}`;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe.skipIf(!process.env.TEST_DATABASE_URL)("voice call signaling", () => {
  let httpServer: HttpServer;
  let io: Server;
  let url = "";
  let signIn: (role: "CLIENT" | "DEVELOPER" | "ADMIN") => Promise<Auth>;
  let client: Auth, developer: Auth, outsider: Auth;
  let conversationId = "";
  const sockets: ClientSocket[] = [];
  const users: string[] = [];
  const issues: string[] = [];
  const tokens: string[] = [];

  beforeAll(async () => {
    assertTestDatabase(process.env.TEST_DATABASE_URL);
    vi.stubEnv("AUTH_PRIVATE_KEY", `0x${"1".padStart(64, "0")}`);
    vi.stubEnv("AI_HASH_KEY", "socket-call-test");
    vi.stubEnv("AI_EXTERNAL_GUARD", "");
    const auth = await import("../lib/auth");
    const handlers = await import("../socket/handlers");
    signIn = async (role) => {
      const user = await prisma.user.create({ data: { role, walletAddress: address(), name: `${role} user` } });
      users.push(user.id);
      const token = await auth.issueAuthToken(user.walletAddress);
      await prisma.session.create({ data: { userId: user.id, refreshHash: createHash("sha256").update(token).digest("hex"), nonce: randomUUID(), expiresAt: new Date(Date.now() + 60_000) } });
      return { user, token };
    };
    httpServer = createServer();
    io = new Server(httpServer);
    handlers.registerSocketHandlers(io as never);
    await new Promise<void>((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
    url = `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}`;
  }, 60_000);

  const fixtureIssue = async (status: "IN_PROGRESS" | "OPEN" = "IN_PROGRESS", owner = client) => {
    const tokenId = (await prisma.token.create({ data: { symbol: "CAL", name: "Call", address: address(), decimals: 6, chainId: 31337 } })).id;
    tokens.push(tokenId);
    const issue = await prisma.issue.create({ data: { title: "Call room", description: "Call fixture", category: "BUG_FIX", clientId: owner.user.id, developerId: status === "OPEN" ? null : developer.user.id, status, tokenId, bountyAmount: "100" } });
    issues.push(issue.id);
    return issue;
  };

  beforeEach(async () => {
    [client, developer, outsider] = await Promise.all([signIn("CLIENT"), signIn("DEVELOPER"), signIn("DEVELOPER")]);
    const issue = await fixtureIssue();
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

  const callIds = new WeakMap<ClientSocket, string>();
  const connect = (auth: Auth) => new Promise<ClientSocket>((resolve, reject) => {
    const socket = createClient(url, { auth: { token: auth.token }, transports: ["websocket"], forceNew: true });
    sockets.push(socket);
    socket.on("call:incoming", (data: { callId: string }) => callIds.set(socket, data.callId));
    socket.on("call:ended", () => callIds.delete(socket));
    socket.once("connect", () => resolve(socket));
    socket.once("connect_error", reject);
  });
  const emit = (socket: ClientSocket, event: string, ...args: unknown[]) => new Promise<string | undefined>((resolve) => socket.emit(event, ...args, resolve));
  const accept = async (socket: ClientSocket, room = conversationId) => {
    for (let tries = 0; !callIds.has(socket) && tries < 30; tries += 1) await sleep(10);
    return emit(socket, "call:accept", room, callIds.get(socket) ?? "");
  };
  const joined = async (auth: Auth, room = conversationId) => {
    const socket = await connect(auth);
    expect(await emit(socket, "conversation:join", room)).toBeUndefined();
    return socket;
  };
  const record = (socket: ClientSocket) => {
    const events: Array<[string, unknown]> = [];
    socket.onAny((event: string, data: unknown) => events.push([event, data]));
    return events;
  };
  const systemLines = () => prisma.message.findMany({ where: { conversationId, type: "SYSTEM" }, select: { content: true, senderId: true } });

  it("refuses outsiders, admins, banned users and application rooms", async () => {
    const outsiderSocket = await connect(outsider);
    expect(await emit(outsiderSocket, "call:invite", conversationId)).toBeTruthy();

    const admin = await signIn("ADMIN");
    expect(await emit(await connect(admin), "call:invite", conversationId)).toBeTruthy();

    const clientSocket = await joined(client);
    await prisma.user.update({ where: { id: client.user.id }, data: { isBanned: true } });
    (await import("../lib/auth")).clearAuthCache();
    expect(await emit(clientSocket, "call:invite", conversationId)).toBeTruthy();

    const open = await fixtureIssue("OPEN");
    const application = await prisma.application.create({ data: { issueId: open.id, developerId: developer.user.id, message: "Hire me please" } });
    const room = await prisma.conversation.create({ data: { kind: "APPLICATION", issueId: open.id, applicationId: application.id, participants: { create: [{ userId: developer.user.id, role: "DEVELOPER" }] } } });
    const developerSocket = await connect(developer);
    expect(await emit(developerSocket, "conversation:join", room.id)).toBeUndefined();
    expect(await emit(developerSocket, "call:invite", room.id)).toBeTruthy();

    const rejected = await prisma.application.create({ data: { issueId: (await fixtureIssue("OPEN")).id, developerId: developer.user.id, message: "Hire me please", status: "REJECTED" } });
    const rejectedRoom = await prisma.conversation.create({ data: { kind: "APPLICATION", issueId: rejected.issueId, applicationId: rejected.id, participants: { create: [{ userId: developer.user.id, role: "DEVELOPER" }] } } });
    await emit(developerSocket, "conversation:join", rejectedRoom.id);
    expect(await emit(developerSocket, "call:invite", rejectedRoom.id)).toBeTruthy();
  });

  it("rings a callee who connects while the call is already ringing", async () => {
    const clientSocket = await joined(client);
    expect(await emit(clientSocket, "call:invite", conversationId)).toBeUndefined();
    const late = createClient(url, { auth: { token: developer.token }, transports: ["websocket"], forceNew: true, autoConnect: false });
    sockets.push(late);
    const events = record(late);
    await new Promise<void>((resolve) => { late.once("connect", () => resolve()); late.connect(); });
    await sleep(200);
    expect(events).toContainEqual(["call:incoming", { conversationId, callerName: "CLIENT user", callId: expect.any(String) }]);
    expect(await emit(clientSocket, "call:end", conversationId)).toBeUndefined();
    await sleep(200);
  });

  it("allows calls in a disputed room without telling the admin watching it", async () => {
    await prisma.issue.update({ where: { id: (await prisma.conversation.findUniqueOrThrow({ where: { id: conversationId } })).issueId }, data: { status: "DISPUTED" } });
    const adminSocket = await joined(await signIn("ADMIN"));
    const adminEvents = record(adminSocket);
    const [clientSocket, developerSocket] = await Promise.all([joined(client), joined(developer)]);
    expect(await emit(clientSocket, "call:invite", conversationId)).toBeUndefined();
    expect(await emit(developerSocket, "call:decline", conversationId)).toBeUndefined();
    await sleep(200);
    expect(adminEvents.filter(([event]) => event.startsWith("call:"))).toEqual([]);
    expect(await systemLines()).toHaveLength(1);
  });

  it("treats a user who is on a call as busy in every room", async () => {
    const otherClient = await signIn("CLIENT");
    const otherRoom = (await prisma.$transaction(async (tx) => ensureWorkConversation(tx, await fixtureIssue("IN_PROGRESS", otherClient)))).id;
    const [clientSocket, developerSocket] = await Promise.all([joined(client), joined(developer)]);
    expect(await emit(developerSocket, "conversation:join", otherRoom)).toBeUndefined();
    const otherSocket = await joined(otherClient, otherRoom);
    expect(await emit(clientSocket, "call:invite", conversationId)).toBeUndefined();
    expect(await emit(otherSocket, "call:invite", otherRoom)).toBe("The other party is already in a call");
    expect(await emit(developerSocket, "call:invite", otherRoom)).toBe("You are already in a call");
    expect(await emit(clientSocket, "call:end", conversationId)).toBeUndefined();
    await sleep(200);
  });

  it("refuses an Accept meant for an earlier call (US-174 review)", async () => {
    const [clientSocket, developerSocket] = await Promise.all([joined(client), joined(developer)]);
    expect(await emit(clientSocket, "call:invite", conversationId)).toBeUndefined();
    for (let tries = 0; !callIds.has(developerSocket) && tries < 30; tries += 1) await sleep(10);
    const first = callIds.get(developerSocket);
    expect(await emit(clientSocket, "call:end", conversationId)).toBeUndefined();
    await sleep(100);
    expect(await emit(clientSocket, "call:invite", conversationId)).toBeUndefined();
    const events = record(clientSocket);
    expect(await emit(developerSocket, "call:accept", conversationId, first)).toBe("This call is no longer ringing");
    await sleep(100);
    expect(events.map(([event]) => event)).not.toContain("call:accepted");
    expect(await accept(developerSocket)).toBeUndefined();
  });

  it("ends the call when an admin bans one side mid-call", async () => {
    const handlers = await import("../socket/handlers");
    const [clientSocket, developerSocket] = await Promise.all([joined(client), joined(developer)]);
    const events = record(clientSocket);
    expect(await emit(clientSocket, "call:invite", conversationId)).toBeUndefined();
    expect(await accept(developerSocket)).toBeUndefined();
    await prisma.user.update({ where: { id: developer.user.id }, data: { isBanned: true } });
    Object.assign(globalThis, { __socketIO: io });
    handlers.disconnectUserSockets(developer.user.id);
    await sleep(300);
    expect(events.map(([event]) => event)).toContain("call:ended");
    expect(await systemLines()).toEqual([{ content: "Voice call from CLIENT user could not connect", senderId: client.user.id }]);
  });

  it("rings only the other party, reports busy, relays signals to the peer and logs one SYSTEM line", async () => {
    const [clientSocket, developerSocket, outsiderSocket] = await Promise.all([joined(client), joined(developer), connect(outsider)]);
    const events = { client: record(clientSocket), developer: record(developerSocket), outsider: record(outsiderSocket) };

    expect(await emit(clientSocket, "call:invite", conversationId)).toBeUndefined();
    await sleep(100);
    expect(events.developer.map(([event]) => event)).toContain("call:incoming");
    expect(events.client.map(([event]) => event)).not.toContain("call:incoming");
    expect(await emit(developerSocket, "call:invite", conversationId)).toBe("You are already in a call");
    expect(await accept(outsiderSocket)).toBeTruthy();

    expect(await accept(developerSocket)).toBeUndefined();
    const offer = { description: { type: "offer", sdp: "v=0" } };
    expect(await emit(clientSocket, "call:signal", conversationId, offer)).toBeUndefined();
    expect(await emit(outsiderSocket, "call:signal", conversationId, offer)).toBeTruthy();
    await sleep(100);
    expect(events.client.map(([event]) => event)).toContain("call:accepted");
    expect(events.developer.filter(([event]) => event === "call:signal")).toEqual([["call:signal", { conversationId, signal: offer }]]);
    expect(events.client.filter(([event]) => event === "call:signal")).toEqual([]);

    expect(await emit(developerSocket, "call:connected", conversationId)).toBeUndefined();
    expect(await emit(developerSocket, "call:end", conversationId)).toBeUndefined();
    expect(await emit(clientSocket, "call:end", conversationId)).toBeTruthy();
    await sleep(200);
    expect(await systemLines()).toEqual([{ content: "Voice call by CLIENT user, 00:00", senderId: client.user.id }]);
    expect(events.client.map(([event]) => event)).toEqual(expect.arrayContaining(["call:ended", "message:new"]));
    expect(events.outsider).toEqual([]);
  });

  it("logs the call while the bounty awaits funding and the developer is only a participant", async () => {
    await prisma.issue.update({ where: { id: (await prisma.conversation.findUniqueOrThrow({ where: { id: conversationId } })).issueId }, data: { status: "AWAITING_FUNDING", developerId: null } });
    const [clientSocket, developerSocket] = await Promise.all([joined(client), joined(developer)]);
    expect(await emit(clientSocket, "call:invite", conversationId)).toBeUndefined();
    expect(await accept(developerSocket)).toBeUndefined();
    expect(await emit(clientSocket, "call:connected", conversationId)).toBeUndefined();
    expect(await emit(developerSocket, "call:end", conversationId)).toBeUndefined();
    await sleep(200);
    expect(await systemLines()).toEqual([{ content: "Voice call by CLIENT user, 00:00", senderId: client.user.id }]);
  });

  it("logs an accepted call that never connected without a duration", async () => {
    const [clientSocket, developerSocket] = await Promise.all([joined(client), joined(developer)]);
    expect(await emit(clientSocket, "call:invite", conversationId)).toBeUndefined();
    expect(await accept(developerSocket)).toBeUndefined();
    expect(await emit(clientSocket, "call:end", conversationId)).toBeUndefined();
    await sleep(200);
    expect(await systemLines()).toEqual([{ content: "Voice call from CLIENT user could not connect", senderId: client.user.id }]);
  });

  it("limits how often one user can start calls and tells the caller why a call ended", async () => {
    const [clientSocket, developerSocket] = await Promise.all([joined(client), joined(developer)]);
    const events = record(clientSocket);
    expect(await emit(clientSocket, "call:invite", conversationId)).toBeUndefined();
    expect(await emit(developerSocket, "call:decline", conversationId)).toBeUndefined();
    await sleep(100);
    expect(events).toContainEqual(["call:ended", { conversationId, callId: expect.any(String), reason: "declined" }]);
    for (let n = 0; n < 4; n++) {
      expect(await emit(clientSocket, "call:invite", conversationId)).toBeUndefined();
      expect(await emit(clientSocket, "call:end", conversationId)).toBeUndefined();
    }
    expect(await emit(clientSocket, "call:invite", conversationId)).toBe("Too many calls, try again in a minute");
    await vi.waitFor(async () => expect(await systemLines()).toHaveLength(5), { timeout: 5_000 });
  });

  it("stops relaying and ends the call once the bounty leaves a writable state", async () => {
    const [clientSocket, developerSocket] = await Promise.all([joined(client), joined(developer)]);
    const events = record(developerSocket);
    expect(await emit(clientSocket, "call:invite", conversationId)).toBeUndefined();
    expect(await accept(developerSocket)).toBeUndefined();
    await prisma.issue.update({ where: { id: (await prisma.conversation.findUniqueOrThrow({ where: { id: conversationId } })).issueId }, data: { status: "COMPLETED" } });
    expect(await emit(clientSocket, "call:signal", conversationId, { description: { type: "offer", sdp: "v=0" } })).toBeTruthy();
    await sleep(200);
    expect(events.map(([event]) => event)).not.toContain("call:signal");
    expect(events.map(([event]) => event)).toContain("call:ended");
    expect(await systemLines()).toHaveLength(1);
  });

  const switchDeveloper = async () => {
    const next = await signIn("DEVELOPER");
    const room = await prisma.conversation.findUniqueOrThrow({ where: { id: conversationId } });
    const issue = await prisma.issue.update({ where: { id: room.issueId }, data: { developerId: next.user.id } });
    const nextRoom = (await prisma.$transaction((tx) => ensureWorkConversation(tx, issue))).id;
    return Object.assign(next, { nextRoom });
  };

  it("logs a call that outlived a developer change without bringing the old developer back", async () => {
    const [clientSocket, developerSocket] = await Promise.all([joined(client), joined(developer)]);
    expect(await emit(clientSocket, "call:invite", conversationId)).toBeUndefined();
    expect(await accept(developerSocket)).toBeUndefined();
    const next = await switchDeveloper();
    expect(await emit(clientSocket, "call:end", conversationId)).toBeUndefined();
    await sleep(200);
    expect(await systemLines()).toHaveLength(1);
    const members = await prisma.conversationParticipant.findMany({ where: { conversationId }, select: { userId: true } });
    expect(members.map((m) => m.userId)).toEqual([client.user.id]);
    expect(next.nextRoom).not.toBe(conversationId);
  });

  it("does not relay signals to a developer who was replaced", async () => {
    const [clientSocket, developerSocket] = await Promise.all([joined(client), joined(developer)]);
    const events = record(developerSocket);
    expect(await emit(clientSocket, "call:invite", conversationId)).toBeUndefined();
    expect(await accept(developerSocket)).toBeUndefined();
    await switchDeveloper();
    expect(await emit(clientSocket, "call:signal", conversationId, { description: { type: "offer", sdp: "v=0" } })).toBeTruthy();
    await sleep(200);
    expect(events.map(([event]) => event)).not.toContain("call:signal");
    expect(events.map(([event]) => event)).toContain("call:ended");
  });

  it("does not relay ICE candidates to a developer who was replaced", async () => {
    const [clientSocket, developerSocket] = await Promise.all([joined(client), joined(developer)]);
    const events = record(developerSocket);
    expect(await emit(clientSocket, "call:invite", conversationId)).toBeUndefined();
    expect(await accept(developerSocket)).toBeUndefined();
    expect(await emit(clientSocket, "call:signal", conversationId, { description: { type: "offer", sdp: "v=0" } })).toBeUndefined();
    await sleep(100);
    await switchDeveloper();
    expect(await emit(clientSocket, "call:signal", conversationId, { candidate: { candidate: "candidate:1 1 udp 1 10.0.0.1 9 typ host", sdpMid: "0" } })).toBeTruthy();
    await sleep(200);
    expect(events.filter(([event]) => event === "call:signal")).toHaveLength(1);
  });

  it("ends a quiet call when the developer changes so the new developer can call", async () => {
    const handlers = await import("../socket/handlers");
    const [clientSocket, developerSocket] = await Promise.all([joined(client), joined(developer)]);
    expect(await emit(clientSocket, "call:invite", conversationId)).toBeUndefined();
    expect(await accept(developerSocket)).toBeUndefined();
    const next = await switchDeveloper();
    await handlers.evictIssueChat(io as never, (await prisma.conversation.findUniqueOrThrow({ where: { id: conversationId } })).issueId);
    await sleep(200);
    expect(await systemLines()).toHaveLength(1);
    const nextSocket = await joined(next, next.nextRoom);
    expect(await emit(nextSocket, "call:invite", next.nextRoom)).toBeUndefined();
    expect(await emit(nextSocket, "call:end", next.nextRoom)).toBeUndefined();
    await sleep(200);
  });

  it("logs a missed call when the callee declines or the caller drops", async () => {
    const [clientSocket, developerSocket] = await Promise.all([joined(client), joined(developer)]);
    expect(await emit(clientSocket, "call:invite", conversationId)).toBeUndefined();
    expect(await emit(developerSocket, "call:decline", conversationId)).toBeUndefined();
    expect(await emit(developerSocket, "call:invite", conversationId)).toBeUndefined();
    developerSocket.disconnect();
    await sleep(300);
    expect(await systemLines()).toEqual(expect.arrayContaining([
      { content: "Missed voice call from CLIENT user", senderId: client.user.id },
      { content: "Missed voice call from DEVELOPER user", senderId: developer.user.id },
    ]));
    expect(await emit(clientSocket, "call:invite", conversationId)).toBeUndefined();
    expect(await emit(clientSocket, "call:end", conversationId)).toBeUndefined();
    await sleep(200);
  });

  it("ends the call when the developer change comes from a second copy of the handlers module, as in the GraphQL bundle", async () => {
    const [clientSocket, developerSocket] = await Promise.all([joined(client), joined(developer)]);
    const events = record(clientSocket);
    expect(await emit(clientSocket, "call:invite", conversationId)).toBeUndefined();
    expect(await accept(developerSocket)).toBeUndefined();
    await switchDeveloper();
    vi.resetModules();
    const graphqlCopy = await import("../socket/handlers");
    await graphqlCopy.evictIssueChat(io as never, (await prisma.conversation.findUniqueOrThrow({ where: { id: conversationId } })).issueId);
    await sleep(300);
    expect(events.map(([event]) => event)).toContain("call:ended");
    expect(await systemLines()).toHaveLength(1);
  });
});
