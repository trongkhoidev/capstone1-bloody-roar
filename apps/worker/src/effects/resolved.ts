import { createNotificationIdempotent, IntentStatus, IssueStatus, postSystemMessage, recalcReputation, type Prisma } from "@bloody-roar/database";
import type { FoldEffect } from "@bloody-roar/shared/escrow";
import { notifyNotificationCreated } from "../indexer/notify";
import type { EffectMeta } from "./escrow";

type Resolved = Extract<FoldEffect, { kind: "ESCROW_RESOLVED" }>;

export async function applyResolved(tx: Prisma.TransactionClient, effect: Resolved, meta: EffectMeta): Promise<void> {
  const projection = await tx.escrowProjection.findUnique({ where: { escrowIdHash: effect.escrowIdHash } });
  if (!projection) throw new Error("Cannot resolve an escrow without a projection");
  if (projection.chainId !== meta.chainId || projection.contractAddress.toLowerCase() !== meta.contractAddress.toLowerCase()) throw new Error("Resolution belongs to another chain or contract");
  const pending = await tx.settlementProposal.findFirst({ where: { escrowIdHash: effect.escrowIdHash, status: "PENDING" } });
  if (effect.resolution === "SETTLEMENT" && !pending) throw new Error("Settlement resolution has no pending proposal");
  if (pending) await tx.settlementProposal.update({ where: { id: pending.id }, data: { status: effect.resolution === "SETTLEMENT" ? "ACCEPTED" : "VOIDED", closedEventId: meta.chainEventId } });
  const credits = new Map<string, bigint>();
  for (const [wallet, amount] of [[effect.client, effect.clientAmount], [effect.developer, effect.developerAmount], [effect.feeRecipient, effect.platformFee]] as const) {
    const address = wallet.toLowerCase();
    if (amount > 0n) credits.set(address, (credits.get(address) ?? 0n) + amount);
  }
  for (const [address, amount] of credits) {
    const key = { chainId: meta.chainId, contractAddress: meta.contractAddress.toLowerCase(), address };
    await tx.claimableBalance.upsert({ where: { chainId_contractAddress_address: key }, create: { ...key, amountRaw: amount.toString() }, update: { amountRaw: { increment: amount.toString() } } });
  }
  if (projection.issueId) {
    await tx.dispute.updateMany({
      where: { issueId: projection.issueId, aiStatus: { in: ["ANALYZING", "QUEUED"] } },
      data: { aiStatus: "STALE", aiStartedAt: null },
    });
  }
  if (!projection.issueId) {
    const recipients = await tx.user.findMany({ where: { walletAddress: { in: [...credits.keys()], mode: "insensitive" } }, select: { id: true } });
    for (const recipient of recipients) {
      const notification = await createNotificationIdempotent(tx, { userId: recipient.id, type: "FUNDS_CLAIMABLE", title: "Funds ready to claim",
        body: "You have funds to claim from the escrow.", data: { escrowIdHash: effect.escrowIdHash, resolution: effect.resolution },
        dedupeKey: `${meta.chainEventId}:${recipient.id}:FUNDS_CLAIMABLE` });
      if (notification) await notifyNotificationCreated(tx, { userId: recipient.id, id: notification.id });
    }
    return;
  }
  const issue = await tx.issue.findUniqueOrThrow({ where: { id: projection.issueId }, select: { clientId: true, developerId: true, status: true, title: true } });
  if (issue.status !== IssueStatus.IN_PROGRESS && issue.status !== IssueStatus.DISPUTED) throw new Error("Issue changed before escrow resolution");
  await tx.issue.update({ where: { id: projection.issueId }, data: { status: IssueStatus.COMPLETED, outcome: effect.resolution, completedAt: new Date(Number(meta.blockTimestamp) * 1000) } });
  if ((effect.resolution === "RELEASE" || effect.resolution === "REVIEW_TIMEOUT") && issue.developerId) {
    await tx.$queryRaw`SELECT id FROM issues WHERE id = ${projection.issueId} FOR UPDATE`;
    await postSystemMessage(tx, { id: projection.issueId, ...issue }, effect.resolution === "RELEASE" ? issue.clientId : issue.developerId, "Funds released", `${meta.chainEventId}:sys`);
  }
  await tx.transactionIntent.updateMany({ where: { issueId: projection.issueId, chainId: meta.chainId, contractAddress: { equals: meta.contractAddress, mode: "insensitive" }, txHash: meta.txHash.toLowerCase(), status: { in: [IntentStatus.SUBMITTED, IntentStatus.PENDING_SAFE_HEAD] },
    method: { in: ["releaseFunds", "claimMissedDeliveryRefund", "claimReviewTimeout", "acceptSettlement", "finalizeRuling", "finalizeArbiterTimeoutSplit"] } }, data: { status: IntentStatus.CONFIRMED, confirmedByEventId: meta.chainEventId } });
  const recipients = await tx.user.findMany({ where: { walletAddress: { in: [...credits.keys()], mode: "insensitive" } }, select: { id: true, walletAddress: true } });
  const disputeResolution = effect.resolution === "RULING" || effect.resolution === "ARBITER_TIMEOUT_SPLIT";
  if (effect.resolution === "SETTLEMENT") {
    await tx.dispute.updateMany({ where: { issueId: projection.issueId, status: { not: "RESOLVED" } }, data: { status: "RESOLVED", phase: "RESOLVED", finalClientBps: pending?.clientBps ?? null, resolvedAt: new Date(Number(meta.blockTimestamp) * 1000) } });
  }
  if (disputeResolution) {
    const ruling = effect.resolution === "RULING" ? await tx.rulingRecord.findFirst({ where: { escrowIdHash: effect.escrowIdHash, decisionHash: { equals: effect.decisionHash, mode: "insensitive" } }, orderBy: { postedAt: "desc" } }) : null;
    await tx.dispute.updateMany({ where: { issueId: projection.issueId }, data: { status: "RESOLVED", phase: "RESOLVED", finalClientBps: effect.resolution === "ARBITER_TIMEOUT_SPLIT" ? 5000 : ruling?.clientBps ?? null, resolvedAt: new Date(Number(meta.blockTimestamp) * 1000) } });
  }
  for (const id of new Set([issue.clientId, issue.developerId].filter((id): id is string => !!id))) await recalcReputation(tx, id);
  const send = async (userId: string, type: "ESCROW_RESOLVED" | "DISPUTE_RESOLVED" | "FUNDS_CLAIMABLE", body: string) => {
    const notification = await createNotificationIdempotent(tx, { userId, type, title: type === "FUNDS_CLAIMABLE" ? "Funds ready to claim" : "Escrow resolved", body,
      link: `/issues/${projection.issueId}`, data: { issueId: projection.issueId!, resolution: effect.resolution, chainEventId: meta.chainEventId }, dedupeKey: `${meta.chainEventId}:${userId}:${type}` });
    if (notification) await notifyNotificationCreated(tx, { userId, id: notification.id });
  };
  for (const id of new Set([issue.clientId, issue.developerId].filter((id): id is string => !!id))) await send(id, disputeResolution ? "DISPUTE_RESOLVED" : "ESCROW_RESOLVED", `The escrow for “${issue.title}” was resolved.`);
  for (const recipient of recipients) await send(recipient.id, "FUNDS_CLAIMABLE", `You have funds to claim from “${issue.title}”.`);
}
