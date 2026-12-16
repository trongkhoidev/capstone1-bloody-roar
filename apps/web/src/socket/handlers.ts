// apps/web/src/socket/handlers.ts
// =============================================================================
// Socket.io event handlers — Sprint 0 scaffold
// Sprint 1: Add auth middleware + room management
// Sprint 2: Add AI Guard integration
// =============================================================================

import type { Server } from "socket.io";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { ServerToClientEvents, ClientToServerEvents, ChatMessagePayload } from "@bloody-roar/shared";
import { prisma, postSystemMessage, type Prisma } from "@bloody-roar/database";
import { createLogger } from "../lib/logger";
import { tokenFromCookieHeader, verifyJWT } from "../lib/auth";
import { accessibleConversation, workConversation } from "../lib/conversations";
import { saveConversationMessage, enforceMessageRate } from "../lib/chat-messages";
import { visibleContent } from "../lib/chat-secret";
import { canReadConversation, canWriteConversation } from "../lib/chat-access";
import { rateLimit } from "../lib/rate-limit";

const log = createLogger("socket.io");
type StoredMessage = Prisma.MessageGetPayload<{
  include: { attachments: true };
}>;
type ChatRoom = Prisma.ConversationGetPayload<{
  include: { issue: true; application: true; participants: true };
}>;
type BroadcastMessage = StoredMessage & {
  sender: { id: string; name: string | null; avatar: string | null };
};
type EvictableSocket = {
  id: string;
  data: { token?: string };
  leave(room: string): Promise<void> | void;
  disconnect(close?: boolean): void;
};
type RoomServer = {
  in(room: string): { fetchSockets(): Promise<EvictableSocket[]> };
  to(room: string): { emit(event: "conversation:changed"): unknown };
};

type ActiveCall = {
  id: string; callerId: string; callerName: string; calleeId: string;
  callerSocket: string; calleeSocket: string | null; startedAt: number | null; connectedAt: number | null; timer: ReturnType<typeof setTimeout>; relay: Promise<void>; end: () => void;
};
const callStore = globalThis as typeof globalThis & { __voiceCalls?: Map<string, ActiveCall> };
const calls = (callStore.__voiceCalls ??= new Map<string, ActiveCall>());
const onCall = (userId: string) => [...calls.values()].some((call) => call.callerId === userId || call.calleeId === userId);
const RING_MS = 45_000;
const CallSignalSchema = z.object({
  description: z.object({ type: z.enum(["offer", "answer", "pranswer", "rollback"]), sdp: z.string().max(20_000).optional() }).strict().optional(),
  candidate: z.object({ candidate: z.string().max(2_000).optional(), sdpMid: z.string().max(100).nullish(), sdpMLineIndex: z.number().int().min(0).max(100).nullish(), usernameFragment: z.string().max(256).nullish() }).strict().optional(),
}).strict();
const clock = (seconds: number) => `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;

const roomNames = (room: ChatRoom) => room.kind === "ISSUE_WORK" && room.participants.some((p) => p.role === "DEVELOPER") ? [`conv:${room.id}`, `task:${room.issueId}`] : [`conv:${room.id}`];

async function socketUser(token: string | undefined) {
  const verified = token ? await verifyJWT(token) : null;
  if (!verified) return null;
  const user = await prisma.user.findUnique({
    where: { id: verified.id },
    select: { id: true, role: true, isBanned: true },
  });
  return user && !user.isBanned ? user : null;
}

async function evictUnauthorized(io: RoomServer, room: ChatRoom, rooms: string[]): Promise<void> {
  const sockets = new Map<string, EvictableSocket>();
  for (const name of rooms) for (const socket of await io.in(name).fetchSockets()) sockets.set(socket.id, socket);
  await Promise.all([...sockets.values()].map(async (socket) => {
    const user = await socketUser(socket.data.token);
    const member = Boolean(user && room.participants.some((participant) => participant.userId === user.id));
    if (user && canReadConversation(room, room.issue, room.application, user, member)) return;
    await Promise.all(rooms.map((name) => socket.leave(name)));
    if (!user) socket.disconnect(true);
  }));
}

export async function evictIssueChat(io: RoomServer, issueId: string): Promise<void> {
  const rooms = await prisma.conversation.findMany({
    where: { issueId, kind: "ISSUE_WORK" },
    include: { issue: true, application: true, participants: true },
  });
  for (const room of rooms) {
    await evictUnauthorized(io, room, roomNames(room));
    const call = calls.get(room.id);
    const canCall = (id: string) => canWriteConversation(room, room.issue, room.application, { id, role: room.participants.find((p) => p.userId === id)?.role ?? "" }, room.participants.some((p) => p.userId === id));
    if (call && !(canCall(call.callerId) && canCall(call.calleeId))) call.end();
  }
  for (const { id } of await prisma.conversation.findMany({ where: { issueId }, select: { id: true } })) io.to(`conv:${id}`).emit("conversation:changed");
}

export function notifyIssueAccessChanged(issueId: string): void {
  try {
    void evictIssueChat(getSocketIO(), issueId).catch((error) => log.error({ error, issueId }, "Failed to update chat room access"));
  } catch {
    return;
  }
}

export function toMessagePayload(
  message: StoredMessage,
  sender: { id: string; name: string | null; avatar: string | null },
): ChatMessagePayload {
  const attachment = message.isDeleted ? undefined : message.attachments[0];
  return {
    id: message.id,
    content: visibleContent(message),
    type: message.type,
    senderId: sender.id,
    senderName: sender.name || "Anonymous",
    ...(sender.avatar ? { senderAvatar: sender.avatar } : {}),
    issueId: message.issueId,
    conversationId: message.conversationId ?? "",
    wasModified: message.wasModified,
    ...(attachment ? { attachmentId: attachment.id } : {}),
    ...(attachment?.fileUrl ? { fileUrl: attachment.fileUrl } : {}),
    ...(attachment?.fileName ? { fileName: attachment.fileName } : {}),
    ...(attachment ? { fileSize: attachment.fileSize, fileMime: attachment.fileMime } : {}),
    ...(message.pinnedById ? { pinnedById: message.pinnedById } : {}),
    ...(message.isDeleted ? { isDeleted: true } : {}),
    ...(message.editedAt ? { editedAt: message.editedAt.toISOString() } : {}),
    ...(message.replyToId ? { replyToId: message.replyToId } : {}),
    createdAt: message.createdAt.toISOString(),
  };
}

/**
 * Register all Socket.io event handlers
 * Called once when the server starts
 */
export function registerSocketHandlers(
  io: Server<ClientToServerEvents, ServerToClientEvents>,
): void {
  log.info("Socket.io handlers registered");

  // -----------------------------------------------------------------------
  // Global middleware — runs before any event handler
  // -----------------------------------------------------------------------
  io.use(async (socket, next) => {
    const token =
      (socket.handshake.auth.token as string | undefined) ??
      tokenFromCookieHeader(socket.handshake.headers.cookie ?? null) ??
      undefined;

    if (token) {
      const user = await verifyJWT(token);
      if (!user) return next(new Error("Unauthorized"));
      socket.data.user = user;
      socket.data.token = token;
    } else {
      return next(new Error("Unauthorized"));
    }

    next();
  });

  // -----------------------------------------------------------------------
  // Connection handler
  // -----------------------------------------------------------------------
  const finishCall = async (conversationId: string, reason?: "declined" | "no-answer") => {
    const call = calls.get(conversationId);
    if (!call) return;
    calls.delete(conversationId);
    clearTimeout(call.timer);
    io.to(call.callerSocket).to(`user:${call.calleeId}`).emit("call:ended", { conversationId, callId: call.id, ...(reason ? { reason } : {}) });
    const content = call.connectedAt ? `Voice call by ${call.callerName}, ${clock(Math.floor((Date.now() - call.connectedAt) / 1000))}`
      : call.startedAt ? `Voice call from ${call.callerName} could not connect` : `Missed voice call from ${call.callerName}`;
    const message = await prisma.$transaction(async (tx) => {
      const { issueId } = await tx.conversation.findUniqueOrThrow({ where: { id: conversationId }, select: { issueId: true } });
      await tx.$queryRaw`SELECT id FROM issues WHERE id = ${issueId} FOR UPDATE`;
      const room = await tx.conversation.findUniqueOrThrow({ where: { id: conversationId }, include: { issue: true, participants: true } });
      const developerId = room.issue.developerId ?? room.participants.find((p) => p.role === "DEVELOPER")?.userId;
      return developerId ? postSystemMessage(tx, { id: issueId, clientId: room.issue.clientId, developerId }, call.callerId, content, `call:${call.id}:sys`, conversationId) : null;
    });
    if (!message) return;
    io.to(`conv:${conversationId}`).emit("message:new", toMessagePayload(message, message.sender));
    io.to(`user:${call.calleeId}`).emit("inbox:update", { conversationId, lastMessageAt: message.createdAt.toISOString(), unreadDelta: 1 });
  };
  const endCall = (conversationId: string, reason?: "declined" | "no-answer") => void finishCall(conversationId, reason).catch((error) => log.error({ error, conversationId }, "Failed to log call"));

  io.on("connection", (socket) => {
    log.info({ socketId: socket.id }, "Client connected");
    const connectedUser = socket.data.user;
    if (connectedUser?.id) void socket.join(`user:${connectedUser.id}`);
    for (const [conversationId, call] of calls) if (!call.startedAt && call.calleeId === connectedUser?.id) socket.emit("call:incoming", { conversationId, callerName: call.callerName, callId: call.id });

    // -------------------------------------------------------------------
    // Room Management — join/leave task chat rooms
    // -------------------------------------------------------------------
    socket.on("conversation:join", async (conversationId, callback) => {
      try {
        const user = await verifyJWT(socket.data.token);
        if (!user) return callback?.("Unauthorized");
        await accessibleConversation(prisma, conversationId, user);
        await socket.join(`conv:${conversationId}`); callback?.();
      } catch { callback?.("You cannot access this conversation"); }
    });
    socket.on("conversation:leave", async (conversationId, callback) => { await socket.leave(`conv:${conversationId}`); callback?.(); });
    socket.on("task:join", async (issueId, callback) => {
      try {
        const user = await verifyJWT(socket.data.token);
        if (!user) return callback?.("Unauthorized");
        const room = await prisma.$transaction((tx) => workConversation(tx, issueId, user));
        await socket.join(`conv:${room.id}`); await socket.join(`task:${issueId}`); callback?.();
      } catch { callback?.("You cannot access this task room"); }
    });
    socket.on("task:leave", async (issueId, callback) => {
      for (const room of await prisma.conversation.findMany({ where: { issueId, kind: "ISSUE_WORK" }, select: { id: true } })) await socket.leave(`conv:${room.id}`);
      await socket.leave(`task:${issueId}`); callback?.();
    });

    // -------------------------------------------------------------------
    // Message handler
    // Sprint 2: Add AI Guard scanning before broadcast
    // -------------------------------------------------------------------
    socket.on("message:send", async (data, callback) => {
      try {
        const user = await verifyJWT(socket.data.token);
        if (!user) { socket.disconnect(true); return callback?.("Unauthorized"); }
        enforceMessageRate(user.id);
        if (user.role === "ADMIN") return callback?.("Administrators have read-only access to task evidence");
        const room = data.conversationId ? await accessibleConversation(prisma, data.conversationId, user, true) : await prisma.$transaction((tx) => workConversation(tx, data.issueId, user));
        if (!socket.rooms.has(`conv:${room.id}`) && !(room.kind === "ISSUE_WORK" && socket.rooms.has(`task:${room.issueId}`))) return callback?.("Join this task room before sending a message");
        const result = await saveConversationMessage(prisma, user, { ...data, conversationId: room.id });
        callback?.();
        void broadcastConversationMessage(io, result).catch((error) => log.error({ error, conversationId: room.id }, "Failed to broadcast message"));
      } catch (error) {
        log.error({ error }, "Failed to process message");
        const code = error && typeof error === "object" && "extensions" in error ? (error.extensions as { code?: string }).code : null;
        if (code === "FORBIDDEN") return callback?.(data.conversationId ? "You cannot send messages in this conversation" : "You cannot send messages in this task");
        callback?.(error instanceof Error && ["RATE_LIMITED", "NOT_FOUND", "SECRET_UNAVAILABLE"].includes(code ?? "") ? error.message : "Failed to send message");
      }
    });

    const callRoom = async (conversationId: string) => {
      const user = await verifyJWT(socket.data.token);
      if (!user) throw new Error("Unauthorized");
      const room = await accessibleConversation(prisma, conversationId, user, true);
      const developerId = room.issue.developerId ?? room.participants.find((p) => p.role === "DEVELOPER")?.userId;
      if (room.kind !== "ISSUE_WORK" || !developerId || !socket.rooms.has(`conv:${room.id}`)) throw new Error("Calls are only available in a joined work room");
      return { user, room, peerId: user.id === room.issue.clientId ? developerId : room.issue.clientId };
    };
    socket.on("call:invite", async (conversationId, callback) => {
      try {
        const { user, room, peerId } = await callRoom(conversationId);
        if (calls.has(room.id) || onCall(user.id)) return callback?.("You are already in a call");
        if (onCall(peerId)) return callback?.("The other party is already in a call");
        if (!rateLimit(`call:${user.id}`, { limit: 5, windowMs: 60_000 }).ok) return callback?.("Too many calls, try again in a minute");
        const callerName = user.name || "Anonymous";
        const callId = randomUUID();
        calls.set(room.id, { id: callId, callerId: user.id, callerName, calleeId: peerId, callerSocket: socket.id, calleeSocket: null, startedAt: null, connectedAt: null, timer: setTimeout(() => endCall(room.id, "no-answer"), RING_MS), relay: Promise.resolve(), end: () => endCall(room.id) });
        io.to(`user:${peerId}`).emit("call:incoming", { conversationId: room.id, callerName, callId });
        callback?.();
      } catch { callback?.("You cannot start a call in this conversation"); }
    });
    socket.on("call:accept", async (conversationId, callId, callback) => {
      try {
        const { user, room } = await callRoom(conversationId);
        const call = calls.get(room.id);
        if (!call || call.id !== callId || call.calleeId !== user.id || call.startedAt) return callback?.("This call is no longer ringing");
        clearTimeout(call.timer);
        Object.assign(call, { calleeSocket: socket.id, startedAt: Date.now() });
        socket.to(`user:${user.id}`).emit("call:ended", { conversationId: room.id, callId: call.id });
        io.to(call.callerSocket).emit("call:accepted", { conversationId: room.id });
        callback?.();
      } catch { callback?.("You cannot join this call"); }
    });
    for (const event of ["call:end", "call:decline"] as const) socket.on(event, (conversationId, callback) => {
      const call = calls.get(conversationId);
      if (!call || !(socket.id === call.callerSocket || socket.id === call.calleeSocket || (!call.startedAt && socket.data.user?.id === call.calleeId))) return callback?.("There is no call to end");
      endCall(conversationId, event === "call:decline" && !call.startedAt ? "declined" : undefined);
      callback?.();
    });
    socket.on("call:connected", (conversationId, callback) => {
      const call = calls.get(conversationId);
      if (!call?.startedAt || !(socket.id === call.callerSocket || socket.id === call.calleeSocket)) return callback?.("There is no call to connect");
      call.connectedAt ??= Date.now();
      callback?.();
    });
    socket.on("call:signal", (conversationId, signal, callback) => {
      const call = calls.get(conversationId);
      const peer = call?.startedAt ? (socket.id === call.callerSocket ? call.calleeSocket : socket.id === call.calleeSocket ? call.callerSocket : null) : null;
      if (!call || !peer || !CallSignalSchema.safeParse(signal).success) return callback?.("There is no call to signal");
      call.relay = call.relay.then(async () => {
        const peerUser = socket.id === call.callerSocket ? call.calleeId : call.callerId;
        const allowed = await callRoom(conversationId).then(({ peerId }) => peerId === peerUser, () => false);
        if (calls.get(conversationId) !== call) return callback?.("There is no call to signal");
        if (!allowed) { endCall(conversationId); return callback?.("This call is no longer allowed"); }
        io.to(peer).emit("call:signal", { conversationId, signal });
        callback?.();
      }).catch((error) => log.error({ error, conversationId }, "Failed to relay call signal"));
    });

    // -------------------------------------------------------------------
    // Disconnect
    // -------------------------------------------------------------------
    socket.on("disconnect", (reason) => {
      log.info({ socketId: socket.id, reason }, "Client disconnected");
      for (const [id, call] of calls) if (socket.id === call.callerSocket || socket.id === call.calleeSocket) endCall(id);
    });

    socket.on("error", (error) => {
      log.error({ socketId: socket.id, error }, "Socket error");
    });
  });
}

/**
 * Get the global Socket.io instance
 * Use in GraphQL mutations to broadcast events
 */
export function getSocketIO(): Server<ClientToServerEvents, ServerToClientEvents> {
  const io = getSocketIOOrNull();
  if (!io) throw new Error("Socket.io not initialized");
  return io;
}

export function getSocketIOOrNull(): Server<ClientToServerEvents, ServerToClientEvents> | null {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (global as any).__socketIO ?? null;
}

/** Close every active connection after a user's session is revoked or banned. */
export function disconnectUserSockets(userId: string): void {
  getSocketIO().in(`user:${userId}`).disconnectSockets(true);
}

export async function broadcastConversationMessage(io: Server<ClientToServerEvents, ServerToClientEvents>, result: Awaited<ReturnType<typeof saveConversationMessage>>) {
  const { room } = result;
  await evictUnauthorized(io, room, roomNames(room));
  const payload = toMessagePayload(result.message, result.message.sender);
  const clearedBefore = (at: Date) => new Set(room.participants.filter((p) => p.clearedAt && at <= p.clearedAt).map((p) => p.userId));
  const hidden = clearedBefore(result.message.createdAt);
  const parent = result.message.replyToId ? await prisma.message.findFirst({ where: { id: result.message.replyToId, conversationId: room.id }, include: { sender: true } }) : null;
  if (!parent) io.to(`conv:${room.id}`).except([...hidden].map((id) => `user:${id}`)).emit("message:new", payload);
  else {
    const replyQuote = { senderId: parent.senderId, senderName: parent.sender.name, content: parent.isDeleted ? "" : visibleContent(parent), type: parent.type, isDeleted: parent.isDeleted };
    const cleared = clearedBefore(parent.createdAt);
    for (const socket of await io.in(`conv:${room.id}`).fetchSockets()) {
      if (!hidden.has(socket.data.user?.id)) socket.emit("message:new", cleared.has(socket.data.user?.id) ? payload : { ...payload, replyQuote });
    }
  }
  if (!result.duplicate) for (const member of result.room.participants.filter((p) => p.userId !== result.message.senderId)) {
    io.to(`user:${member.userId}`).emit("inbox:update", { conversationId: result.room.id, lastMessageAt: result.message.createdAt.toISOString(), unreadDelta: 1 });
  }
}

export async function broadcastMessageModified(io: Server<ClientToServerEvents, ServerToClientEvents>, message: BroadcastMessage): Promise<void> {
  if (!message.conversationId) return;
  const room = await prisma.conversation.findUnique({
    where: { id: message.conversationId },
    include: { issue: true, application: true, participants: true },
  });
  if (!room) return;
  await evictUnauthorized(io, room, roomNames(room));
  const cleared = room.participants.filter((p) => p.clearedAt && message.createdAt <= p.clearedAt).map((p) => `user:${p.userId}`);
  io.to(`conv:${room.id}`).except(cleared).emit("message:modified", toMessagePayload(message, message.sender));
  if (!message.isDeleted) {
    const latest = await prisma.message.findFirst({ where: { conversationId: room.id, isDeleted: false }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true } });
    if (latest && latest.id !== message.id) return;
  }
  const inbox = room.participants.map((p) => `user:${p.userId}`).filter((name) => !cleared.includes(name));
  if (inbox.length) io.to(inbox).emit("inbox:update", { conversationId: room.id, lastMessageAt: (room.lastMessageAt ?? message.createdAt).toISOString(), unreadDelta: 0 });
}
