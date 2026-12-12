import { createHash } from "node:crypto";
import type { Prisma } from "@bloody-roar/database";
import { submissionPatch } from "@bloody-roar/shared/test-runner";
import { scanAndMask } from "@bloody-roar/shared/ai/scanner";
import { scanPatch } from "@bloody-roar/shared/patch-scan";
import type { LintFinding } from "@bloody-roar/shared/lint-patch";
import { lintPatch } from "../runner/lint";
import { readAttachment } from "../storage";
import type { Job } from "../runtime/scheduler";

export type ReviewInput = { submissionId: string; patchSha256: string; patch: string; flags: string[]; lint: { tool: string | null; version: string; findings: LintFinding[] } };
export type ReviewAi = { ai: unknown; aiModel: string | null; aiProvider: string | null };

// Ticket 07 fills this in: return the evaluator output, or null when the AI review is unavailable.
export async function evaluateWithAi(_input: ReviewInput): Promise<ReviewAi | null> {
  return null;
}

export const reviewsJob: Job = {
  name: "submission-reviews", everyMs: 5_000,
  async run({ db, config, now, log }) {
    if (!config.testRunnerEnabled) return;
    await db.submissionReview.updateMany({ where: { status: "RUNNING", startedAt: { lt: new Date(now().getTime() - 10 * 60_000) } }, data: { status: "FAILED", error: "worker lost", finishedAt: now() } });
    const review = await db.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM submission_reviews WHERE status = 'QUEUED' ORDER BY "createdAt" FOR UPDATE SKIP LOCKED LIMIT 1`;
      return rows[0] ? tx.submissionReview.update({ where: { id: rows[0].id }, data: { status: "RUNNING", startedAt: now(), attempts: { increment: 1 } } }) : null;
    });
    if (!review) return;
    try {
      const submission = await db.submission.findUniqueOrThrow({ where: { id: review.submissionId } });
      const source = await db.sourceSnapshot.findUnique({ where: { issueId: submission.issueId } });
      const attachment = await submissionPatch(db, submission);
      if (!source?.storagePath || !attachment || attachment.sha256 !== review.patchSha256) throw new Error("Patch or source not available");
      const bytes = await readAttachment(attachment.fileUrl);
      if (createHash("sha256").update(bytes).digest("hex") !== review.patchSha256) throw new Error("Patch checksum mismatch");
      const patch = Buffer.from(bytes).toString("utf8");
      const flags = scanPatch(patch).flags;
      const lint = await lintPatch({ snapshotPath: source.storagePath, patch });
      const ai = await evaluateWithAi({ submissionId: review.submissionId, patchSha256: review.patchSha256, patch, flags, lint });
      await db.submissionReview.update({ where: { id: review.id }, data: { status: "DONE", lint, flags, ...(ai ? { ai: ai.ai as Prisma.InputJsonValue } : {}), aiModel: ai?.aiModel ?? null, aiProvider: ai?.aiProvider ?? null, error: null, finishedAt: now() } });
    } catch (error) {
      const message = scanAndMask(String(error instanceof Error ? error.message : error)).content.slice(0, 500);
      log.warn({ reviewId: review.id, error: message }, "Acceptance report failed");
      await db.submissionReview.update({ where: { id: review.id }, data: { status: "FAILED", error: message, finishedAt: now() } });
    }
  },
};
