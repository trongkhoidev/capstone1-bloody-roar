import { expect, test } from "bun:test";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { BugBriefV2, callHarness, generateCallTest, instantiate } from "@bloody-roar/shared/testgen";
import { command } from "../src/runner/command";
import { runInSandbox } from "../src/runner/sandbox";

const example = { id: "EX-1", kind: "bug" as const, probeId: "measurement", actualSource: "probe" as const,
  call: { file: "src/fee.ts", export: "fee", args: ["100"] }, actual: "1000000n", expected: "1000001n" };

test("keeps the confirmed argument and source literal type in each test variant", () => {
  const parsed = BugBriefV2.parse({ version: 2, kind: "BUG", description: "A fee is too low", examples: [example] });
  const test = generateCallTest(parsed.examples[0]!, "VITEST", [{ path: "src/fee.ts" }]);
  for (const variant of ["obs", "fin"] as const) {
    const code = instantiate(test, variant).code;
    expect(code).toContain("brTarget(100)");
    expect(code).toContain(variant === "obs" ? "1000000n" : "1000001n");
  }
  expect(() => callHarness({ ...example.call, file: "elsewhere.ts" }, "VITEST", [{ path: "src/fee.ts" }])).toThrow("IMPORT_PATH");
});

for (const framework of ["VITEST", "PYTEST"] as const) {
  test.skipIf(!process.env.DOCKER_TESTS)(`executes only confirmed target and arguments (${framework})`, async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "br-confirmed-call-"));
    try {
      await mkdir(path.join(dir, "src"));
      const py = framework === "PYTEST", file = py ? "src/fee.py" : "src/fee.ts";
      const str = "a'b\\c\n{{ID}}__BR_EXPECT__";
      await writeFile(path.join(dir, file), py
        ? `async def fee(a,b):\n    if a != 100 or b != ${JSON.stringify(str)}: raise ValueError("wrong args")\n    return 1000000\n`
        : `export async function fee(a,b) { if(a !== 100 || b !== ${JSON.stringify(str)}) throw Error("wrong args"); return 1000000n; }`);
      await writeFile(path.join(dir, py ? "requirements.txt" : "package.json"), py ? "pytest==8.3.5\n" : '{"devDependencies":{"vitest":"2.1.9"}}');
      const archive = path.join(dir, "source.tar.gz");
      expect((await command(["tar","czf",archive,"src",py ? "requirements.txt" : "package.json"],dir)).code).toBe(0);
      const test = generateCallTest({ ...example, call: { ...example.call, file, args: ["100",JSON.stringify(str)] }, actual: py ? "1000000" : example.actual, expected: py ? "1000001" : example.expected }, framework, [{ path: file }]);
      const result = await runInSandbox({ snapshotPath: archive, framework, installCommand: "", files: [instantiate(test,"obs"),instantiate(test,"fin")] });
      expect(result.results, result.log).toMatchObject([{ status:"passed" },{ status:"failed", assertion:true }]);
    } finally { await rm(dir,{ recursive:true,force:true }); }
  }, 180_000);
}

test("checks guard equality using typed values before accepting the brief", async () => {
  const { checkCallBrief } = await import("@bloody-roar/shared/testgen");
  const brief = BugBriefV2.parse({ version: 2, kind: "BUG", description: "A fee is too low", examples: [
    example, { ...example, id: "EX-2", kind: "guard", expected: "1000000n" },
  ] });
  const source = { fileTree: [{ path:"src/fee.ts" }], framework: "VITEST" as const };
  expect(checkCallBrief(brief, source).errors).toEqual([]);
  brief.examples[1]!.expected = '"1000000n"';
  expect(checkCallBrief(brief, source).errors).toHaveLength(1);
});

test.skipIf(!process.env.DOCKER_TESTS)("compares nested Python values by type so a wrong patch returning [1] for [True] stays red", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "br-typed-compare-"));
  try {
    const example = { id: "EX-1", kind: "bug" as const, probeId: "p", actualSource: "probe" as const, call: { file: "src/flags.py", export: "flags", args: [] }, actual: "[0]", expected: "[True]" };
    const test = generateCallTest(example, "PYTEST", [{ path: "src/flags.py" }]);
    const outcome: Record<string, string> = {};
    for (const [name, value] of [["base", "[0]"], ["wrong", "[1]"], ["correct", "[True]"], ["nested wrong", "[[1]]"]] as const) {
      const root = path.join(dir, name.replace(" ", "-"));
      await mkdir(path.join(root, "src"), { recursive: true });
      await writeFile(path.join(root, "src/flags.py"), `def flags():\n    return ${value}\n`);
      await writeFile(path.join(root, "requirements.txt"), "pytest==8.3.5\n");
      const archive = path.join(root, "source.tar.gz");
      expect((await command(["tar", "czf", archive, "src", "requirements.txt"], root)).code).toBe(0);
      const variant = name === "nested wrong" ? generateCallTest({ ...example, actual: "[[0]]", expected: "[[True]]" }, "PYTEST", [{ path: "src/flags.py" }]) : test;
      const result = await runInSandbox({ snapshotPath: archive, framework: "PYTEST", installCommand: "", files: [instantiate(variant, "fin")] });
      outcome[name] = result.results[0]?.status ?? result.log;
    }
    expect(outcome).toEqual({ base: "failed", wrong: "failed", correct: "passed", "nested wrong": "failed" });
  } finally { await rm(dir, { recursive: true, force: true }); }
}, 240_000);

 test("requires typed contract confirmation without blocking real type-changing bugs or string contracts", async () => {
  const { checkCallBrief } = await import("@bloody-roar/shared/testgen");
  const source = { framework: "PYTEST" as const, fileTree: [{ path: "src/fee.py" }] };
  for (const [actual, expected] of [["'0'", "0"], ["'True'", "True"], ["'1.50000000000000'", "1.5"], ["False", "1"], ["None", "3"], ["['0']", "[0]"], ["{'x': '0'}", "{'x': 0}"]]) {
    const brief = BugBriefV2.parse({ version: 2, kind: "BUG", description: "Confirmed return contract", examples: [{ ...example, call: { ...example.call, file: "src/fee.py" }, actual, expected }] });
    expect(checkCallBrief(brief, source).errors.join()).toContain("ORACLE_TYPE_CONFIRMATION");
    const confirmed = BugBriefV2.parse({ ...brief, examples: [{ ...brief.examples[0], oracleConfirmation: { actual, expected, contract: "The public API must return the expected type and value." } }] });
    expect(checkCallBrief(confirmed, source).errors).toEqual([]);
    confirmed.examples[0]!.expected = "[99]";
    expect(checkCallBrief(confirmed, source).errors.join()).toContain("ORACLE_TYPE_CONFIRMATION");
  }
  const strings = BugBriefV2.parse({ version: 2, kind: "BUG", description: "Returns decimal text", examples: [{ ...example, call: { ...example.call, file: "src/fee.py" }, actual: "'0'", expected: "'1.5'" }] });
  expect(checkCallBrief(strings, source).errors).toEqual([]);
 });

test("container cardinality changes do not invent a type mismatch", async () => {
  const { literalTypesDiffer, literalType } = await import("@bloody-roar/shared/testgen");
  for (const [actual, expected] of [["[0]", "[0, 1]"], ["{'a': 0}", "{'a': 1, 'b': 2}"], ["[]", "[False]"]]) expect(literalTypesDiffer(actual, expected, "PYTEST")).toBe(false);
  expect(literalType("(True, None, {'x': 1.5})", "PYTEST")).toBe("tuple<boolean, null, dict<string:float>>");
});

test("Python dictionary key types remain visible when equal-valued keys change type", async () => {
  const { literalTypesDiffer, literalType } = await import("@bloody-roar/shared/testgen");
  expect(literalTypesDiffer("{1: 0}", "{1.0: 0}", "PYTEST")).toBe(true);
  expect(literalTypesDiffer("{True: 0}", "{1: 0}", "PYTEST")).toBe(true);
  expect(literalTypesDiffer("{1: 0}", "{2: 0, 3: 0}", "PYTEST")).toBe(false);
  expect(literalType("{1.0: 0}", "PYTEST")).toContain("float:int");
});
