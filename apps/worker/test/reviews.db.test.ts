import { afterAll, afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { PrismaClient, prisma } from "@bloody-roar/database";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { testBundleSha256 } from "@bloody-roar/shared/test-runner";
import * as sandbox from "../src/runner/sandbox";
import * as storage from "../src/storage";
import { command } from "../src/runner/command";
import { testRunsJob } from "../src/jobs/test-runs";
import { reviewsJob } from "../src/jobs/reviews";
import type { JobContext } from "../src/runtime/scheduler";

describe.skipIf(!process.env.TEST_DATABASE_URL)("acceptance report", () => {
  let tokenId = "", userId = "", issueId = "", submissionId = "", bundleSha256 = "", root = "", patchSha256 = "";
  let sandboxRun: ReturnType<typeof spyOn<typeof sandbox, "runInSandbox">>;
  let readPatch: ReturnType<typeof spyOn<typeof storage, "readAttachment">>;
  const now = new Date();
  const context = () => ({ db: prisma, config: { testRunnerEnabled: true }, now: () => now, log: { warn() {}, info() {}, error() {} } } as unknown as JobContext);

  beforeEach(async () => {
    sandboxRun = spyOn(sandbox, "runInSandbox");
    readPatch = spyOn(storage, "readAttachment");
    sandboxRun.mockResolvedValue({ status: "passed", results: [], log: "ok" } as never);
    root = await mkdtemp(path.join(tmpdir(), "br-review-"));
    const source = path.join(root, "source"), snapshotPath = path.join(root, "source.tar.gz");
    await mkdir(source);
    await writeFile(path.join(source, "a.py"), "import json\nimport sys\nprint(sys.argv)\n");
    await writeFile(path.join(source, "a.ts"), 'import { join } from "node:path";\nexport const value = 1;\n');
    await command(["tar", "czf", snapshotPath, "-C", source, "."], root);
    const sha = createHash("sha256").update(await Bun.file(snapshotPath).bytes()).digest("hex");
    userId = (await prisma.user.create({ data: { walletAddress: randomUUID() } })).id;
    tokenId = (await prisma.token.create({ data: { name: "Rev", symbol: "REV", address: randomUUID(), chainId: 31337, decimals: 6 } })).id;
    issueId = (await prisma.issue.create({ data: { title: "Review", description: "test", clientId: userId, developerId: userId, category: "BUG_FIX", bountyAmount: 1, tokenId, status: "IN_PROGRESS" } })).id;
    await prisma.sourceSnapshot.create({ data: { issueId, status: "READY", securityStatus: "PASSED", contentHash: "b".repeat(64), securityReport: { version: "a".repeat(64), contentHash: "b".repeat(64), complete: true, findings: [], engines: { gitleaks: "fixture", clamav: "fixture" }, issues: [], scanMs: 1 }, framework: "PYTEST", storagePath: snapshotPath, sha256: sha } });
    const locked = await prisma.testCase.create({ data: { issueId, title: "locked", description: "test", given: "base", when: "patch", then: "pass", isApproved: true, testFilePath: "__bloodyroar__/locked.test.py", testCode: "locked test" } });
    bundleSha256 = testBundleSha256([locked]);
    submissionId = (await prisma.submission.create({ data: { issueId, developerId: userId, status: "DRAFT" } })).id;
    const bytes = Buffer.from("diff --git a/a.py b/a.py\n--- a/a.py\n+++ b/a.py\n@@ -1,3 +1,4 @@\n import json\n import sys\n+import os\n print(sys.argv)\ndiff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1,2 +1,3 @@\n import { join } from \"node:path\";\n+import { readFile } from \"node:fs\";\n export const value = 1;\n");
    patchSha256 = createHash("sha256").update(bytes).digest("hex");
    const fileUrl = "/api/uploads?key=review/delivery.patch";
    readPatch.mockResolvedValue(bytes);
    await prisma.attachment.create({ data: { issueId, uploaderId: userId, purpose: "DELIVERY", status: "ATTACHED", fileName: "delivery.patch", fileUrl, fileSize: bytes.length, fileMime: "text/plain", sha256: patchSha256 } });
    await prisma.submission.update({ where: { id: submissionId }, data: { manifest: { attachments: [{ key: fileUrl, sha256: patchSha256 }] } } });
  });
  afterEach(async () => {
    sandboxRun.mockRestore();
    readPatch.mockRestore();
    await prisma.issue.delete({ where: { id: issueId } });
    await prisma.token.delete({ where: { id: tokenId } });
    await prisma.user.delete({ where: { id: userId } });
    await rm(root, { recursive: true, force: true });
  });
  afterAll(async () => { await prisma.$disconnect(); });

  const queueRun = () => prisma.testRun.create({ data: { issueId, submissionId, kind: "SUBMISSION", bundleSha256, patchSha256 } });

  test("a passing draft run queues one report per patch, even when tests run again", async () => {
    await queueRun();
    await testRunsJob.run(context());
    await queueRun();
    await testRunsJob.run(context());
    expect(await prisma.testRun.count({ where: { submissionId, status: "PASSED" } })).toBe(2);
    expect(await prisma.submissionReview.findMany({ where: { submissionId } })).toMatchObject([{ patchSha256, status: "QUEUED" }]);
  });

  test("a failed acceptance report insert preserves the passing run", async () => {
    assertTestDatabase(process.env.DATABASE_URL);
    const run = await queueRun();
    const constraint = `br_review_${submissionId}`;
    await prisma.$executeRawUnsafe(`ALTER TABLE submission_reviews ADD CONSTRAINT "${constraint}" CHECK ("submissionId" <> '${submissionId}') NOT VALID`);
    try {
      await testRunsJob.run(context());
      expect(await prisma.testRun.findUniqueOrThrow({ where: { id: run.id } })).toMatchObject({ status: "PASSED" });
      expect(await prisma.submissionReview.count({ where: { submissionId } })).toBe(0);
    } finally {
      await prisma.$executeRawUnsafe(`ALTER TABLE submission_reviews DROP CONSTRAINT "${constraint}"`);
    }
    await reviewsJob.run(context());
    expect(await prisma.submissionReview.findFirst({ where: { submissionId } })).toMatchObject({ patchSha256, attempts: 1, ...(process.env.DOCKER_TESTS ? { status: "DONE" } : {}) });
  });

  test.each(["COMPLETED", "CANCELLED"] as const)("backfill skips a passing run on a %s bounty", async (status) => {
    await prisma.testRun.create({ data: { issueId, submissionId, kind: "SUBMISSION", bundleSha256, patchSha256, status: "PASSED", createdAt: now } });
    await prisma.issue.update({ where: { id: issueId }, data: { status } });
    await reviewsJob.run(context());
    expect(await prisma.submissionReview.count({ where: { submissionId } })).toBe(0);
  });

  test("backfill skips a passing run older than a day and picks a recent one", async () => {
    await prisma.testRun.create({ data: { issueId, submissionId, kind: "SUBMISSION", bundleSha256, patchSha256, status: "PASSED", createdAt: new Date(now.getTime() - 25 * 3_600_000) } });
    await reviewsJob.run(context());
    expect(await prisma.submissionReview.count({ where: { submissionId } })).toBe(0);
    await prisma.testRun.create({ data: { issueId, submissionId, kind: "SUBMISSION", bundleSha256, patchSha256, status: "PASSED", createdAt: new Date(now.getTime() - 23 * 3_600_000) } });
    await reviewsJob.run(context());
    expect(await prisma.submissionReview.count({ where: { submissionId } })).toBe(1);
  });

  test("a failing run queues no report", async () => {
    sandboxRun.mockResolvedValue({ status: "failed", results: [], log: "no" } as never);
    await queueRun();
    await testRunsJob.run(context());
    await reviewsJob.run(context());
    expect(await prisma.submissionReview.count({ where: { submissionId } })).toBe(0);
  });

  test.skipIf(!process.env.DOCKER_TESTS)("the review job stores the added-line lint finding, flags and an unavailable AI section", async () => {
    await queueRun();
    await testRunsJob.run(context());
    await reviewsJob.run(context());
    const review = await prisma.submissionReview.findFirstOrThrow({ where: { submissionId } });
    expect(review.lint).toMatchObject({ tool: "biome+ruff", findings: [{ file: "a.ts", line: 2, rule: "lint/correctness/noUnusedImports" }, { file: "a.py", line: 3, rule: "F401" }] });
    expect(review).toMatchObject({ status: "DONE", attempts: 1, flags: ["LOOSE_COMPARISON"], ai: null, finishedAt: now });
  }, 180_000);

  test.skipIf(!process.env.DOCKER_TESTS)("the review keeps flags and AI results on the same passing run when a newer one finishes", async () => {
    const datasourceUrl = process.env.DATABASE_URL;
    assertTestDatabase(datasourceUrl);
    const db = new PrismaClient({ datasourceUrl });
    const previousBaseUrl = process.env.AI_BASE_URL, previousModel = process.env.AI_MODEL_REVIEW;
    const criterion = await prisma.testCase.findFirstOrThrow({ where: { issueId } });
    const prompts: string[] = [];
    const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
      prompts.push(await request.text());
      const content = JSON.stringify({ criteria: [{ id: criterion.id, verdict: "met", evidence: [] }], risks: [], summary: "Review complete" });
      return Response.json({ model: "review-model", choices: [{ finish_reason: "stop", message: { content } }] });
    } });
    try {
      process.env.AI_BASE_URL = `http://127.0.0.1:${server.port}`;
      process.env.AI_MODEL_REVIEW = "review-model";
      await prisma.testRun.create({ data: { issueId, submissionId, kind: "SUBMISSION", bundleSha256, patchSha256, status: "PASSED",
        flags: ["FORCED_EXIT"], results: [{ note: "original passing result" }], createdAt: new Date(now.getTime() - 1),
      } });
      await prisma.submissionReview.create({ data: { submissionId, patchSha256 } });
      let wroteNewRun = false;
      db.$use(async (params, next) => {
        const result = await next(params);
        if (params.model === "TestRun" && params.action === "findFirst" && !wroteNewRun) {
          wroteNewRun = true;
          await prisma.testRun.create({ data: { issueId, submissionId, kind: "SUBMISSION", bundleSha256, patchSha256, status: "PASSED",
            flags: ["MODULE_TABLE"], results: [{ note: "newer passing result" }], createdAt: now,
          } });
        }
        return result;
      });
      await reviewsJob.run({ ...context(), db });
      expect(await prisma.submissionReview.findFirstOrThrow({ where: { submissionId } })).toMatchObject({ status: "DONE", flags: ["FORCED_EXIT", "LOOSE_COMPARISON"] });
      expect(prompts.join("\n")).toContain("original passing result");
      expect(prompts.join("\n")).not.toContain("newer passing result");
    } finally {
      if (previousBaseUrl === undefined) delete process.env.AI_BASE_URL;
      else process.env.AI_BASE_URL = previousBaseUrl;
      if (previousModel === undefined) delete process.env.AI_MODEL_REVIEW;
      else process.env.AI_MODEL_REVIEW = previousModel;
      server.stop(true);
      await db.$disconnect();
    }
  }, 180_000);

  test("a lint failure still finishes the report with flags and lint unavailable", async () => {
    await queueRun();
    await testRunsJob.run(context());
    const source = await prisma.sourceSnapshot.findUniqueOrThrow({ where: { issueId } });
    await writeFile(source.storagePath!, "not an archive");
    await reviewsJob.run(context());
    expect(await prisma.submissionReview.findFirstOrThrow({ where: { submissionId } })).toMatchObject({ status: "DONE", lint: null, flags: ["LOOSE_COMPARISON"], ai: null, error: "AI review is not configured" });
  });

  test("a reaped attempt cannot overwrite the retried result", async () => {
    await queueRun();
    await testRunsJob.run(context());
    readPatch.mockImplementationOnce(async () => {
      const later = new Date(now.getTime() + 11 * 60_000);
      await reviewsJob.run({ ...context(), now: () => later });
      throw new Error("late read failure");
    });
    await reviewsJob.run(context());
    expect(await prisma.submissionReview.findFirst({ where: { submissionId } })).toMatchObject({ status: "DONE", attempts: 2 });
  });

  test("a passing patch can be reviewed after being selected again", async () => {
    await queueRun();
    await testRunsJob.run(context());
    const submission = await prisma.submission.findUniqueOrThrow({ where: { id: submissionId } });
    const previous = await prisma.submissionReview.findFirstOrThrow({ where: { submissionId } });
    await prisma.submission.update({ where: { id: submissionId }, data: { manifest: { attachments: [] } } });
    await reviewsJob.run(context());
    expect(await prisma.submissionReview.findUnique({ where: { id: previous.id } })).toMatchObject({ status: "FAILED", attempts: 1 });
    await prisma.submission.update({ where: { id: submissionId }, data: { manifest: submission.manifest as object } });
    await reviewsJob.run(context());
    expect(await prisma.submissionReview.findMany({ where: { submissionId } })).toMatchObject([{ id: previous.id, attempts: 2, status: "DONE" }]);
  });

  test("a report whose patch changed ends FAILED and never touches the test run", async () => {
    await prisma.submissionReview.create({ data: { submissionId, patchSha256: "0".repeat(64) } });
    const run = await prisma.testRun.create({ data: { issueId, submissionId, kind: "SUBMISSION", bundleSha256, patchSha256, status: "PASSED" } });
    await reviewsJob.run(context());
    expect(await prisma.submissionReview.findFirstOrThrow({ where: { submissionId } })).toMatchObject({ status: "FAILED", error: "Patch or source not available" });
    expect(await prisma.testRun.findUniqueOrThrow({ where: { id: run.id } })).toMatchObject({ status: "PASSED" });
  });

  test("a report reaped as worker lost is retried and finishes", async () => {
    await queueRun();
    await testRunsJob.run(context());
    const review = await prisma.submissionReview.findFirstOrThrow({ where: { submissionId } });
    await prisma.submissionReview.update({ where: { id: review.id }, data: { status: "RUNNING", attempts: 1, startedAt: new Date(now.getTime() - 11 * 60_000) } });
    await reviewsJob.run(context());
    expect(await prisma.submissionReview.findUniqueOrThrow({ where: { id: review.id } })).toMatchObject({ status: "DONE", attempts: 2, error: "AI review is not configured" });
  });

  test("a transient failure stops being retried after three attempts", async () => {
    await queueRun();
    await testRunsJob.run(context());
    const review = await prisma.submissionReview.findFirstOrThrow({ where: { submissionId } });
    await prisma.submissionReview.update({ where: { id: review.id }, data: { status: "FAILED", attempts: 3, error: "worker lost", finishedAt: now } });
    await reviewsJob.run(context());
    expect(await prisma.submissionReview.findUniqueOrThrow({ where: { id: review.id } })).toMatchObject({ status: "FAILED", attempts: 3, error: "worker lost" });
  });

  test("an unexpected failure waits a minute before it is retried", async () => {
    await queueRun();
    await testRunsJob.run(context());
    const review = await prisma.submissionReview.findFirstOrThrow({ where: { submissionId } });
    await prisma.submissionReview.update({ where: { id: review.id }, data: { status: "FAILED", attempts: 1, error: "Report failed", finishedAt: now } });
    await reviewsJob.run(context());
    expect(await prisma.submissionReview.findUniqueOrThrow({ where: { id: review.id } })).toMatchObject({ status: "FAILED", attempts: 1 });
    const later = new Date(now.getTime() + 2 * 60_000);
    await reviewsJob.run({ ...context(), now: () => later });
    expect(await prisma.submissionReview.findUniqueOrThrow({ where: { id: review.id } })).toMatchObject({ status: "DONE", attempts: 2 });
  });

  test("a missing patch stops being retried after three attempts", async () => {
    await queueRun();
    await testRunsJob.run(context());
    const review = await prisma.submissionReview.findFirstOrThrow({ where: { submissionId } });
    await prisma.submissionReview.update({ where: { id: review.id }, data: { status: "FAILED", attempts: 3, error: "Patch or source not available", finishedAt: now } });
    await reviewsJob.run(context());
    expect(await prisma.submissionReview.findUniqueOrThrow({ where: { id: review.id } })).toMatchObject({ status: "FAILED", attempts: 3 });
  });

  test("a permanent failure is not retried", async () => {
    await queueRun();
    await testRunsJob.run(context());
    const review = await prisma.submissionReview.findFirstOrThrow({ where: { submissionId } });
    await prisma.submissionReview.update({ where: { id: review.id }, data: { status: "FAILED", attempts: 1, error: "Patch checksum mismatch", finishedAt: now } });
    await reviewsJob.run(context());
    expect(await prisma.submissionReview.findUniqueOrThrow({ where: { id: review.id } })).toMatchObject({ status: "FAILED", attempts: 1, error: "Patch checksum mismatch" });
  });

  test("a transient failure is not retried once the bounty is no longer active", async () => {
    await queueRun();
    await testRunsJob.run(context());
    const review = await prisma.submissionReview.findFirstOrThrow({ where: { submissionId } });
    await prisma.submissionReview.update({ where: { id: review.id }, data: { status: "FAILED", attempts: 1, error: "worker lost", finishedAt: now } });
    await prisma.issue.update({ where: { id: issueId }, data: { status: "CANCELLED" } });
    await reviewsJob.run(context());
    expect(await prisma.submissionReview.findUniqueOrThrow({ where: { id: review.id } })).toMatchObject({ status: "FAILED", attempts: 1 });
  });

  test("an unexpected error stores a generic message without host paths", async () => {
    await queueRun();
    await testRunsJob.run(context());
    readPatch.mockRejectedValueOnce(new Error("ENOENT: no such file /data/snapshots/secret/patch"));
    await reviewsJob.run(context());
    expect(await prisma.submissionReview.findFirstOrThrow({ where: { submissionId } })).toMatchObject({ status: "FAILED", error: "Report failed" });
  });
});
