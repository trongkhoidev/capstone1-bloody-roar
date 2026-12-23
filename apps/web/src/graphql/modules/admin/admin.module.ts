import {
  ApplicationStatus,
  IssueStatus,
  ReservationStatus,
  UserRole,
  type AdminLog,
  type Prisma,
  type ContractConfig,
  type Issue,
  type ProjectionCheckpoint,
  type ReconciliationFinding,
  type User,
} from "@bloody-roar/database";
import { z } from "zod";
import { builder } from "../../builder";
import { requireAdmin } from "../../context";
import { gqlError, parseOrThrow } from "../../errors";
import { escrowTarget } from "../../../lib/escrow/prepare";
import { disconnectUserSockets, notifyIssueAccessChanged } from "../../../socket/handlers";
import { TransactionIntentRef } from "../escrow/intent.module";
import { ReportReasonEnum, ReportStatusEnum } from "../chat/chat.module";

const AdminUserRef = builder.objectRef<User>("AdminUser").implement({
  fields: (t) => ({
    id: t.id({ resolve: (user) => user.id }),
    walletAddress: t.string({ resolve: (user) => user.walletAddress }),
    role: t.string({ resolve: (user) => user.role }),
    name: t.string({ nullable: true, resolve: (user) => user.name }),
    email: t.string({ nullable: true, resolve: (user) => user.email }),
    avatar: t.string({ nullable: true, resolve: (user) => user.avatar }),
    isGithubVerified: t.boolean({ resolve: (user) => user.isGithubVerified }),
    githubUsername: t.string({
      nullable: true,
      resolve: (user) => user.githubUsername,
    }),
    isBanned: t.boolean({ resolve: (user) => user.isBanned }),
    bannedReason: t.string({
      nullable: true,
      resolve: (user) => user.bannedReason,
    }),
    createdAt: t.string({ resolve: (user) => user.createdAt.toISOString() }),
  }),
});

builder.queryField("adminUsers", (t) =>
  t.field({
    type: [AdminUserRef],
    args: {
      search: t.arg.string({ required: false }),
      first: t.arg.int({ required: false }),
      after: t.arg.id({ required: false }),
    },
    resolve: (_root, args, ctx) => {
      requireAdmin(ctx);
      const term = args.search?.trim();
      return ctx.db.user.findMany({
        where: term
          ? {
              OR: [
                { walletAddress: { contains: term, mode: "insensitive" } },
                { name: { contains: term, mode: "insensitive" } },
                { githubUsername: { contains: term, mode: "insensitive" } },
              ],
            }
          : {},
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        take: Math.min(Math.max(args.first ?? 50, 1), 100),
        ...(args.after ? { cursor: { id: String(args.after) }, skip: 1 } : {}),
      });
    },
  }),
);

const AdminLogRef = builder.objectRef<AdminLog>("AdminLog").implement({
  fields: (t) => ({
    id: t.id({ resolve: (log) => log.id }),
    action: t.string({ resolve: (log) => log.action }),
    target: t.string({ resolve: (log) => log.target }),
    targetId: t.string({ resolve: (log) => log.targetId }),
    adminId: t.string({ resolve: (log) => log.adminId }),
    details: t.string({
      nullable: true,
      resolve: (log) => (log.details ? JSON.stringify(log.details) : null),
    }),
    createdAt: t.string({ resolve: (log) => log.createdAt.toISOString() }),
  }),
});

const AdminIssueRef = builder.objectRef<Issue>("AdminIssue").implement({
  fields: (t) => ({
    id: t.id({ resolve: (issue) => issue.id }),
    title: t.string({ resolve: (issue) => issue.title }),
    status: t.string({ resolve: (issue) => issue.status }),
    clientId: t.string({ resolve: (issue) => issue.clientId }),
    developerId: t.string({ nullable: true, resolve: (issue) => issue.developerId }),
    hidden: t.boolean({ resolve: (issue) => issue.hiddenAt != null }),
    createdAt: t.string({ resolve: (issue) => issue.createdAt.toISOString() }),
  }),
});

builder.queryField("adminLogs", (t) =>
  t.field({
    type: [AdminLogRef],
    args: {
      after: t.arg.id({ required: false }),
      first: t.arg.int({ required: false }),
    },
    resolve: (_root, args, ctx) => {
      requireAdmin(ctx);
      return ctx.db.adminLog.findMany({
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: Math.min(Math.max(args.first ?? 50, 1), 100),
        ...(args.after ? { cursor: { id: String(args.after) }, skip: 1 } : {}),
      });
    },
  }),
);

builder.queryField("adminIssues", (t) =>
  t.field({
    type: [AdminIssueRef],
    args: {
      status: t.arg.string({ required: false }),
      search: t.arg.string({ required: false }),
      first: t.arg.int({ required: false }),
    },
    resolve: (_root, args, ctx) => {
      requireAdmin(ctx);
      const status = args.status
        ? parseOrThrow(z.nativeEnum(IssueStatus), args.status)
        : undefined;
      const term = args.search?.trim();
      return ctx.db.issue.findMany({
        where: {
          ...(status ? { status } : {}),
          ...(term ? { title: { contains: term, mode: "insensitive" } } : {}),
        },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        take: Math.min(Math.max(args.first ?? 50, 1), 100),
      });
    },
  }),
);

const IndexerStatusRef = builder.objectRef<ProjectionCheckpoint>("IndexerStatus").implement({
  fields: (t) => ({
    chainId: t.int({ resolve: (row) => row.chainId }),
    contractAddress: t.string({ resolve: (row) => row.contractAddress }),
    lastScannedBlock: t.string({ resolve: (row) => row.lastScannedBlock.toString() }),
    lastCanonicalBlockHash: t.string({ resolve: (row) => row.lastCanonicalBlockHash }),
    updatedAt: t.string({ resolve: (row) => row.updatedAt.toISOString() }),
    lagSeconds: t.int({ resolve: (row) => Math.floor((Date.now() - row.updatedAt.getTime()) / 1000) }),
  }),
});

const ReconciliationFindingRef = builder.objectRef<ReconciliationFinding>("ReconciliationFinding").implement({
  fields: (t) => ({
    id: t.id({ resolve: (row) => row.id }),
    escrowIdHash: t.string({ nullable: true, resolve: (row) => row.escrowIdHash }),
    kind: t.string({ resolve: (row) => row.kind }),
    expected: t.string({ resolve: (row) => JSON.stringify(row.expected) }),
    actual: t.string({ resolve: (row) => JSON.stringify(row.actual) }),
    blockNumber: t.string({ resolve: (row) => row.blockNumber.toString() }),
    resolvedAt: t.string({ nullable: true, resolve: (row) => row.resolvedAt?.toISOString() ?? null }),
    createdAt: t.string({ resolve: (row) => row.createdAt.toISOString() }),
  }),
});

const ContractConfigRef = builder.objectRef<ContractConfig>("ContractConfig").implement({
  fields: (t) => ({
    chainId: t.int({ resolve: (row) => row.chainId }),
    contractAddress: t.string({ resolve: (row) => row.contractAddress }),
    paused: t.boolean({ resolve: (row) => row.paused }),
    owner: t.string({ resolve: (row) => row.owner }),
    pendingOwner: t.string({ nullable: true, resolve: (row) => row.pendingOwner }),
    arbiter: t.string({ resolve: (row) => row.arbiter }),
    pendingArbiter: t.string({ nullable: true, resolve: (row) => row.pendingArbiter }),
    feeRecipient: t.string({ resolve: (row) => row.feeRecipient }),
    pendingFeeRecipient: t.string({ nullable: true, resolve: (row) => row.pendingFeeRecipient }),
    updatedAt: t.string({ resolve: (row) => row.updatedAt.toISOString() }),
  }),
});

const REPORT_INCLUDE = {
  reporter: { select: { name: true, walletAddress: true } },
  attachment: { select: { fileName: true, fileMime: true, fileSize: true, issue: { select: { id: true, title: true } } } },
} satisfies Prisma.ReportInclude;

const AdminReportRef = builder.objectRef<Prisma.ReportGetPayload<{ include: typeof REPORT_INCLUDE }>>("AdminReport").implement({
  fields: (t) => ({
    id: t.id({ resolve: (row) => row.id }),
    reason: t.field({ type: ReportReasonEnum, resolve: (row) => row.reason }),
    status: t.field({ type: ReportStatusEnum, resolve: (row) => row.status }),
    createdAt: t.string({ resolve: (row) => row.createdAt.toISOString() }),
    reporterName: t.string({ nullable: true, resolve: (row) => row.reporter.name }),
    reporterAddress: t.string({ resolve: (row) => row.reporter.walletAddress }),
    fileName: t.string({ nullable: true, resolve: (row) => row.attachment?.fileName ?? null }),
    fileMime: t.string({ nullable: true, resolve: (row) => row.attachment?.fileMime ?? null }),
    fileSize: t.int({ nullable: true, resolve: (row) => row.attachment?.fileSize ?? null }),
    issueId: t.id({ nullable: true, resolve: (row) => row.attachment?.issue?.id ?? null }),
    issueTitle: t.string({ nullable: true, resolve: (row) => row.attachment?.issue?.title ?? null }),
  }),
});

// Ops views for the admin console: indexer lag, reconciliation findings, stuck transactions, contract config.
const STUCK_INTENT_AGE_MS = 30 * 60_000;
const pageSize = (first?: number | null) => Math.min(Math.max(first ?? 20, 1), 100);
const pageCursor = (after?: string | null): { cursor?: { id: string }; skip?: number } => (after ? { cursor: { id: String(after) }, skip: 1 } : {});

builder.queryField("adminReports", (t) =>
  t.field({
    type: [AdminReportRef],
    args: {
      first: t.arg.int({ required: false }),
      after: t.arg.id({ required: false }),
    },
    resolve: (_root, args, ctx) => {
      requireAdmin(ctx);
      return ctx.db.report.findMany({
        include: REPORT_INCLUDE,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: pageSize(args.first),
        ...pageCursor(args.after),
      });
    },
  }),
);

builder.queryField("indexerStatus", (t) =>
  t.field({
    type: [IndexerStatusRef],
    resolve: (_root, _args, ctx) => {
      requireAdmin(ctx);
      const { chainId, contractAddress } = escrowTarget();
      return ctx.db.projectionCheckpoint.findMany({ where: { chainId, contractAddress: { equals: contractAddress, mode: "insensitive" } }, orderBy: [{ chainId: "asc" }, { contractAddress: "asc" }] });
    },
  }),
);

builder.queryField("reconciliationFindings", (t) =>
  t.field({
    type: [ReconciliationFindingRef],
    args: {
      status: t.arg.string({ required: false, defaultValue: "OPEN" }),
      first: t.arg.int({ required: false, defaultValue: 20 }),
      after: t.arg.id({ required: false }),
    },
    resolve: (_root, args, ctx) => {
      requireAdmin(ctx);
      const status = args.status ?? "OPEN";
      const resolvedAt = status === "OPEN" ? null : status === "RESOLVED" ? { not: null } : undefined;
      if (resolvedAt === undefined) throw gqlError("Invalid status", "BAD_USER_INPUT");
      return ctx.db.reconciliationFinding.findMany({
        where: { resolvedAt },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: pageSize(args.first),
        ...pageCursor(args.after),
      });
    },
  }),
);

builder.queryField("stuckIntents", (t) =>
  t.field({
    type: [TransactionIntentRef],
    args: {
      first: t.arg.int({ required: false, defaultValue: 20 }),
      after: t.arg.id({ required: false }),
    },
    resolve: (_root, args, ctx) => {
      requireAdmin(ctx);
      return ctx.db.transactionIntent.findMany({
        where: {
          status: { in: ["SUBMITTED", "PENDING_SAFE_HEAD"] },
          submittedAt: { lt: new Date(Date.now() - STUCK_INTENT_AGE_MS) },
        },
        orderBy: [{ submittedAt: "asc" }, { id: "asc" }],
        take: pageSize(args.first),
        ...pageCursor(args.after),
      });
    },
  }),
);

builder.queryField("contractConfig", (t) =>
  t.field({
    type: [ContractConfigRef],
    resolve: (_root, _args, ctx) => {
      requireAdmin(ctx);
      const { chainId, contractAddress } = escrowTarget();
      return ctx.db.contractConfig.findMany({ where: { chainId, contractAddress: { equals: contractAddress, mode: "insensitive" } }, orderBy: [{ chainId: "asc" }, { contractAddress: "asc" }] });
    },
  }),
);

// Ẩn issue khỏi marketplace; không đụng escrow.
builder.mutationField("adminHideIssue", (t) =>
  t.boolean({
    args: {
      issueId: t.arg.id({ required: true }),
      reason: t.arg.string({ required: true }),
    },
    resolve: async (_root, args, ctx) => {
      const admin = requireAdmin(ctx);
      const issueId = String(args.issueId);
      const { reason } = parseOrThrow(z.object({ reason: z.string().trim().min(3).max(500) }), { reason: args.reason });
      await ctx.db.$transaction(async (tx) => {
        const issue = await tx.issue.findUnique({ where: { id: issueId }, select: { id: true } });
        if (!issue) throw gqlError("Bounty not found", "NOT_FOUND");
        await tx.issue.update({ where: { id: issueId }, data: { hiddenAt: new Date() } });
        await tx.adminLog.create({
          data: { adminId: admin.id, action: "hide_issue", target: "issue", targetId: issueId, details: { reason } },
        });
      });
      notifyIssueAccessChanged(issueId);
      return true;
    },
  }),
);

builder.mutationField("adminUnhideIssue", (t) =>
  t.boolean({
    args: { issueId: t.arg.id({ required: true }) },
    resolve: async (_root, args, ctx) => {
      const admin = requireAdmin(ctx);
      const issueId = String(args.issueId);
      await ctx.db.$transaction(async (tx) => {
        const issue = await tx.issue.findUnique({ where: { id: issueId }, select: { id: true } });
        if (!issue) throw gqlError("Bounty not found", "NOT_FOUND");
        await tx.issue.update({ where: { id: issueId }, data: { hiddenAt: null } });
        await tx.adminLog.create({
          data: { adminId: admin.id, action: "unhide_issue", target: "issue", targetId: issueId, details: {} },
        });
      });
      notifyIssueAccessChanged(issueId);
      return true;
    },
  }),
);

builder.mutationField("banUser", (t) =>
  t.fieldWithInput({
    type: AdminUserRef,
    typeOptions: { name: "BanUserInput" },
    input: {
      userId: t.input.id({ required: true }),
      reason: t.input.string({ required: true }),
    },
    resolve: async (_root, args, ctx) => {
      const admin = requireAdmin(ctx);
      const input = parseOrThrow(z.object({ reason: z.string().trim().min(5).max(500) }), {
        reason: args.input.reason,
      });
      const { user, changedIssueIds } = await ctx.db.$transaction(async (tx) => {
        const target = await tx.user.findUnique({
          where: { id: String(args.input.userId) },
        });
        if (!target) throw gqlError("User not found", "NOT_FOUND");
        if (target.id === admin.id || target.role === UserRole.ADMIN)
          throw gqlError("Admin accounts cannot be suspended", "FORBIDDEN");
        const user = await tx.user.update({
          where: { id: target.id },
          data: {
            isBanned: true,
            bannedReason: input.reason,
            bannedAt: new Date(),
          },
        });
        await tx.session.updateMany({
          where: { userId: target.id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        // Cancel the banned user's unfunded reservations and open tasks, then reject pending applications on them and the user's own.
        const pending = { status: ReservationStatus.AWAITING_FUNDING, OR: [{ clientId: target.id }, { developerId: target.id }] };
        const lockIds = [...new Set((await tx.fundingReservation.findMany({ where: pending, select: { issueId: true } })).map((reservation) => reservation.issueId))].sort();
        for (const issueId of lockIds) await tx.$queryRaw`SELECT id FROM issues WHERE id = ${issueId} FOR UPDATE`;
        const held = await tx.fundingReservation.findMany({ where: pending, select: { id: true, issueId: true, clientId: true } });
        await tx.fundingReservation.updateMany({
          where: { id: { in: held.map((reservation) => reservation.id) }, status: ReservationStatus.AWAITING_FUNDING },
          data: { status: ReservationStatus.CANCELLED },
        });
        const reopened = held.filter((reservation) => reservation.clientId !== target.id).map((reservation) => reservation.issueId);
        await tx.issue.updateMany({
          where: { id: { in: reopened }, status: IssueStatus.AWAITING_FUNDING },
          data: { status: IssueStatus.OPEN },
        });
        const openIssues = await tx.issue.findMany({
          where: { clientId: target.id, status: { in: [IssueStatus.OPEN, IssueStatus.AWAITING_FUNDING] } },
          select: { id: true },
        });
        const openIssueIds = openIssues.map((issue) => issue.id);
        const applied = await tx.application.findMany({
          where: { developerId: target.id, status: ApplicationStatus.PENDING },
          select: { issueId: true },
        });
        await tx.issue.updateMany({
          where: { id: { in: openIssueIds }, status: { in: [IssueStatus.OPEN, IssueStatus.AWAITING_FUNDING] } },
          data: { status: IssueStatus.CANCELLED },
        });
        await tx.application.updateMany({
          where: {
            status: ApplicationStatus.PENDING,
            OR: [{ developerId: target.id }, { issueId: { in: openIssueIds } }],
          },
          data: { status: ApplicationStatus.REJECTED },
        });
        await tx.adminLog.create({
          data: {
            adminId: admin.id,
            action: "ban_user",
            target: "user",
            targetId: target.id,
            details: { reason: input.reason },
          },
        });
        return { user, changedIssueIds: [...new Set([...openIssueIds, ...reopened, ...applied.map((application) => application.issueId)])] };
      });
      changedIssueIds.forEach(notifyIssueAccessChanged);
      try {
        disconnectUserSockets(user.id);
      } catch {
        /* Socket server may not be available in isolated tests. */
      }
      return user;
    },
  }),
);

builder.mutationField("unbanUser", (t) =>
  t.field({
    type: AdminUserRef,
    args: { userId: t.arg.id({ required: true }) },
    resolve: async (_root, args, ctx) => {
      const admin = requireAdmin(ctx);
      return ctx.db.$transaction(async (tx) => {
        const target = await tx.user.findUnique({
          where: { id: String(args.userId) },
        });
        if (!target) throw gqlError("User not found", "NOT_FOUND");
        const user = await tx.user.update({
          where: { id: target.id },
          data: { isBanned: false, bannedReason: null, bannedAt: null },
        });
        await tx.adminLog.create({
          data: {
            adminId: admin.id,
            action: "unban_user",
            target: "user",
            targetId: target.id,
          },
        });
        return user;
      });
    },
  }),
);

builder.mutationField("setUserRole", (t) =>
  t.field({
    type: AdminUserRef,
    args: {
      userId: t.arg.id({ required: true }),
      role: t.arg.string({ required: true }),
    },
    resolve: async (_root, args, ctx) => {
      const admin = requireAdmin(ctx);
      const role = parseOrThrow(z.nativeEnum(UserRole), args.role);
      const userId = String(args.userId);
      if (userId === admin.id && role !== UserRole.ADMIN) {
        throw gqlError("You cannot remove your own admin role", "SELF_DEMOTION");
      }
      return ctx.db.$transaction(async (tx) => {
        const target = await tx.user.findUnique({ where: { id: userId } });
        if (!target) throw gqlError("User not found", "NOT_FOUND");
        const user = await tx.user.update({ where: { id: target.id }, data: { role } });
        await tx.adminLog.create({
          data: {
            adminId: admin.id,
            action: "set_user_role",
            target: "user",
            targetId: target.id,
            details: { from: target.role, to: role },
          },
        });
        return user;
      });
    },
  }),
);
