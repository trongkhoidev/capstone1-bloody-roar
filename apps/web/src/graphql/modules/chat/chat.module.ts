import { builder } from "../../builder";
import { GraphQLError } from "graphql";
import { auditHash } from "../../../ai/hash";
import { accessibleConversation, workConversation } from "../../../lib/conversations";
import { canWriteConversation, type ChatActor } from "../../../lib/chat-access";
import { gqlError, parseOrThrow } from "../../errors";
import { rateLimit } from "../../../lib/rate-limit";
import { z } from "zod";
import { Prisma, ReportReason, ReportStatus } from "@bloody-roar/database";
import { UserRef } from "../user/user.module";
import { requireAuth, type GraphQLContext } from "../../context";
import { guardMessage } from "../../../ai/guard/service";
import { openSecret, visibleContent } from "../../../lib/chat-secret";
import { getSocketIO, broadcastMessageModified } from "../../../socket/handlers";
import { createLogger } from "../../../lib/logger";

const log = createLogger("chat");

// D-4 GraphQL Setup

export const MessageTypeEnum = builder.enumType("MessageTypeEnum", {
  values: ["TEXT", "FILE", "SYSTEM", "SECRET"] as const,
});

export const ReportReasonEnum = builder.enumType(ReportReason, { name: "ReportReason" });
export const ReportStatusEnum = builder.enumType(ReportStatus, { name: "ReportStatus" });

export const AttachmentRef = builder.prismaObject("Attachment", {
  fields: (t) => ({
    id: t.exposeID("id"),
    fileName: t.exposeString("fileName"),
    fileUrl: t.exposeString("fileUrl"),
    fileSize: t.exposeInt("fileSize"),
    fileMime: t.exposeString("fileMime"),
    createdAt: t.string({
      resolve: (attachment) => attachment.createdAt.toISOString(),
    }),
  }),
});

const MESSAGE_INCLUDE = {
  sender: true,
  attachments: true,
} satisfies Prisma.MessageInclude;

type MessageNode = Prisma.MessageGetPayload<{ include: typeof MESSAGE_INCLUDE }>;
type Quote = Prisma.MessageGetPayload<{ include: { sender: true } }>;

const quotes = new WeakMap<MessageNode, Quote | null>();
async function withQuotes(db: Prisma.TransactionClient, conversationId: string, clearedAt: Date | null | undefined, rows: MessageNode[]) {
  const ids = [...new Set(rows.flatMap((msg) => msg.replyToId ? [msg.replyToId] : []))];
  if (!ids.length) return rows;
  const parents = new Map((await db.message.findMany({ where: { id: { in: ids }, conversationId, ...(clearedAt ? { createdAt: { gt: clearedAt } } : {}) }, include: { sender: true } })).map((parent) => [parent.id, parent]));
  for (const msg of rows) if (msg.replyToId) quotes.set(msg, parents.get(msg.replyToId) ?? null);
  return rows;
}

const MessageQuoteRef = builder.objectRef<Quote>("MessageQuote").implement({ fields: (t) => ({
  senderId: t.exposeString("senderId"),
  senderName: t.string({ nullable: true, resolve: (msg) => msg.sender.name }),
  content: t.string({ resolve: visibleContent }),
  type: t.expose("type", { type: MessageTypeEnum }),
  isDeleted: t.exposeBoolean("isDeleted"),
}) });

export const MessageRef = builder.prismaObject("Message", {
  include: MESSAGE_INCLUDE,
  fields: (t) => ({
    id: t.exposeID("id"),
    content: t.string({ resolve: visibleContent }),
    recalledContent: t.string({ nullable: true, resolve: (msg, _args, ctx) => msg.isDeleted && msg.type !== "SECRET" && ctx.user?.role === "ADMIN" ? msg.content : null }),
    type: t.expose("type", { type: MessageTypeEnum }),
    wasModified: t.exposeBoolean("wasModified"),
    issueId: t.exposeString("issueId"),
    conversationId: t.exposeString("conversationId"),
    senderId: t.exposeString("senderId"),
    clientMessageId: t.exposeString("clientMessageId", { nullable: true }),
    replyToId: t.exposeString("replyToId", { nullable: true }),
    replyTo: t.field({
      type: MessageQuoteRef,
      nullable: true,
      resolve: async (msg, _args, ctx) => {
        if (!msg.replyToId || !msg.conversationId) return null;
        if (quotes.has(msg)) return quotes.get(msg);
        const parent = await ctx.db.message.findFirst({ where: { id: msg.replyToId, conversationId: msg.conversationId }, include: { sender: true } });
        if (!parent || !ctx.user) return null;
        const member = await ctx.db.conversationParticipant.findUnique({ where: { conversationId_userId: { conversationId: msg.conversationId, userId: ctx.user.id } }, select: { clearedAt: true } });
        return member?.clearedAt && parent.createdAt <= member.clearedAt ? null : parent;
      },
    }),
    editedAt: t.string({
      nullable: true,
      resolve: (msg) => msg.editedAt?.toISOString() ?? null,
    }),
    isDeleted: t.exposeBoolean("isDeleted"),
    pinnedById: t.exposeString("pinnedById", { nullable: true }),
    pinnedAt: t.string({ nullable: true, resolve: (msg) => msg.pinnedAt?.toISOString() ?? null }),
    createdAt: t.string({
      resolve: (msg) => msg.createdAt.toISOString(),
    }),

    sender: t.field({
      type: UserRef,
      resolve: (msg) => msg.sender,
    }),
    attachments: t.field({
      type: [AttachmentRef],
      resolve: (msg, _args, ctx) => msg.isDeleted && ctx.user?.role !== "ADMIN" ? [] : msg.attachments,
    }),
  }),
});

// Cursor helpers
function encodeCursor(id: string): string {
  return Buffer.from(id, "utf8").toString("base64");
}

function decodeCursor(cursor: string): string {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cursor)) {
    throw new GraphQLError("Invalid cursor", { extensions: { code: "INVALID_CURSOR" } });
  }
  const id = Buffer.from(cursor, "base64").toString("utf8");
  if (
    !id ||
    Buffer.from(id, "utf8").toString("base64").replace(/=+$/, "") !== cursor.replace(/=+$/, "")
  ) {
    throw new GraphQLError("Invalid cursor", { extensions: { code: "INVALID_CURSOR" } });
  }
  return id;
}

type MessageEdgeShape = { node: MessageNode; cursor: string };
type PageInfoShape = {
  hasNextPage: boolean;
  hasPreviousPage: boolean;
  startCursor: string | null;
  endCursor: string | null;
};
type MessageConnectionShape = {
  edges: MessageEdgeShape[];
  pageInfo: PageInfoShape;
};

const MessageEdgeRef = builder.objectRef<MessageEdgeShape>("MessageEdge").implement({
  fields: (t) => ({
    node: t.field({ type: MessageRef, resolve: (edge) => edge.node }),
    cursor: t.exposeString("cursor"),
  }),
});

const PageInfoRef = builder.objectRef<PageInfoShape>("MessagePageInfo").implement({
  fields: (t) => ({
    hasNextPage: t.exposeBoolean("hasNextPage"),
    hasPreviousPage: t.exposeBoolean("hasPreviousPage"),
    startCursor: t.exposeString("startCursor", { nullable: true }),
    endCursor: t.exposeString("endCursor", { nullable: true }),
  }),
});

const MessageConnectionRef = builder
  .objectRef<MessageConnectionShape>("MessageConnection")
  .implement({
    fields: (t) => ({
      edges: t.field({
        type: [MessageEdgeRef],
        resolve: (conn) => conn.edges,
      }),
      pageInfo: t.field({ type: PageInfoRef, resolve: (conn) => conn.pageInfo }),
    }),
  });

const MessagesQuerySchema = z.object({
  first: z.number().int().min(1).max(100).nullish(),
  after: z.string().max(256).nullish(),
});

builder.queryFields((t) => ({
  messages: t.field({
    type: MessageConnectionRef,
    args: {
      issueId: t.arg.string(),
      conversationId: t.arg.id(),
      first: t.arg.int({ required: false }),
      after: t.arg.string({ required: false }),
    },
    resolve: async (_root, args, ctx) => {
      if (!ctx.user) {
        throw new GraphQLError("Unauthorized", { extensions: { code: "UNAUTHORIZED" } });
      }

      const conversation = args.conversationId
        ? await accessibleConversation(ctx.db, String(args.conversationId), ctx.user)
        : args.issueId ? await ctx.db.$transaction((tx) => workConversation(tx, args.issueId!, ctx.user!)) : null;
      if (!conversation) throw gqlError("conversationId is required", "BAD_USER_INPUT");
      const conversationId = conversation.id;
      const clearedAt = conversation.participants.find((p) => p.userId === ctx.user!.id)?.clearedAt;
      const visible = { conversationId, ...(clearedAt ? { createdAt: { gt: clearedAt } } : {}) };

      const q = parseOrThrow(MessagesQuerySchema, { first: args.first, after: args.after });
      const take = q.first ?? 50;
      const cursorId = q.after ? decodeCursor(q.after) : null;
      if (cursorId) {
        const cursorMessage = await ctx.db.message.findFirst({
          where: { id: cursorId, ...visible },
          select: { id: true },
        });
        if (!cursorMessage)
          throw new GraphQLError("Cursor does not belong to this task room", {
            extensions: { code: "INVALID_CURSOR" },
          });
      }

      const rows = await ctx.db.message.findMany({
        where: visible,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: take + 1,
        ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
        include: MESSAGE_INCLUDE,
      });

      const hasNextPage = rows.length > take;
      const messages = await withQuotes(ctx.db, conversationId, clearedAt, (hasNextPage ? rows.slice(0, take) : rows).reverse());

      const firstItem = messages[0];
      const lastItem = messages[messages.length - 1];

      return {
        edges: messages.map((msg) => ({
          node: msg,
          cursor: encodeCursor(msg.id),
        })),
        pageInfo: {
          hasNextPage,
          hasPreviousPage: Boolean(q.after),
          startCursor: firstItem ? encodeCursor(firstItem.id) : null,
          endCursor: lastItem ? encodeCursor(lastItem.id) : null,
        },
      };
    },
  }),
  pinnedMessages: t.field({
    type: [MessageRef],
    args: { conversationId: t.arg.id({ required: true }) },
    resolve: async (_root, args, ctx) => {
      const user = requireAuth(ctx);
      const conversation = await accessibleConversation(ctx.db, String(args.conversationId), user);
      const clearedAt = conversation.participants.find((p) => p.userId === user.id)?.clearedAt;
      return withQuotes(ctx.db, conversation.id, clearedAt, await ctx.db.message.findMany({ where: { conversationId: conversation.id, isDeleted: false, pinnedById: { not: null }, ...(clearedAt ? { createdAt: { gt: clearedAt } } : {}) }, orderBy: { pinnedAt: "desc" }, take: 100, include: MESSAGE_INCLUDE }));
    },
  }),
  canPinMessages: t.boolean({
    args: { conversationId: t.arg.id({ required: true }) },
    resolve: async (_root, args, ctx) => {
      const user = requireAuth(ctx);
      return canPinIn(await accessibleConversation(ctx.db, String(args.conversationId), user), user);
    },
  }),
}));

const EditMessageSchema = z.object({ content: z.string().trim().min(1).max(4000) });
const ReportAttachmentSchema = z.object({ attachmentId: z.string().trim().min(1).max(64), reason: z.nativeEnum(ReportReason) });

// Edits and deletes belong to the sender while the task is open. Once a dispute opens, messages are evidence and stay fixed.
async function findOwnWritableMessage(ctx: GraphQLContext, id: string, db: Prisma.TransactionClient = ctx.db) {
  const user = ctx.user;
  if (!user) throw new GraphQLError("Unauthorized", { extensions: { code: "UNAUTHORIZED" } });
  const message = await db.message.findUnique({
    where: { id },
    include: { ...MESSAGE_INCLUDE, issue: { select: { clientId: true, developerId: true, status: true } } },
  });
  if (!message || message.isDeleted) throw new GraphQLError("Message not found", { extensions: { code: "NOT_FOUND" } });
  if (message.senderId !== user.id || message.type === "SYSTEM") throw new GraphQLError("Only the sender can change this message", { extensions: { code: "FORBIDDEN" } });
  if (!message.conversationId) throw gqlError("Message has not been migrated", "NOT_FOUND");
  if (clearedBy(await accessibleConversation(db, message.conversationId, user, true), user.id, message.createdAt)) throw gqlError("Message not found", "NOT_FOUND");
  if (!message.issue) throw new GraphQLError("Chat is closed for this task", { extensions: { code: "FORBIDDEN" } });
  if (message.issue.status === "DISPUTED") throw new GraphQLError("Messages are locked during a dispute", { extensions: { code: "CHAT_LOCKED" } });
  return message;
}

async function updateOwnWritableMessage(ctx: GraphQLContext, id: string, data: Prisma.MessageUpdateInput, alsoRun?: (tx: Prisma.TransactionClient) => Promise<unknown>) {
  return ctx.db.$transaction(async (tx) => {
    // A dispute or application closure must not overtake the AI guard's permission check.
    await tx.$queryRaw`SELECT i.id FROM issues i JOIN messages m ON m."issueId" = i.id WHERE m.id = ${id} FOR UPDATE OF i`;
    await tx.$queryRaw`SELECT a.id FROM applications a JOIN conversations c ON c."applicationId" = a.id JOIN messages m ON m."conversationId" = c.id WHERE m.id = ${id} FOR SHARE OF a`;
    await findOwnWritableMessage(ctx, id, tx);
    await alsoRun?.(tx);
    return tx.message.update({ where: { id }, data, include: MESSAGE_INCLUDE });
  });
}

const clearedBy = (room: Awaited<ReturnType<typeof accessibleConversation>>, userId: string, createdAt: Date) => {
  const clearedAt = room.participants.find((p) => p.userId === userId)?.clearedAt;
  return Boolean(clearedAt && createdAt <= clearedAt);
};

function canPinIn(room: Awaited<ReturnType<typeof accessibleConversation>>, user: ChatActor & { isBanned?: boolean }) {
  return !user.isBanned && room.issue?.status !== "DISPUTED" && canWriteConversation(room, room.issue, room.application, user, room.participants.some((p) => p.userId === user.id));
}

async function setPinned(ctx: GraphQLContext, id: string, pinned: boolean) {
  const user = requireAuth(ctx);
  const updated = await ctx.db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT i.id FROM issues i JOIN messages m ON m."issueId" = i.id WHERE m.id = ${id} FOR UPDATE OF i`;
    await tx.$queryRaw`SELECT a.id FROM applications a JOIN conversations c ON c."applicationId" = a.id JOIN messages m ON m."conversationId" = c.id WHERE m.id = ${id} FOR SHARE OF a`;
    const message = await tx.message.findUnique({ where: { id } });
    if (!message || message.isDeleted || !message.conversationId) throw gqlError("Message not found", "NOT_FOUND");
    if (message.type === "SYSTEM") throw gqlError("System messages cannot be pinned", "FORBIDDEN");
    const room = await accessibleConversation(tx, message.conversationId, user);
    if (clearedBy(room, user.id, message.createdAt)) throw gqlError("Message not found", "NOT_FOUND");
    if (!canPinIn(room, user)) throw gqlError("Pins are closed in this room", "FORBIDDEN");
    return tx.message.update({ where: { id }, data: pinned ? { pinnedById: user.id, pinnedAt: new Date() } : { pinnedById: null, pinnedAt: null }, include: MESSAGE_INCLUDE });
  });
  broadcastModified(updated);
  return updated;
}

// Live clients refresh the message; a deleted one arrives with empty content.
function broadcastModified(message: MessageNode) {
  try {
    void broadcastMessageModified(getSocketIO(), message).catch((error) => log.error({ error, messageId: message.id }, "Failed to broadcast message edit"));
  } catch {
    /* Socket server may not be available in isolated tests. */
  }
}

builder.mutationFields((t) => ({
  revealSecretMessage: t.string({
    args: { id: t.arg.id({ required: true }) },
    resolve: async (_root, args, ctx) => {
      const user = requireAuth(ctx);
      const message = await ctx.db.message.findFirst({ where: { id: String(args.id), isDeleted: false, type: "SECRET", conversation: { participants: { some: { userId: user.id, role: { not: "ADMIN" } } } } } });
      if (!message || user.role === "ADMIN") throw gqlError("Message not found", "NOT_FOUND");
      if (clearedBy(await accessibleConversation(ctx.db, message.conversationId, user), user.id, message.createdAt)) throw gqlError("Message not found", "NOT_FOUND");
      return openSecret(message.content);
    },
  }),
  pinMessage: t.field({
    type: MessageRef,
    args: { messageId: t.arg.id({ required: true }) },
    resolve: (_root, args, ctx) => setPinned(ctx, String(args.messageId), true),
  }),
  unpinMessage: t.field({
    type: MessageRef,
    args: { messageId: t.arg.id({ required: true }) },
    resolve: (_root, args, ctx) => setPinned(ctx, String(args.messageId), false),
  }),
  editMessage: t.field({
    type: MessageRef,
    args: {
      id: t.arg.id({ required: true }),
      content: t.arg.string({ required: true }),
    },
    resolve: async (_root, args, ctx) => {
      const message = await findOwnWritableMessage(ctx, String(args.id));
      if (message.type === "SECRET") throw gqlError("Secret messages cannot be edited", "FORBIDDEN");
      const limit = rateLimit(`chat:${message.senderId}`, { limit: 10, windowMs: 10_000 });
      if (!limit.ok) throw gqlError("Sending too fast, try again later", "RATE_LIMITED");
      const { content } = parseOrThrow(EditMessageSchema, { content: args.content });
      const guard = await guardMessage(content, { issueId: message.issueId });
      const updated = await updateOwnWritableMessage(ctx, message.id, {
          content: guard.content,
          wasModified: guard.wasModified,
          originalHash: guard.wasModified ? auditHash(content) : null,
          editedAt: new Date(),
      });
      broadcastModified(updated);
      return updated;
    },
  }),
  reportAttachment: t.boolean({
    args: {
      attachmentId: t.arg.id({ required: true }),
      reason: t.arg({ type: ReportReasonEnum, required: true }),
    },
    resolve: async (_root, args, ctx) => {
      const user = requireAuth(ctx);
      const input = parseOrThrow(ReportAttachmentSchema, { attachmentId: args.attachmentId, reason: args.reason });
      if (!rateLimit(`report:${user.id}`, { limit: 10, windowMs: 60_000 }).ok) throw gqlError("Reporting too fast, try again later", "RATE_LIMITED");
      const attachment = await ctx.db.attachment.findFirst({
        where: { id: input.attachmentId, purpose: "CHAT", status: "ATTACHED", message: { isDeleted: false } },
      });
      if (!attachment?.conversationId) throw gqlError("File not found", "NOT_FOUND");
      await accessibleConversation(ctx.db, attachment.conversationId, user);
      if (attachment.uploaderId === user.id) throw gqlError("You cannot report your own file", "INVALID_STATE");
      try {
        await ctx.db.report.create({ data: { reporterId: user.id, attachmentId: attachment.id, messageId: attachment.messageId, reason: input.reason } });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")
          throw gqlError("You already reported this file", "CONFLICT");
        throw error;
      }
      return true;
    },
  }),
  deleteMessage: t.boolean({
    args: { id: t.arg.id({ required: true }) },
    resolve: async (_root, args, ctx) => {
      const message = await findOwnWritableMessage(ctx, String(args.id));
      const updated = await updateOwnWritableMessage(ctx, message.id, { isDeleted: true, deletedAt: new Date(), pinnedBy: { disconnect: true }, pinnedAt: null },
        (tx) => tx.notification.updateMany({ where: { type: "MESSAGE_RECEIVED", data: { path: ["messageId"], equals: message.id } }, data: { body: "A message was recalled." } }));
      broadcastModified(updated);
      return true;
    },
  }),
}));

builder.queryField("unreadMessageCount", (t) =>
  t.int({
    args: { issueId: t.arg.string({ required: true }) },
    resolve: async (_root, args, ctx) => {
      const user = ctx.user;
      if (!user) throw new GraphQLError("Unauthorized", { extensions: { code: "UNAUTHORIZED" } });
      const room = await ctx.db.$transaction((tx) => workConversation(tx, args.issueId, user));
      const member = room.participants.find((p) => p.userId === user.id);
      if (!member) return 0;
      return ctx.db.message.count({ where: { conversationId: room.id, isDeleted: false, senderId: { not: user.id }, ...(member.lastReadAt ? { createdAt: { gt: member.lastReadAt } } : {}) } });
    },
  }),
);
