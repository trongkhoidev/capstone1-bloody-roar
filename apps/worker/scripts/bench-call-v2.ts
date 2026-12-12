import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { runInSandbox } from "../src/runner/sandbox";
import { detectFramework } from "../src/jobs/source-snapshot";
import { measureCall } from "../src/jobs/bug-probes";
import { generateCallTest, instantiate } from "@bloody-roar/shared/testgen";
import { benchmarkVariantPasses } from "./bench-call-verdict";

const root = path.resolve(process.env.SAMPLE_DIR ?? path.join(import.meta.dir, "../../../sample"));
const cases = await Bun.file(`${root}/cases.json`).json() as Array<{ id: string; client: { bugBrief?: { focusFiles: string[]; examples: Array<{ id: string; input: string; expected: string; actual: string }> } } }>;
const only = process.argv.slice(2);
const unknown = only.filter(id => !cases.some(item => item.id === id));
if (unknown.length) throw new Error(`Unknown fixture: ${unknown.join(", ")}`);
const walk = (dir: string, base = dir): string[] => readdirSync(dir).flatMap((name) => {
  const full = path.join(dir, name);
  return statSync(full).isDirectory() ? walk(full, base) : [path.relative(base, full)];
});
const rows: Record<string, unknown>[] = [];

for (const item of cases) {
  if (only.length && !only.includes(item.id)) continue;
  const brief = item.client.bugBrief;
  const row: Record<string, unknown> = { id: item.id, modelCalls: 0, sandboxRuns: 0 };
  rows.push(row);
  if (!brief) { row.result = "NO_BRIEF"; continue; }
  const sourceDir = `${root}/client/${item.id}/source`;
  const files = walk(sourceDir);
  const manifest = files.includes("package.json") ? "package.json" : files.includes("requirements.txt") ? "requirements.txt" : files.includes("pyproject.toml") ? "pyproject.toml" : null;
  let framework: "VITEST" | "PYTEST", installCommand = "";
  try { ({ framework, installCommand } = detectFramework({ [manifest ?? "none"]: manifest ? await Bun.file(`${sourceDir}/${manifest}`).text() : "" })); }
  catch { row.result = "UNSUPPORTED_PROJECT"; continue; }
  const fileTree = files.map((file) => ({ path: file }));
  const snapshotPath = `${root}/client/${item.id}/source.zip`;
  const v2: Array<{ id: string; call: { file: string; export: string; args: string[] }; expected: string; briefActual: string }> = [];
  const skipped: string[] = [];
  for (const example of brief.examples) {
    const match = example.input.trim().match(/^([A-Za-z_]\w*)\((.*)\)$/s);
    let args: unknown[] | null = null;
    try { args = match ? JSON.parse(`[${match[2]}]`) : null; } catch { args = null; }
    const file = brief.focusFiles.find((f) => /\.(?:[cm]?[jt]s|py)$/.test(f));
    if (!match || !args || !file) { skipped.push(`${example.id}: NEEDS_SETUP`); continue; }
    v2.push({ id: example.id, call: { file, export: match[1]!, args: args.map((a) => JSON.stringify(a)) }, expected: example.expected, briefActual: example.actual });
  }
  row.skipped = skipped;
  if (!v2.length) { row.result = "NO_V2_EXAMPLE"; continue; }
  const confirmed = [];
  for (const example of v2) {
    row.sandboxRuns = (row.sandboxRuns as number) + 1;
    const probe = await measureCall({ snapshotPath, framework, fileTree, call: example.call });
    if ("error" in probe) { skipped.push(`${example.id}: probe ${probe.error}`); continue; }
    confirmed.push({ ...example, actual: probe.actual });
  }
  row.probes = confirmed.map((e) => `${e.id} ${e.call.export}(${e.call.args.join(", ")}) = ${e.actual} (brief: ${e.briefActual})`);
  if (!confirmed.length) { row.result = "NO_PROBE"; continue; }
  const tests = confirmed.map((e) => generateCallTest({ id: e.id, kind: "bug", call: e.call, probeId: "bench", actualSource: "probe", actual: e.actual, expected: e.expected }, framework, fileTree));
  const bundle = tests.map((test) => instantiate(test, "fin", `${item.id}-${test.exampleId}`));
  row.bundleSha256 = createHash("sha256").update(JSON.stringify(bundle)).digest("hex").slice(0, 16);
  const variants: Record<string, unknown> = {};
  const failures: string[] = [];
  for (const variant of ["base", "obs", "wrong", "correct"] as const) {
    row.sandboxRuns = (row.sandboxRuns as number) + 1;
    const files = variant === "obs" ? tests.map((test) => instantiate(test, "obs")) : bundle;
    const result = await runInSandbox({ snapshotPath, framework, installCommand, files, ...(variant === "wrong" || variant === "correct" ? { patchPath: `${root}/dev/${item.id}/${variant}.patch` } : {}) });
    variants[variant] = { status: result.status, results: result.results.map(({ testCaseId, status, assertion }) => ({ testCaseId, status, assertion })) };
    if (!benchmarkVariantPasses(variant, files.map(f => f.id), result)) failures.push(variant);
  }
  row.variants = variants;
  row.failedVariants = failures;
  row.result = failures.length ? "VERIFICATION_FAILED" : skipped.length ? "PARTIAL" : "OK";
}
for (const row of rows) console.log(JSON.stringify(row));
if (process.env.BENCH_OUT) await Bun.write(process.env.BENCH_OUT, JSON.stringify(rows, null, 2));

if (rows.some(row => row.result !== "OK" && (only.length || !["NO_BRIEF", "UNSUPPORTED_PROJECT", "NO_V2_EXAMPLE"].includes(String(row.result))))) process.exitCode = 1;
