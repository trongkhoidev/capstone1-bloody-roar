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

  const fixtureIssue = async (status: "IN_PROGRESS" | "OPEN" = "IN_PROGRESS") => {
    const tokenId = (await prisma.token.create({ data: { symbol: "CAL", name: "Call", address: address(), decimals: 6, chainId: 31337 } })).id;
    tokens.push(tokenId);
    const issue = await prisma.issue.create({ data: { title: "Call room", description: "Call fixture", category: "BUG_FIX", clientId: client.user.id, developerId: status === "OPEN" ? null : developer.user.id, status, tokenId, bountyAmount: "100" } });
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

  const connect = (auth: Auth) => new Promise<ClientSocket>((resolve, reject) => {
    const socket = createClient(url, { auth: { token: auth.token }, transports: ["websocket"], forceNew: true });
    sockets.push(socket);
    socket.once("connect", () => resolve(socket));
    socket.once("connect_error", reject);
  });
  const emit = (socket: ClientSocket, event: string, ...args: unknown[]) => new Promise<string | undefined>((resolve) => socket.emit(event, ...args, resolve));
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
  });

  it("rings only the other party, reports busy, relays signals to the peer and logs one SYSTEM line", async () => {
    const [clientSocket, developerSocket, outsiderSocket] = await Promise.all([joined(client), joined(developer), connect(outsider)]);
    const events = { client: record(clientSocket), developer: record(developerSocket), outsider: record(outsiderSocket) };

    expect(await emit(clientSocket, "call:invite", conversationId)).toBeUndefined();
    await sleep(100);
    expect(events.developer.map(([event]) => event)).toContain("call:incoming");
    expect(events.client.map(([event]) => event)).not.toContain("call:incoming");
    expect(await emit(developerSocket, "call:invite", conversationId)).toBe("The other party is already in a call");
    expect(await emit(outsiderSocket, "call:accept", conversationId)).toBeTruthy();

    expect(await emit(developerSocket, "call:accept", conversationId)).toBeUndefined();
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
    expect(await emit(developerSocket, "call:accept", conversationId)).toBeUndefined();
    expect(await emit(clientSocket, "call:connected", conversationId)).toBeUndefined();
    expect(await emit(developerSocket, "call:end", conversationId)).toBeUndefined();
    await sleep(200);
    expect(await systemLines()).toEqual([{ content: "Voice call by CLIENT user, 00:00", senderId: client.user.id }]);
  });

  it("logs an accepted call that never connected without a duration", async () => {
    const [clientSocket, developerSocket] = await Promise.all([joined(client), joined(developer)]);
    expect(await emit(clientSocket, "call:invite", conversationId)).toBeUndefined();
    expect(await emit(developerSocket, "call:accept", conversationId)).toBeUndefined();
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
    expect(events).toContainEqual(["call:ended", { conversationId, reason: "declined" }]);
    for (let n = 0; n < 4; n++) {
      expect(await emit(clientSocket, "call:invite", conversationId)).toBeUndefined();
      expect(await emit(clientSocket, "call:end", conversationId)).toBeUndefined();
    }
    expect(await emit(clientSocket, "call:invite", conversationId)).toBe("Too many calls, try again in a minute");
    await sleep(200);
    expect(await systemLines()).toHaveLength(5);
  });

  it("stops relaying and ends the call once the bounty leaves a writable state", async () => {
    const [clientSocket, developerSocket] = await Promise.all([joined(client), joined(developer)]);
    const events = record(developerSocket);
    expect(await emit(clientSocket, "call:invite", conversationId)).toBeUndefined();
    expect(await emit(developerSocket, "call:accept", conversationId)).toBeUndefined();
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
    await prisma.$transaction((tx) => ensureWorkConversation(tx, issue));
    return next;
  };

  it("logs a call that outlived a developer change without bringing the old developer back", async () => {
    const [clientSocket, developerSocket] = await Promise.all([joined(client), joined(developer)]);
    expect(await emit(clientSocket, "call:invite", conversationId)).toBeUndefined();
    expect(await emit(developerSocket, "call:accept", conversationId)).toBeUndefined();
    const next = await switchDeveloper();
    expect(await emit(clientSocket, "call:end", conversationId)).toBeUndefined();
    await sleep(200);
    expect(await systemLines()).toHaveLength(1);
    const members = await prisma.conversationParticipant.findMany({ where: { conversationId }, select: { userId: true } });
    expect(members.map((m) => m.userId).sort()).toEqual([client.user.id, next.user.id].sort());
  });

  it("does not relay signals to a developer who was replaced", async () => {
    const [clientSocket, developerSocket] = await Promise.all([joined(client), joined(developer)]);
    const events = record(developerSocket);
    expect(await emit(clientSocket, "call:invite", conversationId)).toBeUndefined();
    expect(await emit(developerSocket, "call:accept", conversationId)).toBeUndefined();
    await switchDeveloper();
    expect(await emit(clientSocket, "call:signal", conversationId, { description: { type: "offer", sdp: "v=0" } })).toBeTruthy();
    await sleep(200);
    expect(events.map(([event]) => event)).not.toContain("call:signal");
    expect(events.map(([event]) => event)).toContain("call:ended");
  });

  it("ends a quiet call when the developer changes so the new developer can call", async () => {
    const handlers = await import("../socket/handlers");
    const [clientSocket, developerSocket] = await Promise.all([joined(client), joined(developer)]);
    expect(await emit(clientSocket, "call:invite", conversationId)).toBeUndefined();
    expect(await emit(developerSocket, "call:accept", conversationId)).toBeUndefined();
    const next = await switchDeveloper();
    await handlers.evictIssueChat(io as never, (await prisma.conversation.findUniqueOrThrow({ where: { id: conversationId } })).issueId);
    await sleep(200);
    expect(await systemLines()).toHaveLength(1);
    const nextSocket = await joined(next);
    expect(await emit(nextSocket, "call:invite", conversationId)).toBeUndefined();
    expect(await emit(nextSocket, "call:end", conversationId)).toBeUndefined();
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
});
