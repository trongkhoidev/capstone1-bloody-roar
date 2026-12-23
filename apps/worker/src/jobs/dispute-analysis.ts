import { disputeModels } from "./dispute-cli";
import { extractDisputeMedia } from "./dispute-media";
import { createNotificationIdempotent } from "@bloody-roar/database";
import { demoTokenBoost, maskAIError } from "@bloody-roar/shared/ai/model-router";
import { collectDisputeEvidence } from "@bloody-roar/shared/dispute/evidence";
import { runDisputeAnalysis } from "@bloody-roar/shared/dispute/analyze";
import { notifyNotificationCreated } from "../indexer/notify";
import type { Job } from "../runtime/scheduler";
import { readAttachment } from "../storage";

export const disputeAnalysisJob: Job = {
  name: "dispute-analysis",
  everyMs: 5_000,
  async run({ db, now, log }) {
    if (!process.env.DEEPSEEK_API_KEY?.trim()) {
      const { count } = await db.dispute.updateMany({ where: { aiStatus: "QUEUED" }, data: { aiStatus: "UNAVAILABLE" } });
      if (count) log.warn({ count }, "DEEPSEEK_API_KEY is not set; marked queued dispute analyses unavailable");
      return;
    }
    const timeout = Number(process.env.DISPUTE_AI_TIMEOUT_MS);
    const configuredTimeout = Number.isSafeInteger(timeout) && timeout > 0 ? timeout : 180_000;
    const timeoutMs = demoTokenBoost(now().getTime()) ? Math.min(configuredTimeout * 2, 360_000) : Math.min(configuredTimeout, 240_000);

    await db.dispute.updateMany({
      where: { aiStatus: "ANALYZING", aiStartedAt: { lt: new Date(now().getTime() - 10 * 60_000) } },
      data: { aiStatus: "FAILED", aiStartedAt: null },
    });
    const claim = await db.$transaction(async (tx) => {
      const [row] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM disputes WHERE "aiStatus" = 'QUEUED' AND status <> 'RESOLVED'
        ORDER BY "updatedAt" FOR UPDATE SKIP LOCKED LIMIT 1
      `;
      if (!row) return null;
      const data = { aiStatus: "ANALYZING", aiStartedAt: now() };
      await tx.dispute.update({ where: { id: row.id }, data });
      return { id: row.id, ...data };
    });
    if (!claim) return;

    try {
      const readDeadline = Date.now() + 120_000;
      const evidence = await collectDisputeEvidence(
        db,
        claim.id,
        async (url) => {
          if (Date.now() >= readDeadline) throw new Error("File analysis budget reached");
          return readAttachment(url);
        },
        extractDisputeMedia,
      );
      const active = await db.dispute.findFirst({ where: claim, select: { id: true } });
      if (!active) return;
      const aiReport = await runDisputeAnalysis(evidence, {
        ...disputeModels(),
        timeoutMs,
      });
      await db.$transaction(async (tx) => {
        const written = await tx.dispute.updateMany({
          where: { ...claim, status: { not: "RESOLVED" } },
          data: {
            aiStatus: "COMPLETED",
            aiStartedAt: null,
            aiReport: JSON.parse(JSON.stringify(aiReport)),
            suggestedClientBps: aiReport.suggestedClientBps,
            aiConfidenceScore: aiReport.confidenceScore,
          },
        });
        if (!written.count) return;
        const admins = await tx.$queryRaw<
          { id: string }[]
        >`SELECT id FROM users WHERE role = 'ADMIN' ORDER BY id FOR KEY SHARE`;
        const title = "AI dispute report is ready";
        const key = `dispute-ai:${claim.id}:${claim.aiStartedAt.toISOString()}`;
        for (const { id: userId } of admins) {
          const notification = await createNotificationIdempotent(tx, {
            userId,
            type: "DISPUTE_RAISED",
            title,
            body: title,
            link: `/admin?tab=disputes&dispute=${claim.id}`,
            data: { disputeId: claim.id },
            dedupeKey: `${key}:${userId}`,
          });
          if (notification) await notifyNotificationCreated(tx, { userId, id: notification.id });
        }
      });
    } catch (error) {
      const failed = await db.dispute.updateMany({
        where: { ...claim, status: { not: "RESOLVED" } },
        data: { aiStatus: "FAILED", aiStartedAt: null },
      });
      if (failed.count) {
        const message = maskAIError(error instanceof Error ? error.message : "Analysis failed").slice(0, 500);
        log.warn({ disputeId: claim.id, error: message }, "Dispute analysis failed");
      }
    }
  },
};
