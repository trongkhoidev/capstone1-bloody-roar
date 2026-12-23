import { DisputeStatus } from "@bloody-roar/database";
import type { EscrowProjection, Prisma } from "@bloody-roar/database";
import { builder } from "../../builder";
import { requireAdmin, requireAuth } from "../../context";
import { gqlError } from "../../errors";
import { UserRef } from "../user/user.module";
import { aiRateLimit } from "../../../lib/rate-limit";

import { rulingWindow } from "../../../lib/escrow/availability";

type RulingProjection = Pick<EscrowProjection, "phase" | "disputeRaisedAt" | "challengedAt" | "arbiter" | "amountRaw">;
const projectionOf = (dispute: { id: string }) => (dispute as { projection?: RulingProjection }).projection;
const pullRequestOf = (dispute: { id: string }) => (dispute as { pullRequestUrl?: string | null }).pullRequestUrl ?? null;
const partiesOf = (dispute: { id: string }) => (dispute as { parties?: (string | null)[] }).parties ?? [];

const DisputeStatusEnum = builder.enumType(DisputeStatus, { name: "DisputeStatus" });
const DISPUTE_INCLUDE = { raisedBy: true, resolvedBy: true, issue: { select: { token: { select: { symbol: true, decimals: true } } } } } satisfies Prisma.DisputeInclude;

type RulingView = { kind: string; clientBps: number; decisionHash: string };
const DraftView = builder.objectRef<RulingView & { rationale: string }>("RulingDraftView").implement({ fields: (t) => ({
  kind: t.exposeString("kind"), clientBps: t.exposeInt("clientBps"), rationale: t.exposeString("rationale"), decisionHash: t.exposeString("decisionHash"),
}) });
const RecordView = builder.objectRef<RulingView & { postedAt: Date }>("RulingRecordView").implement({ fields: (t) => ({
  kind: t.exposeString("kind"), clientBps: t.exposeInt("clientBps"), decisionHash: t.exposeString("decisionHash"),
  postedAt: t.string({ resolve: (record) => record.postedAt.toISOString() }),
}) });
const rulingsOf = (dispute: { id: string }) => dispute as { latestDraft?: (RulingView & { rationale: string }) | null; latestRuling?: (RulingView & { postedAt: Date }) | null };

export const DisputeRef = builder.prismaObject("Dispute", {
  include: DISPUTE_INCLUDE,
  fields: (t) => ({
    id: t.exposeID("id"),
    issueId: t.exposeString("issueId"),
    status: t.expose("status", { type: DisputeStatusEnum }),
    reason: t.exposeString("reason"),
    principalRaw: t.string({ nullable: true, resolve: d => projectionOf(d)?.amountRaw?.toFixed(0) ?? null }),
    tokenSymbol: t.string({ resolve: d => d.issue.token.symbol }),
    tokenDecimals: t.int({ resolve: d => d.issue.token.decimals }),
    escrowPhase: t.string({ nullable: true, resolve: (dispute) => projectionOf(dispute)?.phase ?? null }),
    pullRequestUrl: t.string({ nullable: true, resolve: (dispute) => pullRequestOf(dispute) }),
    latestDraft: t.field({ type: DraftView, nullable: true, resolve: (dispute, _args, ctx) => ctx.user?.role === "ADMIN" ? rulingsOf(dispute).latestDraft ?? null : null }),
    latestRuling: t.field({ type: RecordView, nullable: true, resolve: (dispute) => rulingsOf(dispute).latestRuling ?? null }),
    adminIsParty: t.boolean({ resolve: (dispute, _args, ctx) => !!ctx.user && partiesOf(dispute).includes(ctx.user.id) }),
    arbiter: t.string({ nullable: true, resolve: (dispute) => projectionOf(dispute)?.arbiter ?? null }),
    rulingOpensAt: t.string({
      nullable: true,
      resolve: (dispute) => {
        const projection = projectionOf(dispute);
        return projection ? rulingWindow(projection)?.opensAt.toISOString() ?? null : null;
      },
    }),
    rulingClosesAt: t.string({
      nullable: true,
      resolve: (dispute) => {
        const projection = projectionOf(dispute);
        return projection ? rulingWindow(projection)?.closesAt.toISOString() ?? null : null;
      },
    }),
    evidenceManifestHash: t.exposeString("evidenceManifestHash", { nullable: true }),
    counterpartyEvidenceHash: t.exposeString("counterpartyEvidenceHash", { nullable: true }),
    initialDecisionHash: t.exposeString("initialDecisionHash", { nullable: true }),
    finalDecisionHash: t.exposeString("finalDecisionHash", { nullable: true }),
    evidenceResponseDeadline: t.string({
      nullable: true,
      resolve: (d) => d.evidenceResponseDeadline?.toISOString() ?? null,
    }),
    arbiterTimeoutAt: t.string({
      nullable: true,
      resolve: (d) => d.arbiterTimeoutAt?.toISOString() ?? null,
    }),
    noticeDeadline: t.string({
      nullable: true,
      resolve: (d) => d.noticeDeadline?.toISOString() ?? null,
    }),
    // Only the arbiter reads the advisory analysis; the parties see the ruling, not the reasoning behind it.
    aiReport: t.string({
      nullable: true,
      resolve: (dispute, _args, ctx) =>
        ctx.user?.role !== "ADMIN" || dispute.aiReport == null ? null : JSON.stringify(dispute.aiReport),
    }),
    aiConfidenceScore: t.float({ nullable: true, resolve: (d, _, ctx) => ctx.user?.role === "ADMIN" ? d.aiConfidenceScore : null }),
    aiStatus: t.exposeString("aiStatus", { nullable: true }),
    suggestedClientBps: t.int({ nullable: true, resolve: (d, _, ctx) => ctx.user?.role === "ADMIN" ? d.suggestedClientBps : null }),
    proposedClientBps: t.exposeInt("proposedClientBps", { nullable: true }),
    finalClientBps: t.exposeInt("finalClientBps", { nullable: true }),
    proposedAt: t.string({
      nullable: true,
      resolve: (dispute) => dispute.proposedAt?.toISOString() ?? null,
    }),
    challengeDeadline: t.string({
      nullable: true,
      resolve: (dispute) => dispute.challengeDeadline?.toISOString() ?? null,
    }),
    challengedAt: t.string({
      nullable: true,
      resolve: (dispute) => dispute.challengedAt?.toISOString() ?? null,
    }),
    resolutionNote: t.exposeString("resolutionNote", { nullable: true }),
    raisedBy: t.field({ type: UserRef, resolve: (dispute) => dispute.raisedBy }),
    createdAt: t.string({ resolve: (dispute) => dispute.createdAt.toISOString() }),
  }),
});

builder.queryFields((t) => ({
  dispute: t.prismaField({
    type: DisputeRef,
    nullable: true,
    args: { issueId: t.arg.string({ required: true }) },
    resolve: async (query, _root, args, ctx) => {
      const user = requireAuth(ctx);
      const issue = await ctx.db.issue.findUnique({
        where: { id: args.issueId },
        select: { clientId: true, developerId: true },
      });
      if (!issue) return null;
      const isAdmin = user.role === "ADMIN";
      if (!isAdmin && issue.clientId !== user.id && issue.developerId !== user.id)
        throw gqlError("You are not allowed to view this dispute", "FORBIDDEN");
      return ctx.db.dispute.findUnique({
        ...query,
        where: { issueId: args.issueId },
        include: DISPUTE_INCLUDE,
      });
    },
  }),
  adminDisputes: t.prismaField({
    type: [DisputeRef],
    args: {
      id: t.arg.id({ required: false }),
      first: t.arg.int({ required: false }),
      after: t.arg.id({ required: false }),
    },
    resolve: async (query, _root, args, ctx) => {
      requireAdmin(ctx);
      const disputes = await ctx.db.dispute.findMany({
        ...query,
        ...(args.id ? { where: { id: String(args.id) } } : {}),
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: Math.min(Math.max(args.first ?? 50, 1), 100),
        ...(args.after ? { cursor: { id: String(args.after) }, skip: 1 } : {}),
        include: DISPUTE_INCLUDE,
      });
      if (!disputes.length) return disputes;
      const projections = await ctx.db.escrowProjection.findMany({
        where: { issueId: { in: disputes.map((dispute) => dispute.issueId) } },
        select: { issueId: true, phase: true, disputeRaisedAt: true, challengedAt: true, arbiter: true, escrowIdHash: true, amountRaw: true },
      });
      const byIssue = new Map(projections.map((projection) => [projection.issueId, projection]));
      const issues = await ctx.db.issue.findMany({ where: { id: { in: disputes.map((dispute) => dispute.issueId) } }, select: { id: true, clientId: true, developerId: true } });
      const parties = new Map(issues.map((issue) => [issue.id, [issue.clientId, issue.developerId]]));
      const submissions = await ctx.db.submission.findMany({
        where: { issueId: { in: disputes.map((dispute) => dispute.issueId) }, pullRequestUrl: { not: null }, status: { notIn: ["SUPERSEDED", "DRAFT", "PENDING_CHAIN"] } },
        orderBy: [{ submittedAt: "desc" }, { id: "desc" }], select: { issueId: true, pullRequestUrl: true },
      });
      const pullRequests = new Map<string, string | null>();
      for (const { issueId, pullRequestUrl } of submissions) if (!pullRequests.has(issueId)) pullRequests.set(issueId, pullRequestUrl);
      const drafts = await ctx.db.rulingDraft.findMany({ where: { issueId: { in: disputes.map((dispute) => dispute.issueId) } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
      const records = await ctx.db.rulingRecord.findMany({ where: { escrowIdHash: { in: projections.map((projection) => projection.escrowIdHash) } }, orderBy: [{ postedAt: "desc" }, { id: "desc" }] });
      return disputes.map((dispute) => {
        const projection = byIssue.get(dispute.issueId);
        return { ...dispute, projection, parties: parties.get(dispute.issueId), pullRequestUrl: pullRequests.get(dispute.issueId),
          latestDraft: drafts.find((draft) => draft.issueId === dispute.issueId), latestRuling: records.find((record) => record.escrowIdHash === projection?.escrowIdHash) };
      });
    },
  }),
}));

builder.mutationField("analyzeDispute", (t) =>
  t.field({
    type: DisputeRef,
    args: { issueId: t.arg.string({ required: true }) },
    resolve: async (_root, args, ctx) => {
      aiRateLimit(requireAdmin(ctx));
      const dispute = await ctx.db.dispute.findUnique({
        where: { issueId: args.issueId }, select: { id: true, status: true },
      });
      if (!dispute) throw gqlError("Dispute not found", "NOT_FOUND");
      if (dispute.status === "RESOLVED") throw gqlError("A resolved dispute cannot be analyzed again", "INVALID_PHASE");
      const staleBefore = new Date(Date.now() - 10 * 60_000);
      const queued = await ctx.db.dispute.updateMany({
        where: {
          id: dispute.id, status: { not: "RESOLVED" },
          OR: [
            { aiStatus: null }, { aiStatus: { not: "ANALYZING" } },
            { aiStartedAt: null }, { aiStartedAt: { lte: staleBefore } },
          ],
        },
        data: { aiStatus: "QUEUED" },
      });
      if (!queued.count) throw gqlError("Another administrator is already handling this dispute", "DISPUTE_ALREADY_CHANGING");
      return ctx.db.dispute.findUniqueOrThrow({ where: { id: dispute.id }, include: DISPUTE_INCLUDE });
    },
  }),
);
