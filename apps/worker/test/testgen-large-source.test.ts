import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { canonicalScenario, buildRepoContext, parseGeneratedTests, parseCoveragePlan } from "@bloody-roar/shared/testgen";
import { detectFramework, sourceProjectRoot, textFiles } from "../src/jobs/source-snapshot";
import { extractArchive } from "../src/runner/sandbox";
import { command } from "../src/runner/command";
import { fixtureCompletion } from "./testgen-fixture";

test("prepares wrapped and flat ZIPs with 3200 source files using the same relative paths", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "br-large-root-"));
  try {
    for (const prefix of ["sympy-release/", ""]) {
      const zip = path.join(root, "source.zip"), work = path.join(root, prefix ? "wrapped" : "flat");
      await mkdir(work);
      expect((await command(["python3", "-c", "import sys,zipfile\nwith zipfile.ZipFile(sys.argv[1],'w',compression=zipfile.ZIP_DEFLATED) as z:\n z.writestr(sys.argv[2]+'pyproject.toml','[project]\\nname=\"fixture\"')\n for i in range(3200): z.writestr(sys.argv[2]+f'pkg/m{i}.py',f'def calculate_{i}(): return {i}\\n')", zip, prefix], root)).code).toBe(0);
      await extractArchive(zip, work);
      const project = await sourceProjectRoot(work);
      const { files, fileTree } = await textFiles(project);
      expect(detectFramework(files).framework).toBe("PYTEST");
      expect(fileTree).toHaveLength(3201);
      expect(files["pkg/m3199.py"]).toContain("calculate_3199");
    }
    const ambiguous = path.join(root, "ambiguous");
    await mkdir(path.join(ambiguous, "one"), { recursive: true });
    await mkdir(path.join(ambiguous, "two"));
    expect(await sourceProjectRoot(ambiguous)).toBe(ambiguous);
    expect(detectFramework({})).toEqual({ framework: null, installCommand: null });
  } finally { await rm(root, { recursive: true, force: true }); }
}, 30_000);

test("keeps the requested definition beyond a large file prefix within the context budget", () => {
  const content = "def unrelated(): pass\n".repeat(6000) + "\ndef late_target(value):\n    return value + 7\n";
  const context = buildRepoContext({ fileTree: [{ path: "pkg/large.py" }], skeleton: {}, focus: [{ path: "pkg/large.py", content }], hints: ["late_target(3) returns 10"] });
  expect(context).toContain("def late_target(value):\n    return value + 7");
  expect(context.length).toBeLessThanOrEqual(42_000);
});

test("lifts exact snapshot Python package imports without allowing external or nested imports", () => {
  const tree = [{ path: "sympy/core/mod.py" }, { path: "sympy/__init__.py" }];
  const probe = { title: "Mod substitution", imports: [{ file: "sympy/core/mod.py", names: ["Mod"] }], body: "from sympy import Symbol, Float, Rational\nx = Symbol('x')\nreturn bool(Mod(3*x, 6*Float('0.21')) > 1)" };
  const parsed = canonicalScenario(probe, "PYTEST", tree);
  expect(parsed.imports[1]).toEqual({ file: "sympy/__init__.py", names: ["Symbol", "Float", "Rational"] });
  expect(parsed.body).not.toContain("from sympy");
  expect(() => canonicalScenario({ ...probe, body: "from external import Symbol\nreturn Symbol(1)" }, "PYTEST", tree)).toThrow("SCENARIO_BODY");
  expect(() => canonicalScenario({ ...probe, body: "if True:\n    from sympy import Symbol\nreturn Mod(1, 2)" }, "PYTEST", tree)).toThrow("SCENARIO_BODY");
});

test("rejects an import-only hook probe with actionable setup instead of measuring typeof", () => {
  expect(() => canonicalScenario({ title: "Verify timeout", imports: [{ file: "src/use-progress.ts", names: ["useProgress"] }], body: "return typeof useProgress;" }, "VITEST", [{ path: "src/use-progress.ts" }])).toThrow("NO_BEHAVIOR_OBSERVED");
});

test("validates generated candidates separately and distinguishes schema, JSON and truncation", () => {
  const valid = JSON.parse(fixtureCompletion()).cases[0];
  const parsed = parseGeneratedTests(JSON.stringify({ cases: [valid, { exampleId: "EX-2", ...{ title: "Missing code" } }], skipped: [] }));
  expect(parsed.cases).toEqual([valid]);
  expect(parsed.failures).toContainEqual(expect.objectContaining({ exampleId: "EX-2", kind: "INVALID_SCHEMA", log: expect.stringContaining("cases.1.testCode") }));
  expect(parseGeneratedTests('{"cases":[').failures[0]?.kind).toBe("INVALID_JSON");
  expect(parseGeneratedTests('{"cases":[', "length").failures[0]?.kind).toBe("OUTPUT_TRUNCATED");
  expect(parseGeneratedTests(fixtureCompletion(), "length").cases).toEqual([]);
  expect(parseGeneratedTests('{"cases":{},"skipped":[]}').failures[0]?.kind).toBe("INVALID_SCHEMA");
});

test("keeps every selected file when the first two exhaust the worker context budget", () => {
  const focus = ["z/primary.py", "a/helper.py", "b/fixture.py"].map((file, i) => ({ path: file, content: `def selected_${i}():\n    return ${i}\n` + "padding = 0\n".repeat(3000) }));
  const context = buildRepoContext({ fileTree: focus.map(({ path }) => ({ path })), skeleton: {}, focus });
  for (const file of focus) expect(context).toContain(`--- ${file.path} ---\n${file.content.slice(0, 35)}`);
  expect(context.indexOf("--- z/primary.py ---")).toBeLessThan(context.indexOf("--- a/helper.py ---"));
  expect(context.length).toBeLessThanOrEqual(42_000);
});

test("does not execute complete-looking JSON when the provider did not finish a text response", () => {
  for (const reason of ["content_filter", "tool_calls", "function_call", "unexpected_provider_reason"]) {
    const result = parseGeneratedTests(fixtureCompletion(), reason);
    expect(result.cases).toEqual([]);
    expect(result.failures[0]?.kind).toBe("OUTPUT_INCOMPLETE");
    expect(parseCoveragePlan("{}", reason).errors[0]).toContain("OUTPUT_INCOMPLETE");
  }
  expect(parseGeneratedTests(fixtureCompletion(), "stop").cases).toHaveLength(1);
});
