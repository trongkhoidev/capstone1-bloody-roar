import { builder } from "../../builder";
import { sourceReleased } from "@bloody-roar/shared/source-security";
import { REQUEST_CHANGES_NO_CHAIN_MARGIN_MS } from "@bloody-roar/shared/constants";
import type { GraphQLContext } from "../../context";
import { IssueRef, publishBlockReason } from "./issue.module";
import { criteriaBlockReason } from "../ai/ai.module";
import { withdrawBlockReason } from "../application/application.module";
import { FundingReservationRef } from "../escrow/reservation.module";
import { EscrowPhaseEnum, ResolutionKindEnum } from "../escrow/escrow.module";
import { SubmissionRef, SUBMISSION_INCLUDE } from "../submission/submission.module";
import { readChainTime } from "../../../lib/escrow/chain-time";
import { availableActions, type AvailableAction } from "../../../lib/escrow/availability";
import { activeReuseOffer } from "../../../lib/services/similar-issues";
import type { EscrowProjection, RulingRecord } from "@bloody-roar/database";

const chainTimes = new WeakMap<GraphQLContext, Map<number, Promise<Date>>>();

function chainTimeFor(ctx: GraphQLContext, chainId: number) {
  const times = chainTimes.get(ctx) ?? new Map<number, Promise<Date>>();
  chainTimes.set(ctx, times);
  const time = times.get(chainId) ?? readChainTime(chainId, { timeout: 2500, retryCount: 0 });
  times.set(chainId, time);
  return time;
}

const ActionRef = builder.objectRef<AvailableAction>("EscrowAvailableAction").implement({ fields: (t) => ({
  action: t.exposeString("action"), enabledAt: t.exposeString("enabledAt", { nullable: true }), reasonDisabled: t.exposeString("reasonDisabled", { nullable: true }),
}) });
async function currentRuling(db: GraphQLContext["db"], p: EscrowProjection): Promise<RulingRecord | null> {
  if (p.phase !== "INITIAL_RULING" && p.phase !== "FINAL_RULING") return null;
  return db.rulingRecord.findFirst({ where: { escrowIdHash: p.escrowIdHash, kind: p.phase === "INITIAL_RULING" ? "INITIAL" : "FINAL" }, orderBy: { postedAt: "desc" } });
}
const EscrowProjectionRef = builder.prismaObject("EscrowProjection", { fields: (t) => ({
  id: t.exposeID("id"), escrowIdHash: t.exposeString("escrowIdHash"), escrowKey: t.exposeString("escrowKey", { nullable: true }),
  chainId: t.exposeInt("chainId"), contractAddress: t.exposeString("contractAddress"), client: t.exposeString("client"), developer: t.exposeString("developer"),
  arbiter: t.exposeString("arbiter"), feeRecipient: t.exposeString("feeRecipient"),
  amountRaw: t.string({ resolve: (p) => p.amountRaw.toFixed() }),
  clientAmountRaw: t.string({ nullable: true, resolve: (p) => p.clientAmountRaw?.toFixed() ?? null }),
  developerAmountRaw: t.string({ nullable: true, resolve: (p) => p.developerAmountRaw?.toFixed() ?? null }),
  platformFeeRaw: t.string({ nullable: true, resolve: (p) => p.platformFeeRaw?.toFixed() ?? null }),
  deliveryDeadline: t.string({ resolve: (p) => p.deliveryDeadline.toISOString() }), reviewDeadline: t.string({ resolve: (p) => p.reviewDeadline.toISOString() }),
  deliveryHash: t.exposeString("deliveryHash", { nullable: true }), externalDelivery: t.exposeBoolean("externalDelivery"),
  phase: t.expose("phase", { type: EscrowPhaseEnum }), resolutionKind: t.expose("resolutionKind", { type: ResolutionKindEnum }),
  settlementProposer: t.exposeString("settlementProposer", { nullable: true }), settlementClientBps: t.exposeInt("settlementClientBps", { nullable: true }),
  rulingClientBps: t.int({ nullable: true, resolve: async (p, _args, ctx) => (await currentRuling(ctx.db, p))?.clientBps ?? null }),
  projectionVersion: t.exposeInt("projectionVersion"), orphan: t.exposeBoolean("orphan"),
  chainTime: t.string({ nullable: true, resolve: (p, _args, ctx) => chainTimeFor(ctx, p.chainId).then((time) => time.toISOString(), () => null) }),
  availableActions: t.field({ type: [ActionRef], resolve: async (p, _args, ctx) => {
    const [time, ruling] = await Promise.all([chainTimeFor(ctx, p.chainId).catch(() => null), currentRuling(ctx.db, p)]);
    return time ? availableActions(p, time, ruling) : [];
  } }),
}) });

type Capabilities = { canApply: boolean; canSelect: boolean; canFund: boolean; canSubmit: boolean; canRelease: boolean; canDispute: boolean;
  canRequestChanges: boolean; canProposeSettlement: boolean; canRevokeSettlement: boolean; canAcceptSettlement: boolean;
  canSubmitEvidence: boolean; canChallengeRuling: boolean; canFinalizeRuling: boolean; canFinalizeArbiterTimeoutSplit: boolean;
  canClaimMissedDeliveryRefund: boolean; canClaimReviewTimeout: boolean; canPostInitialRuling: boolean; canPostFinalRuling: boolean;
  similarFixIssueId: string | null; canDeclineReuseOffer: boolean; reuseOfferUntil: string | null };
const CapabilityRef = builder.objectRef<Capabilities>("ViewerCapabilities").implement({ fields: (t) => ({
  canApply: t.exposeBoolean("canApply"), canSelect: t.exposeBoolean("canSelect"), canFund: t.exposeBoolean("canFund"),
  canSubmit: t.exposeBoolean("canSubmit"), canRelease: t.exposeBoolean("canRelease"), canDispute: t.exposeBoolean("canDispute"),
  canRequestChanges: t.exposeBoolean("canRequestChanges"), canProposeSettlement: t.exposeBoolean("canProposeSettlement"),
  canRevokeSettlement: t.exposeBoolean("canRevokeSettlement"), canAcceptSettlement: t.exposeBoolean("canAcceptSettlement"),
  canSubmitEvidence: t.exposeBoolean("canSubmitEvidence"), canChallengeRuling: t.exposeBoolean("canChallengeRuling"),
  canFinalizeRuling: t.exposeBoolean("canFinalizeRuling"), canFinalizeArbiterTimeoutSplit: t.exposeBoolean("canFinalizeArbiterTimeoutSplit"),
  canClaimMissedDeliveryRefund: t.exposeBoolean("canClaimMissedDeliveryRefund"), canClaimReviewTimeout: t.exposeBoolean("canClaimReviewTimeout"),
  canPostInitialRuling: t.exposeBoolean("canPostInitialRuling"), canPostFinalRuling: t.exposeBoolean("canPostFinalRuling"),
  similarFixIssueId: t.exposeString("similarFixIssueId", { nullable: true, description: "A completed issue the viewer fixed that matches this one (US-107); only that developer sees it" }),
  canDeclineReuseOffer: t.exposeBoolean("canDeclineReuseOffer"),
  reuseOfferUntil: t.exposeString("reuseOfferUntil", { nullable: true, description: "Until then only the invited old developer can apply (US-159)" }),
}) });

builder.prismaObjectFields(IssueRef, (t) => ({
  availableActions: t.field({
    type: [ActionRef],
    description: "Non-escrow actions for the viewer; reasonDisabled is the error code the mutation would return",
    resolve: async (issue, _args, ctx) => {
      const userId = ctx.user?.id;
      const [application, reserved] = userId
        ? await Promise.all([
            ctx.db.application.findUnique({ where: { issueId_developerId: { issueId: issue.id, developerId: userId } }, select: { id: true, developerId: true, status: true } }),
            ctx.db.fundingReservation.findMany({ where: { issueId: issue.id, status: { in: ["AWAITING_FUNDING", "FUNDED"] } }, select: { applicationId: true } }),
          ])
        : [null, []];
      const reasons = userId
        ? {
            withdrawApplication: withdrawBlockReason(application, userId, reserved.some((r) => r.applicationId === application?.id)),
            editCriteria: criteriaBlockReason(issue, userId, reserved.length > 0),
            setSource: criteriaBlockReason(issue, userId, reserved.length > 0),
            publish: publishBlockReason(issue, userId, new Date()),
          }
        : { withdrawApplication: "UNAUTHORIZED", editCriteria: "UNAUTHORIZED", setSource: "UNAUTHORIZED", publish: "UNAUTHORIZED" };
      if (!reasons.publish) {
        const source = await ctx.db.sourceSnapshot.findUnique({ where: { issueId: issue.id } });
        if (source && !sourceReleased(source)) reasons.publish = "SOURCE_SECURITY_PENDING";
      }
      return Object.entries(reasons).map(([action, reasonDisabled]) => ({ action, enabledAt: null, reasonDisabled }));
    },
  }),
  escrow: t.field({ type: EscrowProjectionRef, nullable: true, resolve: (issue, _args, ctx) => ctx.db.escrowProjection.findUnique({ where: { issueId: issue.id } }) }),
  reservation: t.field({ type: FundingReservationRef, nullable: true, resolve: (issue, _args, ctx) => {
    if (!ctx.user) return null;
    return ctx.db.fundingReservation.findFirst({ where: { issueId: issue.id, status: { in: ["AWAITING_FUNDING", "FUNDED"] }, OR: [{ clientId: ctx.user.id }, { developerId: ctx.user.id }] }, orderBy: { createdAt: "desc" } });
  } }),
  latestSubmission: t.field({ type: SubmissionRef, nullable: true, resolve: (issue, _args, ctx) => {
    const user = ctx.user;
    if (!user || (user.role !== "ADMIN" && user.id !== issue.clientId && user.id !== issue.developerId)) return null;
    return ctx.db.submission.findFirst({ where: { issueId: issue.id, ...(user.id === issue.developerId ? { status: { in: ["DRAFT", "PENDING_CHAIN", "SUBMITTED", "SUPERSEDED"] } } : { OR: [{ status: "SUBMITTED" }, { status: "SUPERSEDED", onChainEventId: { not: null } }] }) }, orderBy: [{ submittedAt: "desc" }, { id: "desc" }], include: SUBMISSION_INCLUDE });
  } }),
  viewerCapabilities: t.field({ type: CapabilityRef, resolve: async (issue, _args, ctx) => {
    const user = ctx.user, now = new Date();
    const enabledUser = !!user && !user.isBanned;
    const [projection, reservation, application, similar, offer] = await Promise.all([
      ctx.db.escrowProjection.findUnique({ where: { issueId: issue.id } }),
      user ? ctx.db.fundingReservation.findFirst({ where: { issueId: issue.id, status: "AWAITING_FUNDING", clientId: user.id }, orderBy: { createdAt: "desc" } }) : null,
      user ? ctx.db.application.findUnique({ where: { issueId_developerId: { issueId: issue.id, developerId: user.id } }, select: { status: true } }) : null,
      user ? ctx.db.issueSimilarity.findFirst({ where: { issueId: issue.id, developerId: user.id }, orderBy: { score: "desc" }, select: { similarIssueId: true } }) : null,
      activeReuseOffer(ctx.db, issue.id, now),
    ]);
    const [ruling, chainNow] = projection
      ? await Promise.all([currentRuling(ctx.db, projection), chainTimeFor(ctx, projection.chainId).catch(() => null)])
      : [null, now];
    const actions = projection && chainNow ? availableActions(projection, chainNow, ruling) : [];
    const enabled = (action: string) => actions.some((a) => a.action === action && !a.reasonDisabled);
    const wallet = enabledUser ? user!.walletAddress.toLowerCase() : "";
    const isClient = !!projection && wallet === projection.client.toLowerCase() && user?.id === issue.clientId;
    const isDeveloper = !!projection && wallet === projection.developer.toLowerCase() && user?.id === issue.developerId;
    const isParty = isClient || isDeveloper;
    const isArbiter = !!projection && wallet === projection.arbiter.toLowerCase();
    const proposer = projection?.settlementProposer?.toLowerCase();
    const reviewable = isClient && projection?.deliveryHash ? await ctx.db.submission.findFirst({ where: { issueId: issue.id, status: "SUBMITTED", deliveryHash: { equals: projection.deliveryHash, mode: "insensitive" } }, select: { id: true } }) : null;
    const challengePermitted = !!ruling && ((isClient && ruling.clientBps < 10000) || (isDeveloper && ruling.clientBps > 0));
    const open = issue.status === "OPEN" && !issue.isDraft && !issue.hiddenAt && (!issue.expiresAt || issue.expiresAt > now);
    return {
      canApply: enabledUser && user!.role !== "ADMIN" && open && user!.id !== issue.clientId && (!application || application.status === "WITHDRAWN") && (!offer || offer.developerId === user!.id),
      canDeclineReuseOffer: enabledUser && open && !application && offer?.developerId === user!.id,
      reuseOfferUntil: open && offer ? offer.offerExpiresAt!.toISOString() : null,
      canSelect: enabledUser && open && user!.id === issue.clientId,
      canFund: enabledUser && issue.status === "AWAITING_FUNDING" && !!reservation && reservation.expiresAt > now && user!.id === issue.clientId,
      canSubmit: isDeveloper && enabled("submitWork"), canRelease: isClient && enabled("releaseFunds"), canDispute: isParty && enabled("raiseDispute"),
      canRequestChanges: isClient && !!reviewable && projection?.phase === "FUNDED" && (chainNow ? chainNow < projection.reviewDeadline : projection.reviewDeadline.getTime() - now.getTime() > REQUEST_CHANGES_NO_CHAIN_MARGIN_MS),
      canProposeSettlement: isParty && enabled("proposeSettlement"), canRevokeSettlement: isParty && !!proposer && wallet === proposer && enabled("revokeSettlement"),
      canAcceptSettlement: isParty && !!proposer && wallet !== proposer && enabled("acceptSettlement"),
      canSubmitEvidence: isParty && !!projection?.disputeRaisedBy && wallet !== projection.disputeRaisedBy.toLowerCase() && enabled("submitCounterpartyEvidence"),
      canChallengeRuling: challengePermitted && enabled("challengeRuling"), canFinalizeRuling: enabledUser && enabled("finalizeRuling"),
      canFinalizeArbiterTimeoutSplit: enabledUser && enabled("finalizeArbiterTimeoutSplit"),
      canClaimMissedDeliveryRefund: enabledUser && enabled("claimMissedDeliveryRefund"), canClaimReviewTimeout: enabledUser && enabled("claimReviewTimeout"),
      canPostInitialRuling: isArbiter && enabled("postInitialRuling"), canPostFinalRuling: isArbiter && enabled("postFinalRuling"),
      similarFixIssueId: enabledUser ? similar?.similarIssueId ?? null : null,
    };
  } }),
}));
