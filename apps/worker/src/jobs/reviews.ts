import { createHash } from "node:crypto";
import type { Prisma, PrismaClient } from "@bloody-roar/database";
import { completeAI, isAIConfigured } from "@bloody-roar/shared/ai/model-router";
import { buildReviewMessages, ReviewOutput } from "@bloody-roar/shared/ai/review";
import { submissionPatch } from "@bloody-roar/shared/test-runner";
import { scanAndMask } from "@bloody-roar/shared/ai/scanner";
import { scanPatch } from "@bloody-roar/shared/patch-scan";
import type { LintFinding } from "@bloody-roar/shared/lint-patch";
import { lintPatch } from "../runner/lint";
import { readAttachment } from "../storage";
import type { Job } from "../runtime/scheduler";

export type ReviewInput = { submissionId: string; patchSha256: string; patch: string; flags: string[]; lint: { tool: string | null; version: string; findings: LintFinding[] } };
export type ReviewAi = { ai: unknown; aiModel: string | null; aiProvider: string | null; error?: string };
type ReviewDeps = { db: PrismaClient; fetcher?: typeof fetch };

export async function evaluateWithAi(input: ReviewInput, { db, fetcher }: ReviewDeps): Promise<ReviewAi | null> {
  const unavailable = (error: string): ReviewAi => ({ ai: null, aiModel: null, aiProvider: null, error: scanAndMask(error).content.slice(0, 500) });
  if (!isAIConfigured("REVIEW")) return unavailable("AI review is not configured");
  const submission = await db.submission.findUniqueOrThrow({ where: { id: input.submissionId }, include: { issue: true } });
  const cases = await db.testCase.findMany({ where: { issueId: submission.issueId, isApproved: true }, orderBy: { createdAt: "asc" } });
  const run = await db.testRun.findFirst({ where: { submissionId: input.submissionId, kind: "SUBMISSION" }, orderBy: { createdAt: "desc" } });
  const mask = (value: string) => scanAndMask(value).content;
  const messages = buildReviewMessages({
    issue: mask(`${submission.issue.title}\n${submission.issue.description}`),
    criteria: cases.map((item) => `${item.id}: Given ${item.given}, when ${item.when}, then ${item.then}`).join("\n"),
    tests: cases.map((item) => `${item.id}: ${item.title} (${item.testFilePath ?? "no file"})`).join("\n"),
    results: JSON.stringify({ status: run?.status ?? null, results: run?.results ?? null }),
    lint: JSON.stringify(input.lint.findings),
    flags: JSON.stringify(input.flags),
    patch: mask(input.patch),
  });
  const ids = new Set(cases.map((item) => item.id));
  let error = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const completion = await completeAI({ task: "REVIEW", messages, issueId: submission.issueId, jsonMode: true, maxTokens: 3000, timeoutMs: 60_000 }, (fetcher ? { fetcher } : {})).catch((reason: unknown) => reason instanceof Error ? reason : new Error(String(reason)));
    if (completion instanceof Error) return unavailable(completion.message);
    let json: unknown;
    try { json = JSON.parse(completion.text.replace(/^```(?:json)?\s*|\s*```$/g, "")); } catch { error = "AI output is not valid JSON"; continue; }
    const parsed = ReviewOutput.safeParse(json);
    if (!parsed.success) { error = `AI output failed validation: ${parsed.error.issues[0]?.path.join(".")} ${parsed.error.issues[0]?.message}`; continue; }
    if (parsed.data.criteria.some((item) => !ids.has(item.id))) { error = "AI output names an unknown criterion"; continue; }
    return { ai: parsed.data, aiModel: completion.model, aiProvider: completion.provider };
  }
  return unavailable(error);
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
      const ai = await evaluateWithAi({ submissionId: review.submissionId, patchSha256: review.patchSha256, patch, flags, lint }, { db });
      await db.submissionReview.update({ where: { id: review.id }, data: { status: "DONE", lint, flags, ...(ai?.ai ? { ai: ai.ai as Prisma.InputJsonValue } : {}), aiModel: ai?.aiModel ?? null, aiProvider: ai?.aiProvider ?? null, error: ai?.error ?? null, finishedAt: now() } });
    } catch (error) {
      const message = scanAndMask(String(error instanceof Error ? error.message : error)).content.slice(0, 500);
      log.warn({ reviewId: review.id, error: message }, "Acceptance report failed");
      await db.submissionReview.update({ where: { id: review.id }, data: { status: "FAILED", error: message, finishedAt: now() } });
    }
  },
};
