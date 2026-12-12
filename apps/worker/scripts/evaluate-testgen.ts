import { createHash } from "node:crypto";
import path from "node:path";
import assert from "node:assert/strict";
import { ProbeTarget, generateCallTest, instantiate, literalType, literalTypesDiffer, sameValue, type TestgenFramework } from "@bloody-roar/shared/testgen";
import { classifyFailure } from "@bloody-roar/shared/test-verdict";
import { probeFailure } from "../src/jobs/bug-probes";
import { dependencyCacheDir, runInSandbox } from "../src/runner/sandbox";

export function oracleVerdict(suggested: unknown, gold: string | undefined, framework: TestgenFramework) {
  if (gold === undefined) return "unreviewed" as const;
  return typeof suggested === "string" && !literalTypesDiffer(suggested, gold, framework) && sameValue(suggested, gold, framework) ? "correct" as const : "incorrect" as const;
}

const variants = ["base", "correct", "wrong"] as const;
type Verdict = { cache?: string; timings?: Awaited<ReturnType<typeof runInSandbox>>["timings"]; status: string; stage?: string; detail?: string; archiveSha256?: string };
export function finalVerdict(results: Record<(typeof variants)[number], Verdict>) {
  return { correctAccepted: results.correct.status === "passed", discriminates: results.base.status === "assertion_failed" && results.correct.status === "passed" && results.wrong.status === "assertion_failed" };
}

export function evaluationSummary(cases: { id: string; probes: { correctAccepted: boolean; discriminates: boolean }[] }[]) {
  const probes = cases.flatMap((item) => item.probes);
  return { cases: cases.length, probes: probes.length, correctAcceptedCases: cases.filter((item) => item.probes.length > 0 && item.probes.every((probe) => probe.correctAccepted)).length, witnessAcceptedCases: cases.filter((item) => item.probes.some((probe) => probe.correctAccepted)).length, discriminatingCases: cases.filter((item) => item.probes.length > 0 && item.probes.every((probe) => probe.correctAccepted) && item.probes.some((probe) => probe.discriminates)).length, correctAcceptedProbes: probes.filter((probe) => probe.correctAccepted).length, discriminatingProbes: probes.filter((probe) => probe.discriminates).length };
}

type Analysis = { id: string; framework: TestgenFramework; rounds?: { calls?: unknown[]; failures?: unknown[]; reason?: string; error?: string }[] };
type Measurement = { id: string; probe: number; base?: string; correct?: string; wrong?: string };
const hash = (content: string | Uint8Array) => createHash("sha256").update(content).digest("hex");

export async function evaluateArtifacts(input: { analysisPath: string; measurementsPath: string; archiveDir: string; goldPath?: string }) {
  input = { ...input, archiveDir: path.resolve(input.archiveDir) };
  const analysisBytes = new Uint8Array(await Bun.file(input.analysisPath).arrayBuffer());
  const measurementBytes = new Uint8Array(await Bun.file(input.measurementsPath).arrayBuffer());
  const analyses = JSON.parse(new TextDecoder().decode(analysisBytes)) as Analysis[];
  assert(Array.isArray(analyses) && analyses.every((item) => /^[\w-]+$/.test(item.id) && ["VITEST", "PYTEST"].includes(item.framework)), "Invalid analysis artifact");
  const measured = JSON.parse(new TextDecoder().decode(measurementBytes)) as Measurement[];
  assert(Array.isArray(measured), "Invalid measurements artifact");
  const gold = input.goldPath ? await Bun.file(input.goldPath).json() as { version: number; cases: { id: string; sourceSha256: string; expectations: { target: unknown; expected: string; provenance: string }[] }[] } : null;
  assert(!gold || gold.version === 1 && Array.isArray(gold.cases), "Invalid evaluation gold");
  const started = performance.now();
  const cases = [];
  for (const item of analyses) {
    const calls = item.rounds?.at(-1)?.calls ?? [];
    const probes = [];
    const files = [];
    for (const [i, raw] of calls.entries()) {
      const record = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
      const { expected: suggested, quote: _quote, criterion: _criterion, ...target } = record;
      const goldCase = gold?.cases.find(row => row.id === item.id);
      const goldExpectation = goldCase?.expectations.find(row => JSON.stringify(ProbeTarget.parse(row.target)) === JSON.stringify(ProbeTarget.safeParse(target).data));
      if (goldCase) assert(goldCase.sourceSha256 === hash(new Uint8Array(await Bun.file(path.join(input.archiveDir, `${item.id}.tar.gz`)).arrayBuffer())), "Gold source hash mismatch");
      if (goldExpectation) assert(["client_contract", "reviewed_rule"].includes(goldExpectation.provenance) && typeof goldExpectation.expected === "string", "Gold provenance unavailable");
      const expected = gold ? goldExpectation?.expected : suggested;
      const oracle = oracleVerdict(suggested, goldExpectation?.expected, item.framework);
      const measurement = measured.find((row) => row.id === item.id && row.probe === i + 1);
      const values = Object.fromEntries(variants.map((variant) => [variant, measurement?.[variant]]));
      const good = (value: unknown): value is string => typeof value === "string" && !value.startsWith("ERR ");
      const parsed = ProbeTarget.safeParse(target);
      let template;
      let unavailable = typeof expected !== "string" ? "EXPECTED_NOT_CONFIRMED" : !good(values.base) ? "BASE_MEASUREMENT_UNAVAILABLE" : !parsed.success ? "TARGET_INVALID" : null;
      if (!unavailable && parsed.success && good(values.base) && typeof expected === "string") {
        const archive = path.join(input.archiveDir, `${item.id}.tar.gz`);
        const listing = Bun.spawnSync(["tar", "-tzf", archive]);
        if (listing.exitCode) unavailable = "ARCHIVE_UNAVAILABLE";
        else {
          const fileTree = listing.stdout.toString().split("\n").filter((file) => file && !file.endsWith("/")).map((file) => ({ path: file.replace(/^\.\//, "") }));
          try { template = generateCallTest({ id: `EX-${i + 1}`, call: parsed.data, actual: values.base, expected }, item.framework, fileTree); }
          catch (error) { unavailable = error instanceof Error ? error.message : "TEMPLATE_INVALID"; }
        }
      }
      const results: Record<(typeof variants)[number], Verdict> = { base: { status: "not_run" }, correct: { status: "not_run" }, wrong: { status: "not_run" } };
      const file = template ? instantiate(template, "fin") : null;
      if (file) files.push(file);
      else for (const variant of variants) results[variant] = { status: "not_run", stage: "oracle", detail: unavailable ?? "TEMPLATE_INVALID" };
      const correct = values.correct;
      const representationMismatch = typeof expected === "string" && good(correct) ? literalTypesDiffer(correct, expected, item.framework) : null;
      probes.push({ oracle, oracleProvenance: goldExpectation?.provenance ?? "ai_inference", probe: i + 1, expected: expected ?? null, actualType: good(values.base) ? literalType(values.base, item.framework) : null, expectedType: typeof expected === "string" ? literalType(expected, item.framework) : null, representationMismatch, probeValueDifference: good(values.base) && good(correct) ? !sameValue(values.base, correct, item.framework) : null, results, testSha256: file ? hash(file.code) : null, fileId: file?.id, correctAccepted: false, discriminates: false });
    }
    for (const variant of variants) {
      if (!files.length) continue;
      const archive = path.join(input.archiveDir, `${item.id}${variant === "base" ? "" : `-${variant}`}.tar.gz`);
      if (!await Bun.file(archive).exists()) {
        for (const probe of probes.filter((probe) => probe.fileId)) probe.results[variant] = { status: "not_available", stage: "artifact" };
        continue;
      }
      const archiveSha256 = hash(new Uint8Array(await Bun.file(archive).arrayBuffer()));
      const run = await runInSandbox({ snapshotPath: archive, framework: item.framework as TestgenFramework, installCommand: "", files, cacheDir: dependencyCacheDir(path.dirname(input.archiveDir), archiveSha256, item.framework) });
      for (const probe of probes.filter((probe) => probe.fileId)) {
        const result = run.results.find((row) => row.testCaseId === probe.fileId);
        const failure = !result ? probeFailure(run).error.split(": ") : null;
        const status = run.status === "timeout" ? "TIMEOUT" : result?.status === "passed" ? "passed" : result?.assertion ? "assertion_failed" : failure?.[0] ?? classifyFailure(result?.message);
        probe.results[variant] = { status, stage: failure?.[1] ?? (result?.message?.startsWith("Collection failure:") ? "collection" : "final_assertion"), detail: (result?.message ?? run.log).slice(-1000), archiveSha256, cache: run.cache, timings: run.timings };
      }
    }
    for (const probe of probes) Object.assign(probe, finalVerdict(probe.results));
    cases.push({ id: item.id, framework: item.framework, reason: item.rounds?.at(-1)?.reason ?? item.rounds?.at(-1)?.error ?? null, failures: item.rounds?.at(-1)?.failures ?? [], status: calls.length ? "evaluated" : "no_probes", probes });
  }
  const finalTests = cases.flatMap((item) => item.probes).filter((probe) => probe.testSha256 !== null);
  const execution = { finalTestProbes: finalTests.length, notRunProbes: cases.flatMap((item) => item.probes).length - finalTests.length, sandboxInvocations: cases.reduce((total, item) => total + variants.filter((variant) => item.probes.some((probe) => probe.results[variant].archiveSha256)).length, 0), finalVerdicts: finalTests.flatMap((probe) => Object.values(probe.results)).length };
  return { version: 2, elapsedMs: performance.now() - started, goldSha256: input.goldPath ? hash(new Uint8Array(await Bun.file(input.goldPath).arrayBuffer())) : null, oracleSummary: { correct: cases.flatMap(item => item.probes).filter(probe => probe.oracle === "correct").length, incorrect: cases.flatMap(item => item.probes).filter(probe => probe.oracle === "incorrect").length, unreviewed: cases.flatMap(item => item.probes).filter(probe => probe.oracle === "unreviewed").length }, execution, behaviorEvidence: "pending_independent_review", oracleEvidence: gold ? "evaluation_only_gold" : "original_model_suggestion_not_client_gold", analysisSha256: hash(analysisBytes), measurementsSha256: hash(measurementBytes), summary: evaluationSummary(cases), cases };
}

if (import.meta.main) {
  const [analysisPath, measurementsPath, archiveDir, output, goldPath] = process.argv.slice(2);
  if (!analysisPath || !measurementsPath || !archiveDir || !output || await Bun.file(output).exists()) throw new Error("Supply analysis, measurements, archive directory and a NEW output path");
  const result = await evaluateArtifacts({ analysisPath, measurementsPath, archiveDir, goldPath });
  await Bun.write(output, JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result.summary));
}
