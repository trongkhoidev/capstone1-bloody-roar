import { createNotificationIdempotent } from "@bloody-roar/database";
import { maskAIError } from "@bloody-roar/shared/ai/model-router";
import { collectDisputeEvidence, runDisputeAnalysis } from "@bloody-roar/shared/dispute/analyze";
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
    const flash = process.env.DISPUTE_MODEL_FLASH?.trim() || "deepseek-flash";
    const pro = process.env.DISPUTE_MODEL_PRO?.trim() || "deepseek-v4-pro";
    const gemini = process.env.DISPUTE_MODEL_GEMINI?.trim() || "gemini-3.5-flash";
    const geminiFallback = process.env.DISPUTE_MODEL_GEMINI_FALLBACK?.trim() || "gemini-3.5-flash-lite";
    const timeout = Number(process.env.DISPUTE_AI_TIMEOUT_MS);
    const timeoutMs = Number.isSafeInteger(timeout) && timeout > 0 ? timeout : 120_000;

    await db.dispute.updateMany({
      where: { aiStatus: "ANALYZING", aiStartedAt: { lt: new Date(now().getTime() - 10 * 60_000) } },
      data: { aiStatus: "FAILED", aiStartedAt: null },
    });
    const claim = await db.$transaction(async tx => {
      const [row] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM disputes WHERE "aiStatus" = 'QUEUED'
        ORDER BY "updatedAt" FOR UPDATE SKIP LOCKED LIMIT 1
      `;
      if (!row) return null;
      const data = { aiStatus: "ANALYZING", aiStartedAt: now() };
      await tx.dispute.update({ where: { id: row.id }, data });
      return { id: row.id, ...data };
    });
    if (!claim) return;

    try {
      const evidence = await collectDisputeEvidence(db, claim.id, readAttachment);
      const aiReport = await runDisputeAnalysis(evidence, { models: { flash, pro, gemini, geminiFallback }, timeoutMs });
      await db.$transaction(async tx => {
        const written = await tx.dispute.updateMany({
          where: claim,
          data: {
            aiStatus: "COMPLETED", aiStartedAt: null, aiReport,
            suggestedClientBps: aiReport.suggestedClientBps, aiConfidenceScore: aiReport.confidenceScore,
          },
        });
        if (!written.count) return;
        const admins = await tx.user.findMany({ where: { role: "ADMIN" }, select: { id: true }, orderBy: { id: "asc" } });
        const title = "AI dispute report is ready";
        const key = `dispute-ai:${claim.id}:${claim.aiStartedAt.toISOString()}`;
        for (const { id: userId } of admins) {
          const notification = await createNotificationIdempotent(tx, {
            userId, type: "DISPUTE_RAISED", title, body: title, link: "/admin", data: { disputeId: claim.id },
            dedupeKey: `${key}:${userId}`,
          });
          if (notification) await notifyNotificationCreated(tx, { userId, id: notification.id });
        }
      });
    } catch (error) {
      const failed = await db.dispute.updateMany({ where: claim, data: { aiStatus: "FAILED", aiStartedAt: null } });
      if (failed.count) {
        const message = maskAIError(error instanceof Error ? error.message : "Analysis failed").slice(0, 500);
        log.warn({ disputeId: claim.id, error: message }, "Dispute analysis failed");
      }
    }
  },
};
