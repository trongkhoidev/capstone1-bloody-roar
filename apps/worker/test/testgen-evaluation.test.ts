import { expect, test } from "bun:test";
import { finalVerdict, evaluationSummary } from "../scripts/evaluate-testgen";

test("final acceptance requires final assertions on the correct artifact and an assertion failure on base and wrong", () => {
  const failed = { status: "assertion_failed" as const }, passed = { status: "passed" as const };
  expect(finalVerdict({ base: failed, correct: failed, wrong: failed })).toEqual({ correctAccepted: false, discriminates: false });
  expect(finalVerdict({ base: failed, correct: passed, wrong: failed })).toEqual({ correctAccepted: true, discriminates: true });
  for (const status of ["IMPORT_ERROR", "TIMEOUT", "not_available", "not_run", "RUNTIME_ERROR"] as const) {
    expect(finalVerdict({ base: { status }, correct: { status }, wrong: failed }).discriminates).toBe(false);
  }
  expect(finalVerdict({ base: passed, correct: passed, wrong: failed }).discriminates).toBe(false);
});

test("evaluation denominator retains every input case, including absent expected, setup failures and empty probes", () => {
  expect(evaluationSummary([
    { id: "empty", probes: [] },
    { id: "pending", probes: [{ correctAccepted: false, discriminates: false }] },
    { id: "error", probes: [{ correctAccepted: false, discriminates: false }] },
    { id: "good", probes: [{ correctAccepted: true, discriminates: true }] },
  ])).toEqual({ cases: 4, probes: 3, correctAcceptedCases: 1, discriminatingCases: 1, witnessAcceptedCases: 1, correctAcceptedProbes: 1, discriminatingProbes: 1 });
});

test("one passing guard cannot turn a mixed or pending bundle into correct acceptance", () => {
  const result = evaluationSummary([
    { id: "mixed", probes: [{ correctAccepted: true, discriminates: false }, { correctAccepted: false, discriminates: false }] },
    { id: "pending", probes: [{ correctAccepted: true, discriminates: false }, { correctAccepted: false, discriminates: false }] },
    { id: "33", probes: Array.from({ length: 3 }, () => ({ correctAccepted: false, discriminates: false })) },
  ]);
  expect(result.correctAcceptedCases).toBe(0);
  expect(result.witnessAcceptedCases).toBe(2);
});

test("a discriminating witness cannot hide another final test rejecting the correct bundle", () => {
  const report = evaluationSummary([{ id: "mixed", probes: [{ correctAccepted: true, discriminates: true }, { correctAccepted: false, discriminates: false }] }]);
  expect(report.discriminatingCases).toBe(0);
});

test.skipIf(!process.env.DOCKER_TESTS)("runs original final templates in the real sandbox, retaining missing artifacts and pending oracles", async () => {
  const { evaluateArtifacts } = await import("../scripts/evaluate-testgen");
  const { mkdtemp, mkdir, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { command } = await import("../src/runner/command");
  const root = await mkdtemp(`${tmpdir()}/br-final-eval-`);
  try {
    for (const [variant, value] of [["base", 0], ["correct", 1], ["wrong", 0]] as const) {
      const dir = `${root}/${variant}`;
      await mkdir(`${dir}/src`, { recursive: true });
      await Bun.write(`${dir}/src/value.ts`, `export const value = () => ${value}; export const guard = () => "1";`);
      await Bun.write(`${dir}/package.json`, '{"type":"module","devDependencies":{"vitest":"2.1.9"}}');
      expect((await command(["tar", "czf", `${root}/mixed${variant === "base" ? "" : `-${variant}`}.tar.gz`, "src", "package.json"], dir)).code).toBe(0);
    }
    const target = { file: "src/value.ts", export: "value", args: [], expected: "1" };
    const analyses = [{ id: "mixed", framework: "VITEST", rounds: [{ calls: [target, { ...target, export: "guard" }] }] }, { id: "empty", framework: "VITEST", rounds: [{ calls: [] }] }, { id: "pending", framework: "VITEST", rounds: [{ calls: [{ ...target, expected: undefined }] }] }];
    const measured = [{ id: "mixed", probe: 1, base: "0", correct: "1", wrong: "0" }, { id: "mixed", probe: 2, base: '"1"', correct: '"1"', wrong: '"1"' }];
    const analysisPath = `${root}/analysis.json`, measurementsPath = `${root}/measurements.json`;
    await Bun.write(analysisPath, JSON.stringify(analyses));
    await Bun.write(measurementsPath, JSON.stringify(measured));
    const result = await evaluateArtifacts({ analysisPath, measurementsPath, archiveDir: root });
    expect(result.summary).toMatchObject({ cases: 3, probes: 3, correctAcceptedCases: 0, discriminatingCases: 0, correctAcceptedProbes: 1 });
    expect(result.cases[0]!.probes[0]!.results).toMatchObject({ base: { status: "assertion_failed" }, correct: { status: "passed" }, wrong: { status: "assertion_failed" } });
    expect(result.cases[0]!.probes[1]!.results.correct.status).toBe("assertion_failed");
    expect(result.cases[2]!.probes[0]!.results.correct.status).toBe("not_run");
    await rm(`${root}/mixed-correct.tar.gz`);
    const missing = await evaluateArtifacts({ analysisPath, measurementsPath, archiveDir: root });
    expect(missing.cases[0]!.probes[0]!.results.correct.status).toBe("not_available");
    await Bun.write(`${root}/correct/src/value.ts`, 'export const value = () => [1].at(0); export const guard = () => "1";');
    expect((await command(["tar", "czf", `${root}/mixed-correct.tar.gz`, "src", "package.json"], `${root}/correct`)).code).toBe(0);
    const alternative = await evaluateArtifacts({ analysisPath, measurementsPath, archiveDir: root });
    expect(alternative.cases[0]!.probes[0]!.results.correct.status).toBe("passed");
    expect(alternative.cases[0]!.probes[0]!.results.correct.archiveSha256).not.toBe(result.cases[0]!.probes[0]!.results.correct.archiveSha256);
    expect(await Bun.file(analysisPath).json()).toEqual(JSON.parse(JSON.stringify(analyses)));
  } finally { await rm(root, { recursive: true, force: true }); }
}, 600_000);

test.skipIf(!process.env.DOCKER_TESTS)("observes actual 503 to 200 recovery through the existing public injection seam", async () => {
  const { generateCallTest, instantiate } = await import("@bloody-roar/shared/testgen");
  const { runInSandbox } = await import("../src/runner/sandbox");
  const { prepareEvaluationSnapshots } = await import("./fixtures/eval/prepare");
  const { root, cleanup } = await prepareEvaluationSnapshots("27-haze-gateway-recovery");
  const file = "packages/zk-credits-sidecar/src/gateway-root-check.ts";
  const call = { title: "Recover after a transient 503", imports: [{ file, names: ["requireGatewayKnownRoot"] }], body: `let count = 0;
const seen = [];
const fetcher = async (url, init) => {
  count += 1;
  seen.push({url: String(url), method: init.method, root: JSON.parse(init.body).root});
  return count === 1 ? new Response(null, {status: 503}) : Response.json({known: true});
};
let outcome = "known";
try { await requireGatewayKnownRoot("fixture-root", new URL("https://fixture.invalid"), fetcher); }
catch (e) { outcome = "error"; }
return {outcome, count, seen};` };
  const request = { url: "https://fixture.invalid/v1/root-known", method: "POST", root: "fixture-root" };
  const test = generateCallTest({ id: "EX-1", call, actual: JSON.stringify({ outcome: "error", count: 1, seen: [request] }), expected: JSON.stringify({ outcome: "known", count: 2, seen: [request, request] }) }, "VITEST", [{ path: file }]);
  try {
    for (const variant of ["base", "correct", "wrong"]) {
      const run = await runInSandbox({ snapshotPath: `${root}27-haze-gateway-recovery${variant === "base" ? "" : `-${variant}`}.tar.gz`, framework: "VITEST", installCommand: "", files: [instantiate(test, "fin")] });
      expect(run.results, run.log).toMatchObject([{ status: variant === "base" ? "failed" : "passed", ...(variant === "base" ? { assertion: true } : {}) }]);
    }
  } finally { await cleanup(); }
}, 240_000);

test.skipIf(!process.env.DOCKER_TESTS)("dtype plus values preserves the signal that an integer-only projection loses", async () => {
  const { generateCallTest, instantiate } = await import("@bloody-roar/shared/testgen");
  const { runInSandbox, dependencyCacheDir } = await import("../src/runner/sandbox");
  const { createHash } = await import("node:crypto");
  const { prepareEvaluationSnapshots } = await import("./fixtures/eval/prepare");
  const { root, cleanup } = await prepareEvaluationSnapshots("31-xarray-index-dtype");
  const file = "xarray/core/dataarray.py";
  const call = { title: "Integer label dtype and missing labels", imports: [{ file, names: ["DataArray"] }], body: `arr = DataArray([[1.0, 9.0], [7.0, 2.0]], dims=("row", "x"), coords={"x": [10, 20]})
mx, mn = arr.idxmax("x"), arr.idxmin("x")
missing = DataArray([[float("nan"), float("nan")], [4.0, 3.0]], dims=("row", "x"), coords={"x": [10, 20]})
missing_max = missing.idxmax("x", fill_value=-1)
missing_min = missing.idxmin("x")
return (mx.dtype.kind, mn.dtype.kind, [int(v) for v in mx.values], [int(v) for v in mn.values], missing_max.values.tolist(), bool(missing_min.values[0] != missing_min.values[0]), int(missing_min.values[1]))` };
  const template = generateCallTest({ id: "EX-1", call, actual: "('f', 'f', [20, 10], [10, 20], [-1, 10], True, 20)", expected: "('i', 'i', [20, 10], [10, 20], [-1, 10], True, 20)" }, "PYTEST", [{ path: file }]);
  try {
    for (const variant of ["base", "correct", "wrong"]) {
      const snapshotPath = `${root}31-xarray-index-dtype${variant === "base" ? "" : `-${variant}`}.tar.gz`;
      const sha256 = createHash("sha256").update(new Uint8Array(await Bun.file(snapshotPath).arrayBuffer())).digest("hex");
      const run = await runInSandbox({ snapshotPath, cacheDir: dependencyCacheDir(root + "..", sha256, "PYTEST"), framework: "PYTEST", installCommand: "", files: [instantiate(template, "fin")] });
      expect(run.results, run.log).toMatchObject([{ status: variant === "correct" ? "passed" : "failed", ...(variant !== "correct" ? { assertion: true } : {}) }]);
    }
  } finally { await cleanup(); }
}, 300_000);

test("evaluation-only gold detects plausible wrong model oracles and retains representation", async () => {
  const { oracleVerdict } = await import("../scripts/evaluate-testgen");
  expect(oracleVerdict("not_a_literal", "not_a_literal", "VITEST")).toBe("incorrect");
  expect(oracleVerdict("1", "0", "VITEST")).toBe("incorrect");
  expect(oracleVerdict("1", undefined, "VITEST")).toBe("unreviewed");
  expect(oracleVerdict('"1"', "1", "VITEST")).toBe("incorrect");
  expect(oracleVerdict("1.0", "1", "PYTEST")).toBe("incorrect");
  expect(oracleVerdict("True", "True", "PYTEST")).toBe("correct");
});
