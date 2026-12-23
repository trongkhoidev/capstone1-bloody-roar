import { observeSourceSecurity } from "../runner/source-security";
import { sourceReleased } from "@bloody-roar/shared/source-security";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createNotificationIdempotent, probeCallHash, probeScope, validBugProbes, Prisma, type TestGenStatus } from "@bloody-roar/database";
import { AIRequestTimeout, completeAI, demoTokenBoost, type AIMessage } from "@bloody-roar/shared/ai/model-router";
import { scanAndMask } from "@bloody-roar/shared/ai/scanner";
import { readArchiveFile } from "@bloody-roar/shared/source-archive";
import { classifyFailure } from "@bloody-roar/shared/test-verdict";
import {
  StoredBugBrief, generateCallTest, checkCallBrief, type BugBriefV2, parseGeneratedTests, GENERATE_MESSAGE, LITERAL_ERROR, REPAIR_MESSAGE, briefHash, buildMessages, buildRepoContext,
  instantiate, isLiteral, literalMatches, receivedFromMessage, savedTemplate, rebuildBudgetTest, staticCheck, testContentHash, type EvidenceRound, type GeneratedTest,
  importedFiles, sourceFilePaths, CoveragePlan, DerivedExample, PLAN_BATCH, PLAN_MESSAGE, buildPlanMessages, canonicalLiteral, canonicalTarget, testApprovalEligible, parseCoveragePlan, planCallTest, planReadList, planTexts, planContentHash, reviewPlan, literalTypesDiffer, sameValue, type Decision, type PlanCandidate,
} from "@bloody-roar/shared/testgen";
import { measureCall } from "./bug-probes";
import { notifyNotificationCreated } from "../indexer/notify";
import { dependencyCacheDir, runInSandbox } from "../runner/sandbox";
import type { Job, JobContext } from "../runtime/scheduler";

class Cancelled extends Error {}
class BudgetExceeded extends Error {}
class NotReverifiable extends Error {}

type Failure = { exampleId: string; kind: string; log: string };
type NeedsInfo = { exampleId: string; received: string; clientActual: string };
type Progress = { id: string; status: "checking" | "verified" | "needs_info" | "dropped" | "unconfirmed" | "not_run"; reason?: string; detail?: string; plan?: string };

const mask = (text: string) => scanAndMask(text).content;

export function testGenerationLimits(startedAt: Date, planned: boolean) {
  const boosted = demoTokenBoost(startedAt.getTime());
  const input = boosted ? 160_000 : 60_000;
  if (planned) {
    const output = boosted ? 48_000 : 20_000;
    return { input, output, repair: output, total: 2 * output };
  }
  const multiplier = boosted ? 3 : 1;
  return { input, output: 6000 * multiplier, repair: 4000 * multiplier, total: 20_000 * multiplier };
}

type Output = { cases: GeneratedTest[]; skipped: { exampleId: string; reason: string }[]; failures?: { exampleId?: string; kind: string; log: string }[] };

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
  let startingVersions = await versions();
  let terminalError: string | null = null;
  let sandboxCap = 4;
  const derived = new Map<string, DerivedExample>();
  const published = new Set<string>();
  let publishedBugs = 0;
  let planId: string | null = null;
  let planSha256: string | null = null;
  let finalSelection: string[] | null = null;
  const metas = new Map<string, { candidate: PlanCandidate; decision: Decision }>();
  const kindOf = (id: string) => (derived.get(id) ?? confirmed?.examples.find((e) => e.id === id))?.kind;
  const target = run.reverifyCaseId ? await db.testCase.findFirst({ where: { id: run.reverifyCaseId, issueId: run.issueId, source: "AI", isApproved: false, generationRunId: { not: null } } }) : null;

  const ensureCurrent = async (tx: Prisma.TransactionClient = db) => {
    const current = await tx.testGenRun.findUnique({ where: { id: run.id }, select: { status: true } });
    if (current?.status !== "RUNNING") throw new Cancelled();
    const issue = await tx.issue.findUnique({ where: { id: run.issueId }, include: { sourceSnapshot: true, testPlan: true } });
    const source = issue?.sourceSnapshot;
    if (issue?.status !== "OPEN" || issue.category !== "BUG_FIX" || issue.clientId !== run.createdById ||
        issue.briefHash !== run.briefHash || source?.status !== "READY" || !sourceReleased(source) || source.sha256 !== run.sourceSha256 ||
        !source.storagePath || !source.framework) throw new Cancelled();
    if (confirmed && !await validBugProbes(tx, issue.id, issue.clientId, source, [...confirmed.examples, ...derived.values()])) throw new Cancelled();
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
  const guardWrite = async (tx: Prisma.TransactionClient) => {
    if (await versions(tx) !== startingVersions) throw new Cancelled();
    const used = await retainedPaths(tx);
    for (const [id, { test }] of verified) {
      if (!used.has(test.testFilePath)) continue;
      verified.delete(id);
      examples.set(id, { id, status: "dropped", reason: "TEST_PATH_IN_USE" });
    }
  };
  const writeCases = async (tx: Prisma.TransactionClient) => {
    if (!verified.size) return;
    const fresh = (validation: unknown) => {
      const saved = (validation && typeof validation === "object" ? validation : {}) as { briefHash?: string; sourceSha256?: string; planId?: string };
      return saved.briefHash === run.briefHash && saved.sourceSha256 === run.sourceSha256 && (!planId || !saved.planId || saved.planId === planId);
    };
    const drafts = await tx.testCase.findMany({ where: { issueId: run.issueId, source: "AI", isApproved: false }, select: { id: true, criterionRef: true, validation: true } });
    const replaced = drafts.filter((draft) => verified.has(draft.criterionRef ?? "") || !fresh(draft.validation)).map(({ id }) => id);
    await tx.testCase.deleteMany({ where: { id: { in: replaced }, issueId: run.issueId, source: "AI", isApproved: false } });
    for (const { test, observed, evidence, first, confirmation } of verified.values()) {
      const id = caseIds.get(test.exampleId)!;
      const example = derived.get(test.exampleId) ?? confirmed?.examples.find((e) => e.id === test.exampleId);
      const meta = metas.get(test.exampleId);
      const guard = example?.kind === "guard";
      const { code: testCode } = instantiate(test, "fin", id);
      const source = meta ? { candidate: meta.candidate, source: meta.candidate.expectedSource } : null;
      await tx.testCase.create({ data: {
        id, testCode,
        issueId: run.issueId, title: test.title, description: meta?.candidate.why ?? meta?.candidate.reason ?? test.then, given: test.given, when: test.when, then: test.then,
        testFilePath: test.testFilePath, source: "AI", expectBaseFail: !guard, baseStatus: guard ? "passed" : "failed", baseFailureKind: guard ? null : "ASSERTION",
        generationRunId: run.id, criterionRef: test.exampleId, validation: {
          version: 1,
          ...(meta && example ? {
            templateVersion: "plan-v1", kind: example.kind, call: example.call, probeId: example.probeId, example, planId, planSha256,
            plan: {
              obligation: meta.candidate.obligation, partition: meta.candidate.partition, technique: meta.candidate.technique, condition: meta.candidate.condition,
              observable: meta.candidate.observable, hypothesis: meta.candidate.hypothesis, reason: meta.candidate.why ?? meta.candidate.reason ?? test.then, seed: meta.candidate.seed, criterion: meta.candidate.criterion,
              boundary: meta.candidate.boundary, provenance: meta.decision.provenance, basis: meta.decision.basis, where: meta.decision.where, derivation: meta.decision.basis === "derived" ? meta.decision.detail : undefined,
              expectedSource: source!.source.type, quote: source!.source.type === "rule" ? source!.source.quote : undefined,
            },
          } : example ? { templateVersion: "call-v2", kind: example.kind, call: example.call, probeId: example.probeId } : { templateVersion: "legacy-generated-v1", kind: "bug", template: test }),
          runId: run.id, caseId: id, exampleId: test.exampleId,
          sourceSha256: run.sourceSha256, briefHash: run.briefHash, testFilePath: test.testFilePath, testSha256: testContentHash(testCode),
          observed, evidence, first, ...(confirmation && { confirmation }), rerun: confirmation ? "stable" : "budget",
        },
      } });
      published.add(test.exampleId);
      if (!guard && confirmation) publishedBugs++;
    }
    verified.clear();
    startingVersions = await versions(tx);
  };
  const shown = () => [...examples.values()].map((item) => planId && item.id.startsWith("SC-") ? { ...item, plan: planId } : item);
  const save = async (data: Prisma.TestGenRunUpdateManyMutationInput = {}) => {
    const changed = await db.testGenRun.updateMany({ where: live, data: {
      ...budget, examples: shown(), needsInfo, ...data,
    } });
    if (!changed.count) throw new Cancelled();
  };
  const expired = () => now().getTime() >= deadline;

  try {
    const { issue, source, storagePath, framework } = await ensureCurrent();
    const brief = StoredBugBrief.parse(issue.brief);
    if ("version" in brief) {
      confirmed = brief;
      if (!await validBugProbes(db, issue.id, issue.clientId, source, brief.examples) || checkCallBrief(brief, { fileTree: source.fileTree, framework }).errors.length) throw new Cancelled();
    }
    if (briefHash(brief) !== run.briefHash) throw new Cancelled();
    const rebuilt = target && rebuildBudgetTest(target, issue);
    const planned = confirmed !== undefined && !target && run.coverage;
    const limits = testGenerationLimits(run.startedAt ?? now(), planned);
    const outputLimit = limits.total;
    const exhausted = () => expired() || budget.promptTokens - budget.cacheHitTokens > limits.input || budget.completionTokens > outputLimit;
    if (run.reverifyCaseId && !rebuilt) throw new NotReverifiable();
    const approved = planned ? new Set((await db.testCase.findMany({ where: { issueId: run.issueId, source: "AI", isApproved: true }, select: { criterionRef: true } })).map(({ criterionRef }) => criterionRef)) : new Set();
    for (const { id } of brief.examples) {
      if ((target && id !== target.criterionRef) || approved.has(id)) continue;
      examples.set(id, { id, status: "checking" });
      caseIds.set(id, target?.id ?? randomUUID());
    }
    if (target && rebuilt && !brief.examples.some((item) => item.id === target.criterionRef)) {
      const stored = DerivedExample.parse((target.validation as { example: unknown }).example);
      const plan = CoveragePlan.parse(issue.testPlan!.plan);
      const review = reviewPlan({ plan, brief: confirmed!, framework, fileTree: source.fileTree, texts: planTexts(confirmed!, issue.description), confirmations: issue.testPlan!.confirmations as Record<string, string> });
      const candidate = plan.candidates.find(item => item.id === stored.id);
      const decision = review.decisions.find(item => item.id === stored.id);
      if (!candidate || decision?.status !== "eligible" || decision.expected !== stored.expected) throw new NotReverifiable();
      planId = issue.testPlan!.id;
      planSha256 = planContentHash(plan);
      metas.set(stored.id, { candidate, decision });
      derived.set(stored.id, stored);
      examples.set(stored.id, { id: stored.id, status: "checking" });
      caseIds.set(stored.id, target.id);
    }
    const exampleOf = (id: string) => derived.get(id) ?? brief.examples.find((item) => item.id === id)!;
    if (createHash("sha256").update(await readFile(storagePath)).digest("hex") !== run.sourceSha256) throw new Error("Source checksum mismatch");
    let prefix: AIMessage[] = [];
    if (!("version" in brief) && !target) {
      const focus = await Promise.all(brief.focusFiles.map(async (file) => {
        const content = sourceFilePaths(source.fileTree).includes(file) ? await readArchiveFile(storagePath, file, 1_048_576) : "";
        return { path: file, content: content.includes("\0") ? "" : content };
      }));
      const context = buildRepoContext({ fileTree: source.fileTree, skeleton: source.skeleton, focus, hints: [issue.description, ...brief.steps, ...brief.examples.map(item => item.input)] });
      prefix = buildMessages({ context, brief, framework });
      await save({ contextSha256: createHash("sha256").update(prefix[1]!.content).digest("hex") });
    }

    const history: AIMessage[] = [{ role: "user", content: mask(GENERATE_MESSAGE) }];
    let finishReason: string | null | undefined;
    const ask = async (maxTokens: number, planRepair = false) => {
      const messages = [...prefix, ...history];
      const promptUpperBound = messages.reduce((size, message) => size + Buffer.byteLength(message.content) + 16, 0);
      try {
        const result = await complete({
          task: "TESTGEN", issueId: run.issueId, runId: run.id, jsonMode: true, thinking: "off",
          messages, maxTokens, planRepair,
          timeoutMs: Math.min(planned ? 240_000 : 120_000, Math.max(1, deadline - now().getTime())),
        }, {
          beforeRequest: async () => {
            await ensureCurrent();
            if (exhausted() || budget.calls >= 4 || budget.completionTokens >= outputLimit || budget.promptTokens - budget.cacheHitTokens >= limits.input) throw new BudgetExceeded();
            budget.calls++;
            return Math.min(maxTokens, outputLimit - budget.completionTokens);
          },
          onUsage: ({ promptTokens, cacheHitTokens, completionTokens }, requestedTokens) => {
            const used = promptTokens ?? promptUpperBound;
            budget.promptTokens += used;
            budget.cacheHitTokens += Math.min(used, cacheHitTokens ?? 0);
            budget.completionTokens += completionTokens ?? requestedTokens;
          },
        });
        if (exhausted()) throw new BudgetExceeded();
        finishReason = result.finishReason;
        return result.text;
      } finally {
        await save();
      }
    };

    const sandbox = async (tests: GeneratedTest[]) => {
      await ensureCurrent();
      if (expired() || budget.sandboxRuns >= sandboxCap) throw new BudgetExceeded();
      budget.sandboxRuns++;
      await save();
      const result = await runInSandbox({
        onSecurityReport: observeSourceSecurity(db, source), snapshotPath: storagePath, framework, installCommand: source.installCommand ?? "", deadlineMs: deadline,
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
      const guard = kindOf(test.exampleId) === "guard";
      const round: EvidenceRound | undefined = obs?.status === "passed" &&
        (guard ? fin?.status === "passed" : fin?.status === "failed" && finKind === "ASSERTION" && !mismatch)
        ? { nonce: result.nonce, obs: "passed", fin: guard ? "passed" : "assertion_failed", cache: result.cache, timings: result.timings } : undefined;
      return { obs, fin, obsKind: kind(obs), finKind, mismatch, round };
    };

    const parseOutput = (text: string): Output => {
      const parsed = parseGeneratedTests(text, finishReason);
      if (parsed.failures.length) log.warn({ runId: run.id, finishReason, failures: parsed.failures.map(item => ({ ...item, log: mask(item.log) })), excerpt: mask(text).slice(-1000) }, "Generated candidates failed protocol validation");
      return parsed;
    };
    const verify = async (output: Output, ids: string[]) => {
      const tests: GeneratedTest[] = [];
      const failures: Failure[] = [];
      const paths = await retainedPaths();
      for (const { test } of verified.values()) {
        paths.add(instantiate(test, "obs").path);
        paths.add(test.testFilePath);
      }
      for (const id of ids) {
        const example = exampleOf(id);
        const invalid = output.failures?.filter(item => item.exampleId === id || !item.exampleId && !output.cases.some(test => test.exampleId === id)) ?? [];
        if (invalid.length) {
          failures.push({ exampleId: id, kind: invalid[0]!.kind, log: mask(invalid.map(item => item.log).join("\n")).slice(0, 4000) });
          continue;
        }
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
          log.warn({ runId: run.id, exampleId: id, issues, testCode: mask(test?.testCode ?? "").slice(0, 2000), actualLiteral: mask(test?.actualLiteral ?? ""), expectedLiteral: mask(test?.expectedLiteral ?? ""), exampleActual: mask(example.actual), exampleExpected: mask(example.expected) }, "Generated test failed the static check");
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
        const example = exampleOf(id);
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

    const publish = () => db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM issues WHERE id = ${run.issueId} FOR UPDATE`;
      await ensureCurrent(tx);
      if (await tx.fundingReservation.findFirst({ where: { issueId: run.issueId, status: { in: ["AWAITING_FUNDING", "FUNDED"] } }, select: { id: true } })) throw new Cancelled();
      if (verified.size) {
        await guardWrite(tx);
        await writeCases(tx);
      }
    });

    const settle = async (failures: Failure[]) => {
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
    };

    const obtainPlan = async () => {
      const usable = (row: { briefHash: string; sourceSha256: string; plan: unknown } | null) => {
        const parsed = row && row.briefHash === run.briefHash && row.sourceSha256 === run.sourceSha256 ? CoveragePlan.safeParse(row.plan) : null;
        return parsed?.success ? parsed.data : null;
      };
      const stored = await db.testPlan.findUnique({ where: { issueId: run.issueId } });
      const reused = usable(stored);
      if (stored && reused) return { id: stored.id, plan: reused, confirmations: stored.confirmations as Record<string, string> };
      const read = planReadList(confirmed!, source.fileTree, source.skeleton);
      const focus = await Promise.all(read.read.map(async (file) => {
        const content = sourceFilePaths(source.fileTree).includes(file) ? await readArchiveFile(storagePath, file, 1_048_576) .catch(() => "") : "";
        return { path: file, content: content.includes("\0") ? "" : content };
      }));
      const dependencies = [...new Set(focus.flatMap(file => importedFiles(file.path, file.content, sourceFilePaths(source.fileTree))))].filter(file => !focus.some(item => item.path === file));
      for (const file of dependencies.slice(0, 2)) {
        const content = sourceFilePaths(source.fileTree).includes(file) ? await readArchiveFile(storagePath, file, 1_048_576) .catch(() => "") : "";
        if (content && !content.includes("\0")) focus.push({ path: file, content });
      }
      prefix = buildPlanMessages({ context: buildRepoContext({ fileTree: source.fileTree, skeleton: source.skeleton, focus, hints: [issue.description, confirmed!.description, ...confirmed!.examples.map(item => JSON.stringify(item.call))] }), brief: confirmed!, issue: { title: issue.title, description: issue.description }, framework });
      history.splice(0, history.length, { role: "user", content: mask(PLAN_MESSAGE) });
      const response = await ask(limits.output).catch((error: unknown) => {
        if (!(error instanceof AIRequestTimeout)) throw error;
        return null;
      });
      let parsed = response === null
        ? { plan: null, errors: ["TIMEOUT: return a concise plan with the highest priority cases first"] }
        : parseCoveragePlan(response, finishReason);
      if (parsed.errors.length) {
        const kept = parsed.plan;
        const initialErrors = parsed.errors;
        log.warn({ runId: run.id, finishReason, errors: parsed.errors.map(mask) }, "Retrying coverage plan");
        if (response === null || finishReason === "length") {
          history[0]!.content += "\n" + parsed.errors[0];
        } else {
          history.push({ role: "assistant", content: mask(response) }, { role: "user", content: mask(`Repair these exact validation errors: ${parsed.errors.join("\n").slice(0, 4000)}. expected must be a STRING containing a source literal, never a JSON number or boolean. Return the full plan JSON again; preserve valid candidates and their obligations.`) });
        }
        try {
          const repaired = await ask(limits.repair, true);
          parsed = parseCoveragePlan(repaired, finishReason);
        } catch (error) {
          if (!kept || error instanceof Cancelled) throw error;
          parsed = { plan: null, errors: [error instanceof BudgetExceeded ? "REPAIR_BUDGET: original candidates retained" : "REPAIR_UNAVAILABLE: repair request failed; original candidates retained"] };
        }
        if (kept) {
          const obligations = [...kept.obligations, ...(parsed.plan?.obligations ?? []).filter(item => !kept.obligations.some(original => original.id === item.id))];
          const faults = [...kept.faults, ...(parsed.plan?.faults ?? []).filter(item => !kept.faults.some(original => original.id === item.id))];
          const added = (parsed.plan?.candidates ?? []).filter(candidate => !kept.candidates.some(item => item.id === candidate.id) && !(kept.rejectedCandidates ?? []).some(item => item.id === candidate.id && item.target && JSON.stringify(item.target) !== JSON.stringify(candidate.target)) && obligations.some(item => item.id === candidate.obligation) && (!candidate.fault || faults.some(item => item.id === candidate.fault)));
          const rejectedCandidates = [...(kept.rejectedCandidates ?? []).filter(item => !item.id || !added.some(candidate => candidate.id === item.id)), ...(parsed.plan?.rejectedCandidates ?? [])].filter((item, i, all) => all.findIndex(other => other.id === item.id && other.reason === item.reason) === i);
          const repairDiagnostics = [...(kept.repairDiagnostics ?? [])];
          if (parsed.errors.length) repairDiagnostics.push(`Repair: ${parsed.errors.length} validation failures. ${parsed.errors.join("; ")}`.slice(0, 1500));
          const gaps = [...kept.gaps, ...(parsed.plan?.gaps ?? [])].filter((gap, i, all) => all.findIndex(other => other.text === gap.text) === i);
          const merged = CoveragePlan.safeParse({
            ...kept, obligations, faults, rejectedCandidates, repairDiagnostics: repairDiagnostics.slice(0, 3),
            candidates: [...kept.candidates, ...added].slice(0, 60), gaps: gaps.slice(0, 3),
            questions: parsed.plan?.questions ?? kept.questions,
            cases: [...(kept.cases ?? []), ...(parsed.plan?.cases ?? []).filter(row => added.some(item => item.id === row.id))],
          });
          parsed.plan = merged.success ? merged.data : { ...kept, repairDiagnostics: ["Repair exceeded plan limits. Original valid candidates were retained."] };
        } else if (parsed.plan) {
          parsed.plan.repairDiagnostics = initialErrors.slice(0, 3);
        }
      }
      if (!parsed.plan) throw new Error(parsed.errors.join("; ").slice(0, 1500));
      let plan = parsed.plan;
      plan = CoveragePlan.parse(JSON.parse(mask(JSON.stringify({ ...plan, read: focus.filter(file => file.content).map(file => file.path), notRead: [...new Set([...read.notRead, ...dependencies.slice(2), ...plan.notRead])].filter(file => !focus.some(item => item.path === file && item.content)).slice(0, 20) }))));
      return db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM issues WHERE id = ${run.issueId} FOR UPDATE`;
        await ensureCurrent(tx);
        const current = await tx.testPlan.findUnique({ where: { issueId: run.issueId } });
        const winner = usable(current);
        if (current && winner) return { id: current.id, plan: winner, confirmations: current.confirmations as Record<string, string> };
        const data = { briefHash: run.briefHash, sourceSha256: run.sourceSha256, plan: plan as Prisma.InputJsonObject, confirmations: {} };
        await tx.testPlan.deleteMany({ where: { issueId: run.issueId } });
        const row = await tx.testPlan.create({ data: { issueId: run.issueId, ...data } });
        return { id: row.id, plan, confirmations: {} as Record<string, string> };
      });
    };

    const stableProbeErrors = ["IMPORT_PATH", "NEEDS_SETUP", "VALUE_UNSUPPORTED", "SENSITIVE_VALUE", "EXCEPTION", "VALUE_UNSUPPORTED: measurement", "SENSITIVE_VALUE: privacy", "EXCEPTION: measurement"];
    const measureDerived = async (candidate: PlanCandidate, decision: Decision) => {
      const drop = (reason: string, detail?: string) => {
        examples.set(candidate.id, { id: candidate.id, status: "dropped", reason, ...(detail && { detail }) });
        return null;
      };
      const call = canonicalTarget(candidate.target, framework, source.fileTree);
      const scope = probeScope(issue.id, issue.clientId, source);
      const callHash = probeCallHash(call);
      let probe = await db.bugProbe.findFirst({ where: { ...scope, callHash, OR: [{ status: "DONE" }, { status: "FAILED", error: { in: stableProbeErrors } }] }, orderBy: { createdAt: "desc" } });
      if (!probe) {
        await ensureCurrent();
        if (exhausted() || deadline - now().getTime() < 270_000 || budget.sandboxRuns >= sandboxCap) throw new BudgetExceeded();
        budget.sandboxRuns++;
        await save();
        const measured = await measureCall({ onSecurityReport: observeSourceSecurity(db, source), snapshotPath: storagePath, framework, fileTree: source.fileTree, call, cacheDir: dependencyCacheDir(config.snapshotDir, run.sourceSha256, framework) });
        probe = await db.bugProbe.create({ data: { ...scope, call, callHash, sandboxRuns: 1, ...("actual" in measured ? { status: "DONE", actual: measured.actual } : { status: "FAILED", error: measured.error }) } });
      }
      if (probe.status !== "DONE" || !probe.actual) {
        const [reason, ...detail] = (probe.error ?? "PROBE_FAILED").split(": ");
        return drop(reason!, detail.join(": ") || undefined);
      }
      if (literalTypesDiffer(probe.actual, decision.expected!, framework)) {
        examples.set(candidate.id, { id: candidate.id, status: "needs_info", reason: "ORACLE_TYPE_CONFIRMATION", detail: "Confirm these exact measured and expected types as an example in the bug brief; a plan value alone does not confirm the return contract" });
        needsInfo.push({ exampleId: candidate.id, received: mask(probe.actual), clientActual: decision.expected! });
        return null;
      }
      const same = sameValue(canonicalLiteral(probe.actual, framework), decision.expected!, framework);
      const kind = decision.basis === "client" ? (same ? "guard" : "bug") : candidate.kind;
      if (kind === "bug" && same) return drop("NOT_REPRODUCED", "The current code already returns the expected value");
      if (kind === "guard" && !same) {
        examples.set(candidate.id, { id: candidate.id, status: "needs_info", reason: "GUARD_DIFFERS" });
        needsInfo.push({ exampleId: candidate.id, received: mask(probe.actual), clientActual: decision.expected! });
        return null;
      }
      return DerivedExample.parse({ id: candidate.id, kind, call, probeId: probe.id, actualSource: "probe", actual: probe.actual, expected: decision.expected });
    };

    const runCoverage = async () => {
      const prepared = await obtainPlan().catch((error: unknown) => {
        if (error instanceof Cancelled) throw error;
        log.warn({ runId: run.id, error: mask(error instanceof Error ? error.message : String(error)).slice(0, 2000) }, "Coverage planning failed");
        examples.set("PLAN", { id: "PLAN", status: "dropped", reason: error instanceof BudgetExceeded ? "BUDGET" : "PLAN_FAILED" });
        return null;
      });
      if (!prepared) return;
      planId = prepared.id;
      planSha256 = planContentHash(prepared.plan);
      const review = reviewPlan({ plan: prepared.plan, brief: confirmed!, framework, fileTree: source.fileTree, texts: planTexts(confirmed!, issue.description), confirmations: prepared.confirmations });
      if (review.diagnostics?.length) log.warn({ runId: run.id, diagnostics: review.diagnostics.map(mask) }, "Coverage plan diagnostics");
      finalSelection = review.selected;
      const candidates = new Map(prepared.plan.candidates.map((item) => [item.id, item]));
      const existing = await db.testCase.findMany({ where: { issueId: run.issueId, source: "AI", criterionRef: { in: review.selected } } });
      const todo: string[] = [];
      for (const id of review.selected) {
        const row = existing.find((item) => item.criterionRef === id && testApprovalEligible(item, { ...issue, testPlan: { id: prepared.id, plan: prepared.plan } }) && (item.validation as { planId?: string; planSha256?: string }).planId === prepared.id && (item.validation as { planSha256?: string }).planSha256 === planSha256);
        if (row) {
          examples.set(id, { id, status: "verified" });
          published.add(id);
          if (row.expectBaseFail) publishedBugs++;
        } else {
          examples.set(id, { id, status: "not_run" });
          todo.push(id);
        }
      }
      sandboxCap = budget.sandboxRuns + todo.length + 2 * Math.ceil(todo.length / PLAN_BATCH);
      await save();
      for (let start = 0; start < todo.length; start += PLAN_BATCH) {
        await ensureCurrent();
        const cases: GeneratedTest[] = [];
        for (const id of todo.slice(start, start + PLAN_BATCH)) {
          const candidate = candidates.get(id)!;
          const decision = review.decisions.find((item) => item.id === id)!;
          const example = await measureDerived(candidate, decision);
          if (!example) continue;
          derived.set(id, example);
          metas.set(id, { candidate, decision });
          caseIds.set(id, randomUUID());
          const test = planCallTest(example, prepared.id, framework, source.fileTree);
          const purpose = candidate.why ?? candidate.partition;
          cases.push({ ...test, title: purpose ? `${id} ${purpose}`.slice(0, 160) : test.title, given: candidate.condition ?? test.given });
        }
        if (!cases.length) continue;
        for (const { exampleId } of cases) examples.set(exampleId, { id: exampleId, status: "checking" });
        await save({ stage: "RUNNING_BASE" });
        await settle(await verify({ cases, skipped: [] }, cases.map((item) => item.exampleId)));
        await publish();
      }
    };

    let response: string;
    let output: Output;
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
      response = await ask(limits.output);
      output = parseOutput(response);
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
          response = await ask(limits.repair);
        } catch (error) {
          if (error instanceof BudgetExceeded && verified.size) break;
          throw error;
        }
        const repaired = parseOutput(response);
        last = repaired;
        failures = await verify(repaired, failures.map(({ exampleId }) => exampleId));
        failures = failures.filter(failure => {
          if (!["INVALID_JSON", "INVALID_SCHEMA", "OUTPUT_TRUNCATED", "OUTPUT_INCOMPLETE"].includes(failure.kind)) return true;
          examples.set(failure.exampleId, { id: failure.exampleId, status: "dropped", reason: failure.kind });
          return false;
        });
      }
    }
    await settle(failures);
    if (planned) {
      await publish();
      await runCoverage();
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
      if (verified.size) await guardWrite(tx);
      const bugs = publishedBugs + [...verified.entries()].filter(([id, value]) => value.confirmation && kindOf(id) !== "guard").length;
      const stable = target && [...verified.values()].find(({ confirmation }) => confirmation);
      const status: TestGenStatus = target ? stable ? "DONE" : "FAILED" : bugs ? "DONE" : terminalError ? "FAILED" : needsInfo.length ? "NEEDS_INFO" : "FAILED";
      if (target) terminalError = stable ? null : "REVERIFY_FAILED";
      for (const [id, example] of examples) {
        if (example.status === "checking" || (example.status === "verified" && !verified.has(id) && !published.has(id))) {
          examples.set(id, { id, status: confirmed && verified.has(id) ? "unconfirmed" : "dropped", reason: terminalError ?? "NO_VERIFIED_TESTS" });
        }
      }
      if (target && stable) {
        const changed = await tx.testCase.updateMany({ where: { id: target.id, isApproved: false, testCode: target.testCode, updatedAt: target.updatedAt }, data: {
          validation: { ...(target.validation as Prisma.JsonObject), first: stable.first, confirmation: stable.confirmation, rerun: "stable" },
        } });
        if (!changed.count) throw new Cancelled();
      } else if (verified.size && !target) await writeCases(tx);
      if (!target && planId && finalSelection && !terminalError) {
        await tx.testCase.deleteMany({ where: { issueId: run.issueId, source: "AI", isApproved: false, criterionRef: { startsWith: "SC-", notIn: finalSelection }, validation: { path: ["planId"], equals: planId } } });
      }
      const changed = await tx.testGenRun.updateMany({ where: live, data: {
        ...budget, status, examples: shown(), needsInfo, candidates: Prisma.DbNull,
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
