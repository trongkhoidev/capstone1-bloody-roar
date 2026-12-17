import { createHash } from "node:crypto";
import type { Prisma, PrismaClient, TestRun } from "@bloody-roar/database";
import { completeAI, isAIConfigured } from "@bloody-roar/shared/ai/model-router";
import { buildReviewMessages, ReviewOutput } from "@bloody-roar/shared/ai/review";
import { submissionPatch, testBundleSha256 } from "@bloody-roar/shared/test-runner";
import { scanAndMask } from "@bloody-roar/shared/ai/scanner";
import { acceptanceCriteria, usesStrictHelper } from "@bloody-roar/shared/testgen";
import type { LintFinding } from "@bloody-roar/shared/lint-patch";
import { lintPatch } from "../runner/lint";
import { readAttachment } from "../storage";
import type { Job } from "../runtime/scheduler";

export type ReviewInput = { submissionId: string; patch: string; flags: string[]; lint: { tool: string | null; version: string; findings: LintFinding[] } | null };
export type ReviewAi = { ai: unknown; aiModel: string | null; aiProvider: string | null; error?: string };
type ReviewDeps = { db: PrismaClient; run: Pick<TestRun, "status" | "results">; fetcher?: typeof fetch };

export async function evaluateWithAi(input: ReviewInput, { db, run, fetcher }: ReviewDeps): Promise<ReviewAi | null> {
  const unavailable = (error: string): ReviewAi => ({ ai: null, aiModel: null, aiProvider: null, error: scanAndMask(error).content.slice(0, 500) });
  if (!isAIConfigured("REVIEW")) return unavailable("AI review is not configured");
  const submission = await db.submission.findUniqueOrThrow({ where: { id: input.submissionId }, include: { issue: true } });
  const cases = await db.testCase.findMany({ where: { issueId: submission.issueId, isApproved: true }, orderBy: [{ position: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }, { id: "asc" }] });
  const mask = (value: string) => scanAndMask(value).content;
  const explicitCriteria = acceptanceCriteria(submission.issue.description);
  const criteria = explicitCriteria.length
    ? explicitCriteria.map((text, index) => ({ id: `AC-${index + 1}`, text }))
    : cases.map((item) => ({ id: item.id, text: `Given ${item.given}, when ${item.when}, then ${item.then}` }));
  const messages = buildReviewMessages({
    issue: mask(JSON.stringify({ title: submission.issue.title, description: submission.issue.description, brief: submission.issue.brief })),
    criteria: mask(JSON.stringify(criteria)),
    tests: mask(JSON.stringify(cases.map(({ id, title, given, when, then, criterionRef, testFilePath, testCode }) => ({ id, title, given, when, then, criterionRef, testFilePath, testCode })))),
    results: mask(JSON.stringify({ status: run.status, results: run.results })),
    lint: JSON.stringify(input.lint?.findings.map((finding) => ({ ...finding, file: mask(finding.file), message: mask(finding.message) })) ?? "Lint unavailable"),
    flags: JSON.stringify(input.flags),
    patch: mask(input.patch),
  });
  const ids = new Set(criteria.map((item) => item.id));
  let error = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const completion = await completeAI({ task: "REVIEW", messages, issueId: submission.issueId, jsonMode: true, maxTokens: 3000, timeoutMs: 60_000 }, (fetcher ? { fetcher } : {})).catch((reason: unknown) => reason instanceof Error ? reason : new Error(String(reason)));
    if (completion instanceof Error) return unavailable(completion.message);
    let json: unknown;
    try { json = JSON.parse(completion.text.replace(/^```(?:json)?\s*|\s*```$/g, "")); } catch { error = "AI output is not valid JSON"; continue; }
    const parsed = ReviewOutput.safeParse(json);
    if (!parsed.success) { error = `AI output failed validation: ${parsed.error.issues[0]?.path.join(".")} ${parsed.error.issues[0]?.message}`; continue; }
    const outputIds = new Set(parsed.data.criteria.map((item) => item.id));
    if (parsed.data.criteria.length !== ids.size || outputIds.size !== ids.size || [...ids].some((id) => !outputIds.has(id))) {
      error = "AI output must cover each acceptance criterion exactly once";
      continue;
    }
    return { ai: parsed.data, aiModel: completion.model, aiProvider: completion.provider };
  }
  return unavailable(error);
}

function passingRun(db: PrismaClient, input: { submissionId: string; patchSha256: string }) {
  return db.testRun.findFirst({
    where: { submissionId: input.submissionId, patchSha256: input.patchSha256, kind: "SUBMISSION", status: "PASSED" },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
}

const PATCH_UNAVAILABLE = "Patch or source not available";
const WORKER_LOST = "worker lost";
const REPORT_FAILED = "Report failed";
const AI_NOT_CONFIGURED = "AI review is not configured";
const AI_UNAVAILABLE = "AI review unavailable";
const PERMANENT_ERRORS = new Set([PATCH_UNAVAILABLE, "Patch checksum mismatch", "Passing test results for this patch are unavailable"]);
const MAX_ATTEMPTS = 3;

export const reviewsJob: Job = {
  name: "submission-reviews", everyMs: 5_000,
  async run({ db, config, now, log }) {
    if (!config.testRunnerEnabled) return;
    await db.submissionReview.updateMany({ where: { status: "RUNNING", startedAt: { lt: new Date(now().getTime() - 10 * 60_000) } }, data: { status: "FAILED", error: WORKER_LOST, finishedAt: now() } });
    const review = await db.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM submission_reviews WHERE status = 'QUEUED' ORDER BY "createdAt" FOR UPDATE SKIP LOCKED LIMIT 1`;
      const start = { status: "RUNNING" as const, startedAt: now() };
      if (rows[0]) return tx.submissionReview.update({ where: { id: rows[0].id }, data: { ...start, attempts: { increment: 1 } } });

      const [candidate] = await tx.$queryRaw<Array<{ submissionId: string; patchSha256: string; reviewId: string | null; attempts: number | null; error: string | null }>>`
        SELECT run."submissionId", run."patchSha256", review.id AS "reviewId", review.attempts, review.error
        FROM test_runs AS run
        JOIN submissions AS submission ON submission.id = run."submissionId" AND submission."issueId" = run."issueId"
        JOIN issues AS issue ON issue.id = run."issueId" AND issue.status IN ('IN_PROGRESS', 'DISPUTED')
        LEFT JOIN source_snapshots AS source ON source."issueId" = run."issueId" AND source."storagePath" IS NOT NULL
        JOIN LATERAL (
          SELECT attachment.sha256
          FROM attachments AS attachment
          WHERE attachment."issueId" = submission."issueId"
            AND attachment."uploaderId" = submission."developerId"
            AND attachment.purpose = 'DELIVERY' AND attachment.status = 'ATTACHED'
            AND attachment."fileName" ~* '[.](patch|diff)$'
            AND submission.manifest->'attachments' @> jsonb_build_array(jsonb_build_object('key', attachment."fileUrl", 'sha256', attachment.sha256))
          ORDER BY attachment.id
          LIMIT 1
        ) AS patch ON patch.sha256 = run."patchSha256"
        LEFT JOIN submission_reviews AS review ON review."submissionId" = run."submissionId" AND review."patchSha256" = run."patchSha256"
        WHERE run.kind = 'SUBMISSION' AND run.status = 'PASSED' AND run."createdAt" > ${new Date(now().getTime() - 24 * 3_600_000)} AND submission.status <> 'SUPERSEDED'
          AND (review.id IS NULL OR (review.status = 'FAILED' AND review.attempts < ${MAX_ATTEMPTS} AND (
            (review.error = ${PATCH_UNAVAILABLE} AND source."issueId" IS NOT NULL)
            OR review.error = ${WORKER_LOST}
            OR (review.error = ${REPORT_FAILED} AND review."finishedAt" < ${new Date(now().getTime() - 60_000)})
          )))
        ORDER BY run."createdAt", run.id
        LIMIT 1
        FOR UPDATE OF submission SKIP LOCKED
      `;
      if (!candidate) return null;
      const { submissionId, patchSha256, reviewId, attempts, error } = candidate;
      const claimed = reviewId
        ? await tx.submissionReview.updateMany({
            where: { id: reviewId, status: "FAILED", error, attempts: attempts ?? 0 },
            data: { ...start, attempts: { increment: 1 }, finishedAt: null, error: null },
          })
        : await tx.submissionReview.createMany({ data: [{ submissionId, patchSha256, ...start, attempts: 1 }], skipDuplicates: true });
      return claimed.count ? tx.submissionReview.findUnique({ where: { submissionId_patchSha256: { submissionId, patchSha256 } } }) : null;
    });
    if (!review) return;
    const claimed = { id: review.id, status: "RUNNING" as const, attempts: review.attempts };
    try {
      const submission = await db.submission.findUniqueOrThrow({ where: { id: review.submissionId } });
      const source = await db.sourceSnapshot.findUnique({ where: { issueId: submission.issueId } });
      const attachment = await submissionPatch(db, submission);
      if (!source?.storagePath || !attachment || attachment.sha256 !== review.patchSha256) throw new Error(PATCH_UNAVAILABLE);
      const bytes = await readAttachment(attachment.fileUrl);
      if (createHash("sha256").update(bytes).digest("hex") !== review.patchSha256) throw new Error("Patch checksum mismatch");
      const patch = Buffer.from(bytes).toString("utf8");
      const run = await passingRun(db, review);
      if (!run) throw new Error("Passing test results for this patch are unavailable");
      const flags = new Set(Array.isArray(run.flags) ? run.flags.filter((flag): flag is string => typeof flag === "string") : []);
      const cases = await db.testCase.findMany({ where: { issueId: submission.issueId, isApproved: true, testCode: { not: null } } });
      if (testBundleSha256(cases) === run.bundleSha256 && cases.some((item) => item.testCode && item.testFilePath && !usesStrictHelper(item.testCode, item.testFilePath))) flags.add("LOOSE_COMPARISON");
      const reviewFlags = [...flags];
      const lint = await lintPatch({ snapshotPath: source.storagePath, patch }).catch((error: unknown) => {
        log.warn({ reviewId: review.id, error: scanAndMask(String(error instanceof Error ? error.message : error)).content.slice(0, 500) }, "Lint unavailable");
        return null;
      });
      const ai = await evaluateWithAi({ submissionId: review.submissionId, patch, flags: reviewFlags, lint }, { db, run });
      const aiError = !ai?.error ? null : ai.error === AI_NOT_CONFIGURED ? AI_NOT_CONFIGURED : AI_UNAVAILABLE;
      if (aiError === AI_UNAVAILABLE) log.warn({ reviewId: review.id, error: ai?.error }, "AI review unavailable");
      await db.submissionReview.updateMany({ where: claimed, data: { status: "DONE", ...(lint ? { lint } : {}), flags: reviewFlags, ...(ai?.ai ? { ai: ai.ai as Prisma.InputJsonValue } : {}), aiModel: ai?.aiModel ?? null, aiProvider: ai?.aiProvider ?? null, error: aiError, finishedAt: now() } });
    } catch (error) {
      const message = scanAndMask(String(error instanceof Error ? error.message : error)).content.slice(0, 500);
      const failed = await db.submissionReview.updateMany({ where: claimed, data: { status: "FAILED", error: error instanceof Error && PERMANENT_ERRORS.has(error.message) ? error.message : REPORT_FAILED, finishedAt: now() } });
      if (failed.count) log.warn({ reviewId: review.id, error: message }, "Acceptance report failed");
    }
  },
};
