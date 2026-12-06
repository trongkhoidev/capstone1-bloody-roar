import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createNotificationIdempotent, validBugProbes, Prisma, type TestGenStatus } from "@bloody-roar/database";
import { completeAI, type AIMessage } from "@bloody-roar/shared/ai/model-router";
import { scanAndMask } from "@bloody-roar/shared/ai/scanner";
import { readArchiveFile } from "@bloody-roar/shared/source-archive";
import { classifyFailure } from "@bloody-roar/shared/test-verdict";
import {
  StoredBugBrief, generateCallTest, checkCallBrief, type BugBriefV2, GeneratedTests, GENERATE_MESSAGE, LITERAL_ERROR, REPAIR_MESSAGE, briefHash, buildMessages, buildRepoContext,
  instantiate, isLiteral, literalMatches, parseAIJson, receivedFromMessage, savedTemplate, rebuildBudgetTest, staticCheck, testContentHash, type EvidenceRound, type GeneratedTest,
} from "@bloody-roar/shared/testgen";
import { notifyNotificationCreated } from "../indexer/notify";
import { dependencyCacheDir, runInSandbox } from "../runner/sandbox";
import type { Job, JobContext } from "../runtime/scheduler";

class Cancelled extends Error {}
class BudgetExceeded extends Error {}
class NotReverifiable extends Error {}

type Failure = { exampleId: string; kind: string; log: string };
type NeedsInfo = { exampleId: string; received: string; clientActual: string };
type Progress = { id: string; status: "checking" | "verified" | "needs_info" | "dropped"; reason?: string; detail?: string };

const mask = (text: string) => scanAndMask(text).content;

function parseOutput(text: string) {
  return GeneratedTests.parse(parseAIJson(text));
}

export async function runTestGeneration({ db, config, now, log }: JobContext, complete = completeAI) {
  if (!config.testRunnerEnabled) return;
  await db.testGenRun.updateMany({
    where: { status: "RUNNING", startedAt: { lt: new Date(now().getTime() - 25 * 60_000) } },
    data: { status: "FAILED", error: "worker lost", candidates: Prisma.DbNull, finishedAt: now() },
  });
  const run = await db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM test_gen_runs WHERE status = 'QUEUED' ORDER BY "createdAt", id FOR UPDATE SKIP LOCKED LIMIT 1`;
    return rows[0] ? tx.testGenRun.update({ where: { id: rows[0].id }, data: { status: "RUNNING", stage: "GENERATING", startedAt: now() } }) : null;
  });
  if (!run) return;

  const deadline = now().getTime() + 20 * 60_000;
  const live = { id: run.id, status: "RUNNING" as const };
  const budget = { calls: 0, sandboxRuns: 0, promptTokens: 0, cacheHitTokens: 0, completionTokens: 0 };
  const examples = new Map<string, Progress>();
  const needsInfo: NeedsInfo[] = [];
  const verified = new Map<string, { test: GeneratedTest; observed: string; evidence: string; first: EvidenceRound; confirmation?: EvidenceRound }>();
  let confirmed: BugBriefV2 | undefined;
  const caseIds = new Map<string, string>();
  const versions = async (tx: Prisma.TransactionClient = db) => JSON.stringify(await tx.testCase.findMany({
    where: { issueId: run.issueId, source: "AI", isApproved: false }, orderBy: { id: "asc" }, select: { id: true, updatedAt: true },
  }));
  const startingVersions = await versions();
  let terminalError: string | null = null;
  const target = run.reverifyCaseId ? await db.testCase.findFirst({ where: { id: run.reverifyCaseId, issueId: run.issueId, source: "AI", isApproved: false, generationRunId: { not: null } } }) : null;

  const ensureCurrent = async (tx: Prisma.TransactionClient = db) => {
    const current = await tx.testGenRun.findUnique({ where: { id: run.id }, select: { status: true } });
    if (current?.status !== "RUNNING") throw new Cancelled();
    const issue = await tx.issue.findUnique({ where: { id: run.issueId }, include: { sourceSnapshot: true } });
    const source = issue?.sourceSnapshot;
    if (issue?.status !== "OPEN" || issue.category !== "BUG_FIX" || issue.clientId !== run.createdById ||
        issue.briefHash !== run.briefHash || source?.status !== "READY" || source.sha256 !== run.sourceSha256 ||
        !source.storagePath || !source.framework) throw new Cancelled();
    if (confirmed && !await validBugProbes(tx, issue.id, issue.clientId, source, confirmed.examples)) throw new Cancelled();
    return { issue, source, storagePath: source.storagePath, framework: source.framework };
  };
  const retainedPaths = async (tx: Prisma.TransactionClient = db) => new Set(
    (await tx.testCase.findMany({
      where: {
        issueId: run.issueId, testCode: { not: null },
        OR: [{ isApproved: true }, { source: { not: "AI" } }, { source: null }],
      },
      select: { testFilePath: true },
    })).map(({ testFilePath }) => testFilePath),
  );
  const save = async (data: Prisma.TestGenRunUpdateManyMutationInput = {}) => {
    const changed = await db.testGenRun.updateMany({ where: live, data: {
      ...budget, examples: [...examples.values()], needsInfo, ...data,
    } });
    if (!changed.count) throw new Cancelled();
  };
  const expired = () => now().getTime() >= deadline;
  const exhausted = () => expired() || budget.promptTokens - budget.cacheHitTokens > 60_000 || budget.completionTokens > 20_000;

  try {
    const { issue, source, storagePath, framework } = await ensureCurrent();
    const brief = StoredBugBrief.parse(issue.brief);
    if ("version" in brief) {
      confirmed = brief;
      if (!await validBugProbes(db, issue.id, issue.clientId, source, brief.examples) || checkCallBrief(brief, { fileTree: source.fileTree, framework }).errors.length) throw new Cancelled();
    }
    if (briefHash(brief) !== run.briefHash) throw new Cancelled();
    const rebuilt = target && rebuildBudgetTest(target, issue);
    if (run.reverifyCaseId && !rebuilt) throw new NotReverifiable();
    for (const { id } of brief.examples) {
      if (target && id !== target.criterionRef) continue;
      examples.set(id, { id, status: "checking" });
      caseIds.set(id, target?.id ?? randomUUID());
    }
    if (createHash("sha256").update(await readFile(storagePath)).digest("hex") !== run.sourceSha256) throw new Error("Source checksum mismatch");
    let prefix: AIMessage[] = [];
    if (!("version" in brief) && !target) {
      const focus = await Promise.all(brief.focusFiles.map(async (file) => {
        const content = await readArchiveFile(storagePath, file, 20_480);
        return { path: file, content: content.includes("\0") ? "" : content };
      }));
      const context = buildRepoContext({ fileTree: source.fileTree, skeleton: source.skeleton, focus });
      prefix = buildMessages({ context, brief, framework });
      await save({ contextSha256: createHash("sha256").update(prefix[1]!.content).digest("hex") });
    }

    const history: AIMessage[] = [{ role: "user", content: mask(GENERATE_MESSAGE) }];
    const ask = async (maxTokens: number) => {
      const messages = [...prefix, ...history];
      const promptUpperBound = messages.reduce((size, message) => size + Buffer.byteLength(message.content) + 16, 0);
      try {
        const result = await complete({
          task: "TESTGEN", issueId: run.issueId, runId: run.id, jsonMode: true, thinking: "off",
          messages, maxTokens, timeoutMs: Math.min(120_000, Math.max(1, deadline - now().getTime())),
        }, {
          beforeRequest: async () => {
            await ensureCurrent();
            if (exhausted() || budget.calls >= 4 || budget.completionTokens >= 20_000 || budget.promptTokens - budget.cacheHitTokens >= 60_000) throw new BudgetExceeded();
            budget.calls++;
            return Math.min(maxTokens, 20_000 - budget.completionTokens);
          },
          onUsage: ({ promptTokens, cacheHitTokens, completionTokens }, requestedTokens) => {
            const used = promptTokens ?? promptUpperBound;
            budget.promptTokens += used;
            budget.cacheHitTokens += Math.min(used, cacheHitTokens ?? 0);
            budget.completionTokens += completionTokens ?? requestedTokens;
          },
        });
        if (exhausted()) throw new BudgetExceeded();
        return result.text;
      } finally {
        await save();
      }
    };

    const sandbox = async (tests: GeneratedTest[]) => {
      await ensureCurrent();
      if (expired() || budget.sandboxRuns >= 4) throw new BudgetExceeded();
      budget.sandboxRuns++;
      await save();
      const result = await runInSandbox({
        snapshotPath: storagePath, framework, installCommand: source.installCommand ?? "", deadlineMs: deadline,
        cacheDir: dependencyCacheDir(config.snapshotDir, run.sourceSha256, framework),
        files: tests.flatMap((test) => [instantiate(test, "obs"), instantiate(test, "fin", caseIds.get(test.exampleId))]),
      });
      if (expired()) throw new BudgetExceeded();
      return result;
    };
    const judge = (result: Awaited<ReturnType<typeof sandbox>>, test: GeneratedTest) => {
      const obs = result.results.find((item) => item.testCaseId === `obs-${test.exampleId}`);
      const fin = result.results.find((item) => item.testCaseId === caseIds.get(test.exampleId));
      const kind = (variant: typeof obs) => result.status === "timeout" ? "TIMEOUT" : classifyFailure(variant?.message);
      const received = receivedFromMessage(fin?.message ?? "");
      const finKind = fin?.assertion ? "ASSERTION" : kind(fin) === "ASSERTION" ? "RUNTIME_ERROR" : kind(fin);
      const mismatch = !confirmed && isLiteral(received, framework) && !literalMatches(received, test.actualLiteral, framework);
      const guard = confirmed?.examples.find(e => e.id === test.exampleId)?.kind === "guard";
      const round: EvidenceRound | undefined = obs?.status === "passed" &&
        (guard ? fin?.status === "passed" : fin?.status === "failed" && finKind === "ASSERTION" && !mismatch)
        ? { nonce: result.nonce, obs: "passed", fin: guard ? "passed" : "assertion_failed" } : undefined;
      return { obs, fin, obsKind: kind(obs), finKind, mismatch, round };
    };

    const verify = async (output: ReturnType<typeof parseOutput>, ids: string[]) => {
      const tests: GeneratedTest[] = [];
      const failures: Failure[] = [];
      const paths = await retainedPaths();
      for (const { test } of verified.values()) {
        paths.add(instantiate(test, "obs").path);
        paths.add(test.testFilePath);
      }
      for (const id of ids) {
        const example = brief.examples.find((item) => item.id === id)!;
        const cases = output.cases.filter((test) => test.exampleId === id);
        const skipped = output.skipped.find((item) => item.exampleId === id);
        if (!cases.length && skipped) {
          examples.set(id, { id, status: "dropped", reason: "UNSUPPORTED: " + mask(skipped.reason) });
          continue;
        }
        const test = cases[0];
        const issues = test && cases.length === 1 ? confirmed ? [] : staticCheck(test, framework, source.fileTree) : ["Expected one test for this example"];
        if (!confirmed && test && (!literalMatches(test.actualLiteral, example.actual, framework) || !literalMatches(test.expectedLiteral, example.expected, framework))) issues.push("Test literals do not match the example");
        if (test && [instantiate(test, "obs").path, test.testFilePath].some((file) => paths.has(file))) issues.push("Test path is already in use");
        if (!test || issues.length) {
          log.warn({ runId: run.id, exampleId: id, issues, testCode: mask(test?.testCode ?? "").slice(0, 2000) }, "Generated test failed the static check");
          failures.push({ exampleId: id, kind: issues.length === 1 && issues[0] === LITERAL_ERROR ? "STATIC_LITERAL" : "STATIC", log: mask(issues.join("\n")).slice(0, 4000) });
          continue;
        }
        paths.add(test.testFilePath);
        paths.add(instantiate(test, "obs").path);
        tests.push(test);
      }
      await save({ candidates: tests });
      if (!tests.length) return failures;

      const result = await sandbox(tests);
      for (const test of tests) {
        const id = test.exampleId;
        const example = brief.examples.find((item) => item.id === id)!;
        const { obs, fin, obsKind, finKind, mismatch, round } = judge(result, test);
        if (round) {
          verified.set(id, { test, observed: example.actual, evidence: confirmed ? example.actual : mask(receivedFromMessage(fin?.message ?? "")), first: round });
        } else if (obs?.status === "failed" && obsKind === "ASSERTION") {
          examples.set(id, { id, status: "needs_info" });
          needsInfo.push({ exampleId: id, received: mask(receivedFromMessage(obs.message ?? "")), clientActual: example.actual });
        } else {
          const failed = obs?.status === "passed" ? fin : obs;
          const kind = obs?.status === "passed" ? fin?.status === "passed" ? "FIN_PASSED" : mismatch && finKind === "ASSERTION" ? "EVIDENCE_MISMATCH" : finKind : obsKind;
          failures.push({ exampleId: id, kind, log: mask((failed?.message ?? "") + "\n" + result.log.slice(-2000)).slice(0, 4000) });
        }
      }
      await save({ candidates: [...verified.values()].map(({ test }) => test) });
      return failures;
    };

    let response: string;
    let output: ReturnType<typeof parseOutput>;
    const saved = confirmed ? [] : (await db.testCase.findMany({ where: { issueId: run.issueId, source: "AI", isApproved: false }, select: { validation: true } }))
      .flatMap(({ validation }) => {
        const parsed = savedTemplate.safeParse(validation);
        return parsed.success && parsed.data.briefHash === run.briefHash && parsed.data.sourceSha256 === run.sourceSha256 && examples.has(parsed.data.template.exampleId) ? [parsed.data.template] : [];
      });
    if (rebuilt) {
      output = { cases: [rebuilt], skipped: [] };
    } else if (confirmed) {
      output = { cases: confirmed.examples.map(e => generateCallTest(e, framework, source.fileTree)), skipped: [] };
    } else if (saved.length === examples.size) {
      output = { cases: saved, skipped: [] };
    } else {
      response = await ask(6000);
      try {
        output = parseOutput(response);
      } catch (error) {
        log.warn({ runId: run.id, response: mask(response).slice(0, 4000) }, "Test generation reply was not valid JSON");
        history.push({ role: "assistant", content: mask(response) }, {
          role: "user", content: mask(`Your json did not match the schema: ${String(error).slice(0, 1000)}. Return the full json again.`),
        });
        response = await ask(6000);
        output = parseOutput(response);
      }
      output = { ...output, cases: [...saved, ...output.cases.filter((test) => !saved.some((kept) => kept.exampleId === test.exampleId))] };
    }
    await save({ stage: "RUNNING_BASE" });
    let failures = await verify(output, [...examples.keys()]);
    let last = output;
    if (!output.cases.length && output.skipped.length) {
      terminalError = "NO_SUPPORTED_EXAMPLES";
    } else if (!confirmed && !target) {
      for (let round = 1; round <= 2 && failures.length; round++) {
        if (verified.size && (budget.sandboxRuns >= 3 || deadline - now().getTime() < 120_000 || exhausted() || budget.calls >= 4)) break;
        await save({ stage: "REPAIRING", repairAttempt: round });
        history.push({ role: "assistant", content: JSON.stringify(last, (_key, value: unknown) => typeof value === "string" ? mask(value) : value) }, { role: "user", content: mask(REPAIR_MESSAGE + JSON.stringify(failures)) });
        try {
          response = await ask(4000);
        } catch (error) {
          if (error instanceof BudgetExceeded && verified.size) break;
          throw error;
        }
        let repaired: ReturnType<typeof parseOutput>;
        try {
          repaired = parseOutput(response);
        } catch {
          log.warn({ runId: run.id, response: mask(response).slice(0, 4000) }, "Test generation reply was not valid JSON");
          for (const { exampleId: id } of failures) examples.set(id, { id, status: "dropped", reason: "INVALID_JSON" });
          failures = [];
          break;
        }
        last = repaired;
        failures = await verify(repaired, failures.map(({ exampleId }) => exampleId));
      }
    }
    for (const { exampleId: id, kind, log: failureLog } of failures) {
      const lines = failureLog.split("\n").map((line) => line.trim()).filter(Boolean);
      const detail = (lines.find((line) => line.startsWith("Dependency install failed")) ?? lines.find((line) => /\b\w*(?:Error|Exception)\b/.test(line)) ?? lines[0] ?? (kind === "FIN_PASSED" ? "The expected value already passes on the base snapshot." : undefined))?.slice(0, 300);
      examples.set(id, { id, status: "dropped", reason: kind, ...(detail && { detail }) });
    }

    if (verified.size) {
      await save({ stage: "RERUNNING" });
      const rerun = await sandbox([...verified.values()].map(({ test }) => test));
      for (const [id, verifiedCase] of verified) {
        const { round } = judge(rerun, verifiedCase.test);
        if (round) {
          verifiedCase.confirmation = round;
          examples.set(id, { id, status: "verified" });
        }
        else {
          verified.delete(id);
          examples.set(id, { id, status: "dropped", reason: "FLAKY" });
        }
      }
    }
  } catch (error) {
    if (error instanceof Cancelled) {
      await db.testGenRun.updateMany({ where: live, data: { status: "CANCELLED", ...budget, candidates: Prisma.DbNull, finishedAt: now() } });
      return;
    }
    if (!(error instanceof BudgetExceeded) && !(error instanceof NotReverifiable)) log.warn({ runId: run.id, error: mask(error instanceof Error ? error.message : String(error)).slice(0, 4000) }, "Test generation failed");
    terminalError = error instanceof NotReverifiable ? "REVERIFY_FAILED" : error instanceof BudgetExceeded ? "BUDGET" : "GENERATION_FAILED";
    if (terminalError !== "BUDGET") verified.clear();
  }

  try {
    const status = await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM issues WHERE id = ${run.issueId} FOR UPDATE`;
      await ensureCurrent(tx);
      if (await tx.fundingReservation.findFirst({ where: { issueId: run.issueId, status: { in: ["AWAITING_FUNDING", "FUNDED"] } }, select: { id: true } })) throw new Cancelled();
      if (verified.size) {
        if (await versions(tx) !== startingVersions) throw new Cancelled();
        const used = await retainedPaths(tx);
        for (const [id, { test }] of verified) {
          if (!used.has(test.testFilePath)) continue;
          verified.delete(id);
          examples.set(id, { id, status: "dropped", reason: "TEST_PATH_IN_USE" });
        }
      }
      const bugs = [...verified.entries()].filter(([id, value]) => value.confirmation && confirmed?.examples.find((e) => e.id === id)?.kind !== "guard").length;
      const stable = target && [...verified.values()].find(({ confirmation }) => confirmation);
      const status: TestGenStatus = target ? stable ? "DONE" : "FAILED" : bugs ? "DONE" : terminalError ? "FAILED" : needsInfo.length ? "NEEDS_INFO" : "FAILED";
      if (target) terminalError = stable ? null : "REVERIFY_FAILED";
      for (const [id, example] of examples) {
        if (example.status === "checking" || (example.status === "verified" && !verified.has(id))) {
          examples.set(id, { id, status: "dropped", reason: terminalError ?? "NO_VERIFIED_TESTS" });
        }
      }
      if (target && stable) {
        const changed = await tx.testCase.updateMany({ where: { id: target.id, isApproved: false, testCode: target.testCode, updatedAt: target.updatedAt }, data: {
          validation: { ...(target.validation as Prisma.JsonObject), first: stable.first, confirmation: stable.confirmation, rerun: "stable" },
        } });
        if (!changed.count) throw new Cancelled();
      } else if (verified.size && !target) {
        await tx.testCase.deleteMany({ where: { issueId: run.issueId, source: "AI", isApproved: false } });
        for (const { test, observed, evidence, first, confirmation } of verified.values()) {
          const id = caseIds.get(test.exampleId)!;
          const example = confirmed?.examples.find(e => e.id === test.exampleId);
          const guard = example?.kind === "guard";
          const { code: testCode } = instantiate(test, "fin", id);
          await tx.testCase.create({ data: {
            id, testCode,
            issueId: run.issueId, title: test.title, description: test.then, given: test.given, when: test.when, then: test.then,
            testFilePath: test.testFilePath, source: "AI", expectBaseFail: !guard, baseStatus: guard ? "passed" : "failed", baseFailureKind: guard ? null : "ASSERTION",
            generationRunId: run.id, criterionRef: test.exampleId, validation: {
              version: 1, ...(example ? { templateVersion: "call-v2", kind: example.kind, call: example.call, probeId: example.probeId } : { templateVersion: "legacy-generated-v1", kind: "bug", template: test }), runId: run.id, caseId: id, exampleId: test.exampleId,
              sourceSha256: run.sourceSha256, briefHash: run.briefHash, testFilePath: test.testFilePath, testSha256: testContentHash(testCode),
              observed, evidence, first, ...(confirmation && { confirmation }), rerun: confirmation ? "stable" : "budget",
            },
          } });
        }
      }
      const changed = await tx.testGenRun.updateMany({ where: live, data: {
        ...budget, status, examples: [...examples.values()], needsInfo, candidates: Prisma.DbNull,
        error: status === "FAILED" ? terminalError ?? "NO_VERIFIED_TESTS" : null, finishedAt: now(),
      } });
      if (!changed.count) throw new Cancelled();
      return status;
    });
    if (!target && (status === "DONE" || status === "NEEDS_INFO")) {
      await db.$transaction(async (tx) => {
        const title = status === "DONE" ? "AI tests ready" : "AI needs more info";
        const notification = await createNotificationIdempotent(tx, {
          userId: run.createdById, type: "TEST_RUN_FINISHED", title, body: title, link: `/issues/${run.issueId}`,
          dedupeKey: `testgen:${run.id}`, data: { issueId: run.issueId, testGenRunId: run.id },
        });
        if (notification) await notifyNotificationCreated(tx, { userId: run.createdById, id: notification.id });
      }).catch(() => log.warn({ runId: run.id }, "Could not notify the test generation owner"));
    }
  } catch (error) {
    if (!(error instanceof Cancelled)) log.warn({ runId: run.id, error: mask(String(error)).slice(0, 4000) }, "Test generation failed");
    await db.testGenRun.updateMany({ where: live, data: {
      ...budget, status: error instanceof Cancelled ? "CANCELLED" : "FAILED",
      error: error instanceof Cancelled ? null : "GENERATION_FAILED", candidates: Prisma.DbNull, finishedAt: now(),
    } });
  }
}

export const testgenJob: Job = { name: "testgen", everyMs: 5_000, run: runTestGeneration };
