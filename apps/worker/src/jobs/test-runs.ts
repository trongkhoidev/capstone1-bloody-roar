import { observeSourceSecurity } from "../runner/source-security";
import { sourceReleased } from "@bloody-roar/shared/source-security";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { createNotificationIdempotent, TEST_PROGRESS_CHANNEL } from "@bloody-roar/database";
import { executableCases, submissionPatch, testBundleSha256 } from "@bloody-roar/shared/test-runner";
import { scanAndMask } from "@bloody-roar/shared/ai/scanner";
import { classifyFailure, passedEnough } from "@bloody-roar/shared/test-verdict";
import { usesStrictHelper } from "@bloody-roar/shared/testgen";
import { patchLines, scanPatch } from "@bloody-roar/shared/patch-scan";
import { sensitiveSourceFile } from "@bloody-roar/shared/source-privacy";
import { readAttachment } from "../storage";
import { type LiveCase, dependencyCacheDir, runInSandbox } from "../runner/sandbox";
import { notifyNotificationCreated } from "../indexer/notify";
import type { Job } from "../runtime/scheduler";

const testRunBody: Record<string, string> = {
  passed: "All automated checks passed.",
  failed: "Some automated checks failed. Open the bounty to see which ones.",
  error: "The automated checks could not run. Open the bounty to see the log.",
  timeout: "The automated checks took too long and were stopped.",
};

export const testRunsJob: Job = {
  name: "test-runs", everyMs: 1_000,
  async run({ db, config, now, log }) {
    if (!config.testRunnerEnabled) return;
    // Allow the five-minute install and ten-minute test timeout, plus five minutes for recovery.
    await db.testRun.updateMany({ where: { status: "RUNNING", startedAt: { lt: new Date(now().getTime() - 20 * 60_000) } }, data: { status: "ERROR", log: "worker lost", finishedAt: now() } });
    const run = await db.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM test_runs WHERE status = 'QUEUED' ORDER BY "createdAt" FOR UPDATE SKIP LOCKED LIMIT 1`;
      return rows[0] ? tx.testRun.update({ where: { id: rows[0].id }, data: { status: "RUNNING", startedAt: now() } }) : null;
    });
    if (!run) return;
    const payload = JSON.stringify({ issueId: run.issueId, runId: run.id });
    const temp = await mkdtemp(path.join(tmpdir(), "br-patch-"));
    try {
      const source = await db.sourceSnapshot.findUnique({ where: { issueId: run.issueId }, include: { issue: { select: { clientId: true } } } });
      const cases = await executableCases(db, run.issueId, run.kind === "SUBMISSION");
      if (!source?.storagePath || !source.framework || source.status !== "READY" || !sourceReleased(source)) throw new Error("Source is not ready");
      if (!cases.length || testBundleSha256(cases) !== run.bundleSha256) throw new Error("Criteria changed");
      if (createHash("sha256").update(await readFile(source.storagePath)).digest("hex") !== source.sha256) throw new Error("Source checksum mismatch");
      let patchPath: string | undefined, flags: string[] = [];
      if (run.kind === "SUBMISSION") {
        const submission = await db.submission.findUnique({ where: { id: run.submissionId ?? "" } });
        if (!submission || submission.status !== "DRAFT" || submission.issueId !== run.issueId) throw new Error("Draft changed");
        const patch = await submissionPatch(db, submission);
        if (!patch || patch.sha256 !== run.patchSha256) throw new Error("No patch file");
        const bytes = await readAttachment(patch.fileUrl);
        if (createHash("sha256").update(bytes).digest("hex") !== run.patchSha256) throw new Error("Patch checksum mismatch");
        const lines = patchLines(Buffer.from(bytes).toString("utf8"));
        if (lines.some((line) => line && /^(?:GIT binary patch|Binary files .* differ)$/.test(line))) throw new Error("PATCH_CONTAINS_BINARY");
        const additions = lines
          .filter((line): line is string => !!line?.startsWith("+")).map((line) => line.slice(1))
          .filter((line) => sensitiveSourceFile("", line) && /["'][\w+/=-]{16,}["']|[:=]\s*[\w+/=-]{16,}\s*$/.test(line));
        if (additions.length) {
          log.warn({ runId: run.id, code: "PATCH_CONTAINS_SECRET", pattern: "source-privacy:credential-assignment" }, "patch rejected");
          throw new Error("PATCH_CONTAINS_SECRET source-privacy:credential-assignment");
        }
        const scan = scanPatch(Buffer.from(bytes).toString("utf8"));
        if (scan.blocked) {
          log.warn({ runId: run.id, code: "PATCH_TOUCHES_RUNNER" }, "patch rejected");
          throw new Error("PATCH_TOUCHES_RUNNER");
        }
        flags = scan.flags;
        if (cases.some((item) => item.testCode && item.testFilePath && !usesStrictHelper(item.testCode, item.testFilePath))) flags.push("LOOSE_COMPARISON");
        patchPath = path.join(temp, "submission.patch"); await writeFile(patchPath, bytes);
      }
      const casesById = new Map<string, LiveCase>(cases.map(c => [c.id, { testCaseId: c.id, status: "pending" }]));
      let phase = "Preparing source";
      let writes = Promise.resolve();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const publish = () => {
        timer = undefined;
        const results = { phase, cases: [...casesById.values()] };
        writes = writes.then(() => db.$transaction(async tx => {
          const changed = await tx.testRun.updateMany({ where: { id: run.id, status: "RUNNING" }, data: { results } });
          if (changed.count) await tx.$executeRaw`SELECT pg_notify(${TEST_PROGRESS_CHANNEL}, ${payload})`;
        })).catch(() => { log.warn({ runId: run.id }, "Could not publish test progress"); });
      };
      const result = await runInSandbox({
        onPhase(next) {
          clearTimeout(timer);
          phase = next;
          publish();
        },
        onCase(item) {
          casesById.set(item.testCaseId, item);
          timer ??= setTimeout(publish, 100);
        },
        onSecurityReport: observeSourceSecurity(db, source),
        snapshotPath: source.storagePath, scanOwner: source.issue.clientId,
        ...(patchPath && { patchPath }),
        ...(config.snapshotDir && { cacheDir: dependencyCacheDir(config.snapshotDir, source.sha256!, source.framework) }),
        files: cases.map(c => ({ id: c.id, path: c.testFilePath ?? "", code: c.testCode! })),
        framework: source.framework,
        installCommand: source.installCommand ?? "",
      });
      clearTimeout(timer);
      await writes;
      log.info({ runId: run.id, cache: result.cache, timings: result.timings, queueMs: run.startedAt!.getTime() - run.createdAt.getTime() }, "Checks completed");
      const results = result.status === "timeout" || result.status === "error"
        ? { phase, cases: [...casesById.values()].filter(c => c.status !== "running" && c.status !== "pending") }
        : result.results;
      const completed = await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM issues WHERE id = ${run.issueId} FOR UPDATE`;
        const currentSource = await tx.sourceSnapshot.findUnique({ where: { issueId: run.issueId } });
        const currentCases = await executableCases(tx, run.issueId, run.kind === "SUBMISSION");
        if (currentSource?.sha256 !== source.sha256 || testBundleSha256(currentCases) !== run.bundleSha256) throw new Error("Criteria or source changed");
        const changed = await tx.testRun.updateMany({ where: { id: run.id, status: "RUNNING" }, data: { status: result.status.toUpperCase() as "PASSED" | "FAILED" | "ERROR" | "TIMEOUT", results, flags, log: result.log, finishedAt: now() } });
        if (!changed.count) return false;
        await tx.$executeRaw`SELECT pg_notify(${TEST_PROGRESS_CHANNEL}, ${payload})`;
        if (run.kind === "BASE_CHECK") {
          for (const item of cases) {
            const verdict = result.results.find((r) => r.testCaseId === item.id);
            const status = result.status === "error" || result.status === "timeout" ? null : verdict?.status ?? null;
            await tx.testCase.update({ where: { id: item.id }, data: {
              baseStatus: status,
              baseFailureKind: status === "failed" ? classifyFailure(verdict?.message) : null,
            } });
          }
        }
        const issue = await tx.issue.findUniqueOrThrow({ where: { id: run.issueId }, select: { clientId: true, developerId: true } });
        const userId = run.kind === "BASE_CHECK" ? issue.clientId : issue.developerId;
        if (userId) {
          const notification = await createNotificationIdempotent(tx, { userId, type: "TEST_RUN_FINISHED", title: run.kind === "SUBMISSION" ? "Checks finished on the submitted work" : "Checks finished on the source code", body: testRunBody[result.status] ?? "The automated checks finished.", link: `/issues/${run.issueId}`, dedupeKey: `test-run:${run.id}`, data: { issueId: run.issueId, testRunId: run.id } });
          if (notification) await notifyNotificationCreated(tx, { userId, id: notification.id });
        }
        return true;
      });
      if (completed && run.kind === "SUBMISSION" && (result.status === "passed" || (result.status === "failed" && passedEnough(cases.map(({ id }) => id), result.results))) && run.submissionId && run.patchSha256) {
        const { submissionId, patchSha256 } = run;
        await db.$transaction(async (tx) => {
          const submission = await tx.submission.findUnique({ where: { id: submissionId } });
          if (submission?.status !== "DRAFT" || (await submissionPatch(tx, submission))?.sha256 !== patchSha256) return;
          await tx.submissionReview.createMany({ data: [{ submissionId, patchSha256 }], skipDuplicates: true });
        }).catch((error: unknown) => {
          log.warn({ runId: run.id, error: scanAndMask(String(error)).content.slice(0, 500) }, "Acceptance report could not be queued");
        });
      }
    } catch (error) {
      const message = String(error instanceof Error ? error.message : error);
      const known = /^(?:Source is not ready|Criteria changed|Source checksum mismatch|Draft changed|No patch file|Patch checksum mismatch|Criteria or source changed|PATCH_CONTAINS_SECRET [\w:-]+|PATCH_TOUCHES_RUNNER|PATCH_CONTAINS_BINARY)$/.test(message);
      if (!known) log.warn({ runId: run.id, error: scanAndMask(message).content.slice(0, 4000) }, "Test run failed");
      await db.testRun.updateMany({ where: { id: run.id, status: "RUNNING" }, data: { status: "ERROR", log: known ? message : "The test run could not finish. Try again.", finishedAt: now() } });
    } finally { await rm(temp, { recursive: true, force: true }); }
  },
};
