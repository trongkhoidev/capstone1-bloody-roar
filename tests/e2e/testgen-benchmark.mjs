import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { extractArchive } from "../../apps/worker/src/runner/sandbox.ts";
import { command } from "../../apps/worker/src/runner/command.ts";
import { measureCall } from "../../apps/worker/src/jobs/bug-probes.ts";
import { evaluateArtifacts } from "../../apps/worker/scripts/evaluate-testgen.ts";
import { ucyieldProfile, ucyieldHarness } from "../../packages/shared/src/testgen/index.ts";

const output = process.argv[2];
assert(output && !await Bun.file(output).exists(), "Supply a NEW JSON result path");
const root = await mkdtemp(path.join(tmpdir(), "br-benchmark-v2-"));
const sourceDir = path.resolve(".data/snapshots/eval");
const hook = "apps/issuer-dashboard/src/hooks/use-commit-progress.ts";
const goldHook = JSON.stringify({ before: { phase: "verifying", notice: null }, atDeadline: { phase: "verifying", notice: "verifySlow", polling: true }, completed: { phase: "done", notice: null }, failed: { phase: "stopped", notice: "verifyFailed" }, retried: { phase: "verifying", notice: null, retries: 1 }, afterUnmountRequests: 0, transactions: 0 });
const lifecycle = { profile: ucyieldProfile.version, title: ucyieldProfile.title, imports: ucyieldProfile.imports, body: ucyieldProfile.body };
const numeric = { title: "Floating remainder after substitution exceeds one", imports: [{ file: "sympy/core/mod.py", names: ["Mod"] }, { file: "sympy/core/symbol.py", names: ["Symbol"] }, { file: "sympy/core/numbers.py", names: ["Rational", "Float"] }], body: 'x = Symbol("x")\ny = Symbol("y")\nexpr = Mod(3*x, 6.0*y).subs({x: Rational(21, 10), y: Float("0.21")})\nreturn bool(expr > 1)' };
const specs = [
  { id: "ucyield-existing-wrong", source: "28-ucyield-verification-timeout", target: lifecycle, expected: goldHook, actual: null, wrong: "existing" },
  { id: "ucyield-off-by-one", source: "28-ucyield-verification-timeout", target: lifecycle, expected: goldHook, actual: null, wrong: "threshold" },
  { id: "ucyield-missing-reset", source: "28-ucyield-verification-timeout", target: lifecycle, expected: goldHook, actual: null, wrong: "reset" },
  { id: "ucyield-duplicate-transaction", source: "28-ucyield-verification-timeout", target: lifecycle, expected: goldHook, actual: null, wrong: "transaction" },
  { id: "sympy-existing-wrong", source: "33-sympy-regression", target: numeric, expected: "True", actual: "False", wrong: "existing" },
  { id: "sympy-rounding-loss", source: "33-sympy-regression", target: numeric, expected: "True", actual: "False", wrong: "rounding" },
];
const analyses = [], measurements = [], cases = [];
const actuals = new Map();
try {
  for (const spec of specs) {
    for (const variant of ["base", "correct", "wrong"]) {
      const suffix = variant === "base" ? "" : `-${variant}`;
      const archive = path.join(root, `${spec.id}${suffix}.tar.gz`);
      const original = path.join(sourceDir, `${spec.source}${suffix}.tar.gz`);
      if (variant !== "wrong" || spec.wrong === "existing") await cp(original, archive);
      else {
        const work = path.join(root, spec.id);
        await mkdir(work);
        await extractArchive(path.join(sourceDir, `${spec.source}-correct.tar.gz`), work);
        const file = path.join(work, spec.id.startsWith("ucyield") ? hook : "sympy/core/mod.py");
        let code = await Bun.file(file).text();
        const before = code;
        if (spec.wrong === "threshold") code = code.replaceAll("60000", "60001");
        if (spec.wrong === "reset") code = code.replace('    setNotice(null);\n    if (runningMode.current', '    if (runningMode.current');
        if (spec.wrong === "transaction") code = code.replace('    if (runningMode.current === "internal") {', '    if (runningMode.current === "internal") {\n      void flow.start(); void flow.start();');
        if (spec.wrong === "rounding") code = code.replace('    def eval(cls, p, q):', '    def eval(cls, p, q):\n        if p.has(Float) or q.has(Float):\n            return S.Zero');
        assert.notEqual(code, before, `Variant ${spec.wrong} did not change source`);
        await Bun.write(file, code);
        assert.equal((await command(["tar", "czf", archive, "-C", work, "."], root)).code, 0);
      }
    }
    const archive = path.join(root, `${spec.id}.tar.gz`);
    const sourceSha256 = createHash("sha256").update(new Uint8Array(await Bun.file(archive).arrayBuffer())).digest("hex");
    analyses.push({ id: spec.id, framework: spec.id.startsWith("ucyield") ? "VITEST" : "PYTEST", rounds: [{ calls: [{ ...spec.target, expected: spec.expected }] }] });
    if (!actuals.has(spec.source)) {
      const listing = Bun.spawnSync(["tar", "-tzf", archive]);
      assert.equal(listing.exitCode, 0);
      const fileTree = listing.stdout.toString().split("\n").map(file => ({ path: file.replace(/^\.\//, "") }));
      const measured = await measureCall({ snapshotPath: archive, framework: analyses.at(-1).framework, fileTree, call: spec.target, cacheDir: path.join(root, `deps-${spec.source}`) });
      assert("actual" in measured, JSON.stringify(measured));
      actuals.set(spec.source, measured.actual);
    }
    measurements.push({ id: spec.id, probe: 1, base: actuals.get(spec.source) });
    cases.push({ id: spec.id, sourceSha256, expectations: [{ target: spec.target, expected: spec.expected, provenance: "client_contract" }] });
  }
  const analysisPath = path.join(root, "generation-input.json"), measurementsPath = path.join(root, "measurements.json"), goldPath = path.join(root, "evaluation-only-gold.json");
  await Bun.write(analysisPath, JSON.stringify(analyses));
  await Bun.write(measurementsPath, JSON.stringify(measurements));
  await Bun.write(goldPath, JSON.stringify({ version: 1, cases }));
  const report = await evaluateArtifacts({ analysisPath, measurementsPath, archiveDir: root, goldPath });
  await Bun.write(output, JSON.stringify({ ...report, benchmark: "testgen-v2", generation: "reviewed deterministic targets; no live model", sourceFamilies: 2, faultVariants: specs.length, harnessVersion: ucyieldProfile.version, harnessSha256: createHash("sha256").update(ucyieldHarness().imports).digest("hex"), cost: null }, null, 2));
  await Bun.write(output.replace(/\.json$/, "-gold.json"), JSON.stringify({ version: 1, cases }, null, 2));
  await Bun.write(output.replace(/\.json$/, "-inputs.json"), JSON.stringify(analyses.map(item => ({ ...item, rounds: [{ calls: item.rounds[0].calls.map(({ expected, ...target }) => target) }] })), null, 2));
  console.log(JSON.stringify(report.summary));
} finally { await rm(root, { recursive: true, force: true }); }
