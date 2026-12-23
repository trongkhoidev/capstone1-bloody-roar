import { ApplicationStatus, IssueStatus, type Prisma } from "@bloody-roar/database";
import { z } from "zod";
import { builder } from "../../builder";
import { parseOrThrow } from "../../errors";
import { canReadConversation } from "../../../lib/chat-access";
import { UserRef } from "./user.module";
import { ISSUE_INCLUDE, IssueRef, decodeCursor, encodeCursor } from "../issue/issue.module";

const TABS = ["POSTED", "DELIVERED", "APPLIED"] as const;
const ProfileHistoryTab = builder.enumType("ProfileHistoryTab", { values: TABS });

const publicIssue = { isDraft: false, hiddenAt: null } satisfies Prisma.IssueWhereInput;
const postedWhere = (userId: string): Prisma.IssueWhereInput => ({ ...publicIssue, clientId: userId, status: { not: IssueStatus.CANCELLED } });
const delivered = { status: IssueStatus.COMPLETED, OR: [{ outcome: null }, { outcome: { not: "MISSED_DELIVERY_REFUND" } }] } satisfies Prisma.IssueWhereInput;
const deliveredWhere = (userId: string): Prisma.IssueWhereInput => ({ ...publicIssue, ...delivered, developerId: userId });
const appliedWhere = (userId: string): Prisma.ApplicationWhereInput => ({ developerId: userId, status: { not: ApplicationStatus.WITHDRAWN }, issue: publicIssue });

type Row = { id: string; date: Date | null; applicationStatus: ApplicationStatus | null; issue: Prisma.IssueGetPayload<{ include: typeof ISSUE_INCLUDE }> };

const ProfileHistoryRowRef = builder.objectRef<Row>("ProfileHistoryRow").implement({
  fields: (t) => ({
    id: t.exposeID("id"),
    date: t.string({ nullable: true, description: "ISO 8601: posted, completed or applied", resolve: (row) => row.date?.toISOString() ?? null }),
    applicationStatus: t.string({ nullable: true, resolve: (row) => row.applicationStatus }),
    issue: t.field({ type: IssueRef, resolve: (row) => row.issue }),
  }),
});

const ProfileHistoryPageRef = builder.objectRef<{ rows: Row[]; nextCursor: string | null }>("ProfileHistoryPage").implement({
  fields: (t) => ({
    rows: t.field({ type: [ProfileHistoryRowRef], resolve: (page) => page.rows }),
    nextCursor: t.exposeString("nextCursor", { nullable: true }),
  }),
});

const ProfileBountyCountsRef = builder.objectRef<{ posted: number; delivered: number; applied: number; completedAsClient: number }>("ProfileBountyCounts").implement({
  fields: (t) => ({ posted: t.exposeInt("posted"), delivered: t.exposeInt("delivered"), applied: t.exposeInt("applied"), completedAsClient: t.exposeInt("completedAsClient") }),
});

builder.prismaObjectFields(UserRef, (t) => ({
  createdAt: t.string({ resolve: (user) => user.createdAt.toISOString() }),
  reviewCount: t.int({ resolve: (user, _args, ctx) => ctx.db.review.count({ where: { developerId: user.id } }) }),
  attestationCount: t.int({ resolve: (user, _args, ctx) => ctx.db.attestation.count({ where: { developerId: user.id, revokedAt: null } }) }),
  bountyCounts: t.field({
    type: ProfileBountyCountsRef,
    resolve: async (user, _args, ctx) => {
      const [posted, deliveredCount, applied, completedAsClient] = await Promise.all([
        ctx.db.issue.count({ where: postedWhere(user.id) }),
        ctx.db.issue.count({ where: deliveredWhere(user.id) }),
        ctx.db.application.count({ where: appliedWhere(user.id) }),
        ctx.db.issue.count({ where: { ...publicIssue, ...delivered, clientId: user.id } }),
      ]);
      return { posted, delivered: deliveredCount, applied, completedAsClient };
    },
  }),
  viewerConversationId: t.string({
    nullable: true,
    description: "Newest conversation the viewer shares with this user and can read",
    resolve: async (user, _args, ctx) => {
      const viewer = ctx.user;
      if (!viewer || viewer.id === user.id) return null;
      const rooms = await ctx.db.conversation.findMany({
        where: { AND: [{ participants: { some: { userId: viewer.id } } }, { participants: { some: { userId: user.id } } }] },
        include: { issue: true, application: true, participants: true },
        orderBy: [{ lastMessageAt: { sort: "desc", nulls: "last" } }, { id: "desc" }],
        take: 20,
      });
      return rooms.find((room) => canReadConversation(room, room.issue, room.application, viewer, true))?.id ?? null;
    },
  }),
}));

builder.queryField("profileHistory", (t) =>
  t.field({
    type: ProfileHistoryPageRef,
    description: "Public bounty history of a user: posted, delivered or applied to",
    args: { userId: t.arg.id({ required: true }), tab: t.arg({ type: ProfileHistoryTab, required: true }), first: t.arg.int(), after: t.arg.string() },
    resolve: async (_root, args, ctx) => {
      const page = parseOrThrow(z.object({ first: z.number().int().min(1).max(20).nullish(), after: z.string().max(256).nullish() }), args);
      const userId = String(args.userId), take = (page.first ?? 10) + 1;
      if (!await ctx.db.user.findFirst({ where: { id: userId, isBanned: false }, select: { id: true } })) return { rows: [], nextCursor: null };
      const after = page.after ? decodeCursor(page.after) : null;
      const rows: Row[] = args.tab === "APPLIED"
        ? (await ctx.db.application.findMany({ where: appliedWhere(userId), orderBy: [{ createdAt: "desc" }, { id: "desc" }], take, ...(after ? { cursor: { id: after }, skip: 1 } : {}), include: { issue: { include: ISSUE_INCLUDE } } }))
          .map((application) => ({ id: application.id, date: application.createdAt, applicationStatus: application.status, issue: application.issue }))
        : args.tab === "DELIVERED"
          ? (await ctx.db.issue.findMany({ where: deliveredWhere(userId), orderBy: [{ completedAt: { sort: "desc", nulls: "last" } }, { id: "desc" }], take, ...(after ? { cursor: { id: after }, skip: 1 } : {}), include: ISSUE_INCLUDE }))
            .map((issue) => ({ id: issue.id, date: issue.completedAt, applicationStatus: null, issue }))
          : (await ctx.db.issue.findMany({ where: postedWhere(userId), orderBy: [{ createdAt: "desc" }, { id: "desc" }], take, ...(after ? { cursor: { id: after }, skip: 1 } : {}), include: ISSUE_INCLUDE }))
            .map((issue) => ({ id: issue.id, date: issue.publishedAt ?? issue.createdAt, applicationStatus: null, issue }));
      const shown = rows.slice(0, take - 1);
      return { rows: shown, nextCursor: rows.length === take ? encodeCursor(shown.at(-1)!.id) : null };
    },
  }),
);
