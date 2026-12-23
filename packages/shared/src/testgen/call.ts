import { ucyieldHarness, ucyieldProfile } from "./lifecycle";
import { scenarioObservation } from "./observation";
import { literalType, literalTypesDiffer } from "./literal";
import { CallTarget, ScenarioTarget, isScenario, sourceFilePaths, type BugBriefV2, type ProbeTarget } from "./brief";
import { isLiteral, literalMatches, pythonLiteral, type GeneratedTest, type TestgenFramework } from "./generation";

function quote(value: string) {
  return JSON.stringify(value).replaceAll("{", "\\u007b").replaceAll("_", "\\u005f");
}

export function canonicalLiteral(text: string, framework: TestgenFramework): string {
  const value = text.trim();
  if (value.length > 500 || !isLiteral(value, framework)) throw new Error("INVALID_LITERAL");
  if (framework === "PYTEST") return value;
  if (/^-?\d+n$/.test(value)) return BigInt(value.slice(0, -1)).toString() + "n";
  if (/^[+-]?[\d.]/.test(value)) {
    const n = Number(value);
    if (!Number.isFinite(n) || (Number.isInteger(n) && !Number.isSafeInteger(n))) throw new Error("INVALID_LITERAL");
    return Object.is(n, -0) ? "-0" : String(n);
  }
  try {
    const parsed: unknown = JSON.parse(value, (_k, v) => {
      if (typeof v === "number" && (!Number.isFinite(v) || Number.isInteger(v) && !Number.isSafeInteger(v))) throw new Error("INVALID_LITERAL");
      return v;
    });
    return JSON.stringify(parsed);
  } catch {
    throw new Error("INVALID_LITERAL");
  }
}

function importable(file: string, framework: TestgenFramework, fileTree: unknown) {
  const py = framework === "PYTEST";
  if (!sourceFilePaths(fileTree).includes(file) || file.split("/").some(s => !s || s === "." || s === "..") ||
      !(py ? /^(?:[A-Za-z_]\w*\/)*[A-Za-z_]\w*\.py$/ : /^[\w./-]+\.(?:[cm]?[jt]sx?)$/).test(file)) throw new Error("IMPORT_PATH");
}

export function canonicalCall(input: CallTarget, framework: TestgenFramework, fileTree: unknown): CallTarget {
  const call = CallTarget.parse(input);
  importable(call.file, framework, fileTree);
  return { ...call, args: call.args.map(a => canonicalLiteral(a, framework)) };
}

const blockedJs = /\b(?:import|require|process|globalThis|global|eval|Function|module|exports|__dirname|__filename|Deno|Bun|fetch|setInterval|constructor|prototype)\b|child_process|node:|\bfs\b|\.br-|BR_RUN_NONCE|\bbr[A-Z]\w*/;
const blockedPy = /\b(?:import|exec|eval|globals|locals|getattr|setattr|delattr|os|sys|subprocess|builtins|breakpoint|asyncio)\b|__(?!(?:name|init)__)\w+__|\.br-|BR_RUN_NONCE|\bbr_\w*/;

export const PYTHON_STDLIB = ["datetime", "decimal", "fractions", "collections", "dataclasses", "enum", "math", "json", "re", "itertools", "functools", "operator", "string", "typing", "zoneinfo", "sqlite3", "copy", "heapq", "bisect", "statistics", "io", "wave", "struct"];
const allowedPythonImport = (file: string, module: string, names: string[]) =>
  PYTHON_STDLIB.includes(module) || (file === "python:types" && names.length === 1 && names[0] === "SimpleNamespace");
const stdlibModule = (file: string) => /^python(?:-module)?:/.test(file) ? file.slice(file.indexOf(":") + 1) : null;

export function preparePythonProbe(input: ScenarioTarget): ScenarioTarget {
  let { imports, body } = input;
  if (/(?:^|[^\w.])SimpleNamespace\s*\(/m.test(body) && !imports.some(item => item.names.includes("SimpleNamespace"))) {
    imports = [...imports, { file: "python:types", names: ["SimpleNamespace"] }];
  }
  if (/\*\*kwargs\s*\)/.test(body) && /self\.calls\.append\(kwargs\)/.test(body)) {
    body = body.replace(/(?:^|\n)return (\w+\.calls\[\d+\])\[(['"]\w+['"])\]\s*$/, "\nreturn $1.get($2)");
  }
  return { ...input, imports, body };
}

export function canonicalScenario(input: ScenarioTarget, framework: TestgenFramework, fileTree: unknown): ScenarioTarget {
  const parsed = ScenarioTarget.parse(input);
  if (parsed.profile) {
    if (framework !== "VITEST" || parsed.body !== ucyieldProfile.body || JSON.stringify(parsed.imports) !== JSON.stringify(ucyieldProfile.imports) || !ucyieldProfile.requiredFiles.every(file => sourceFilePaths(fileTree).includes(file))) throw new Error("NEEDS_SETUP");
    return parsed;
  }
  const lifted: ScenarioTarget["imports"] = [];
  let body = parsed.body.replace(/\r\n?/g, "\n").replace(/\t/g, "    ").replace(/\s+$/, "");
  if (framework === "PYTEST") body = body.replace(/^[ ]*import asyncio[ ]*(?:\n|$)/gm, "").replace(/\basyncio\.run\(/g, "await (");
  if (framework === "PYTEST") body = body.replace(/^(?:import (\w+(?:, *\w+)+)|import (\w+)|from ([\w.]+) import ([\w, ]+?))[ ]*$\n?/gm, (line, list: string | undefined, bare: string | undefined, from: string | undefined, names: string | undefined) => {
    if (list) {
      const modules = list.split(",").map(name => name.trim());
      if (!modules.every(module => PYTHON_STDLIB.includes(module))) return line;
      for (const module of modules) if (!parsed.imports.some(item => item.file === `python-module:${module}`)) lifted.push({ file: `python-module:${module}`, names: [module] });
      return "";
    }
    const module = bare ?? from!;
    let file = bare ? `python-module:${module}` : `python:${module}`;
    const imported = bare ? [bare] : names!.split(",").map(name => name.trim()).filter(Boolean);
    if (!allowedPythonImport(file, module, imported)) {
      if (bare) return line;
      const base = module.replaceAll(".", "/");
      const paths = sourceFilePaths(fileTree);
      const candidates = [`${base}.py`, `${base}/__init__.py`, `src/${base}.py`, `src/${base}/__init__.py`].filter(path => paths.includes(path));
      if (candidates.length !== 1) return line;
      file = candidates[0]!;
    }
    const existing = parsed.imports.find(item => item.file === file);
    const added = imported.filter(name => !existing?.names.includes(name));
    if (added.length) lifted.push({ file, names: added });
    return "";
  });
  const scenario = { ...parsed, imports: [...parsed.imports, ...lifted] };
  const names = scenario.imports.flatMap(item => item.names);
  if (new Set(names).size !== names.length || names.some(name => /^br/i.test(name) || ["measure", "it", "expect", "pytest", "ast", "inspect", "importlib", "Path"].includes(name))) throw new Error("SCENARIO_NAMES");
  for (const item of scenario.imports) {
    const module = stdlibModule(item.file);
    if (module === null) importable(item.file, framework, fileTree);
    else if (framework !== "PYTEST" || !allowedPythonImport(item.file, module, item.names)) throw new Error("IMPORT_PATH");
  }
  if (!scenario.imports.some(item => stdlibModule(item.file) === null)) throw new Error("IMPORT_PATH");
  if (framework === "PYTEST" && /^\s*(?:const|let|var)\s+[\w$]|\}\s*catch\b|;[ ]*$/m.test(body)) throw new Error("SCENARIO_SYNTAX");
  if (body.split("\n").length > 40 || !/\breturn\b/.test(body) || (framework === "PYTEST" ? blockedPy : blockedJs).test(body)) throw new Error("SCENARIO_BODY");
  if (framework === "VITEST") {
    let depth = 0;
    for (const char of body.replace(/(["'`])(?:\\.|(?!\1)[^\\])*\1/g, "\"\"")) {
      depth += char === "{" ? 1 : char === "}" ? -1 : 0;
      if (depth < 0) throw new Error("SCENARIO_BODY");
    }
    if (depth) throw new Error("SCENARIO_BODY");
    const observation = scenarioObservation(scenario);
    if (observation) throw new Error(observation);
  }
  return ScenarioTarget.parse({ ...scenario, body });
}

export function canonicalTarget(input: ProbeTarget, framework: TestgenFramework, fileTree: unknown): ProbeTarget {
  return isScenario(input) ? canonicalScenario(input, framework, fileTree) : canonicalCall(input, framework, fileTree);
}

function argument(value: string, framework: TestgenFramework) {
  if (framework === "PYTEST") return `ast.literal_eval(${quote(value)})`;
  if (value.startsWith("{") || value.startsWith("[")) return `JSON.parse(${quote(value)})`;
  return value.startsWith('"') ? quote(JSON.parse(value)) : value;
}

const pythonModule = (file: string) => file.replace(/^src\//, "").replace(/\.py$/, "").replace(/\/__init__$/, "").replaceAll("/", ".");

function scenarioHarness(input: ScenarioTarget, framework: TestgenFramework, fileTree: unknown) {
  const scenario = canonicalScenario(input, framework, fileTree);
  if (scenario.profile) return ucyieldHarness();
  const indent = (text: string) => text.split("\n").map(line => `    ${line}`).join("\n");
  if (framework === "VITEST") return {
    imports: `${scenario.imports.map(item => `import { ${item.names.join(", ")} } from ${quote("../" + item.file)};`).join("\n")}
async function brScenario() {
${indent(scenario.body)}
}`,
    expression: "await brScenario()",
  };
  return {
    imports: `import ast, asyncio, importlib, inspect
from pathlib import Path
def br_load(name, file):
    module = importlib.import_module(name)
    if Path(module.__file__).resolve() != Path(file):
        raise ImportError("IMPORT_PATH")
    return module
${scenario.imports.map((item, i) => [stdlibModule(item.file) ? `br_module_${i} = importlib.import_module(${quote(stdlibModule(item.file)!)})` : `br_module_${i} = br_load(${quote(pythonModule(item.file))}, ${quote("/work/" + item.file)})`, ...item.names.map(name => item.file.startsWith("python-module:") ? `${name} = br_module_${i}` : `${name} = br_module_${i}.${name}`)].join("\n")).join("\n")}
async def br_scenario():
${indent(scenario.body)}`,
    expression: "await br_scenario()",
  };
}

export function callHarness(input: ProbeTarget, framework: TestgenFramework, fileTree: unknown) {
  if (isScenario(input)) return scenarioHarness(input, framework, fileTree);
  const call = canonicalCall(input, framework, fileTree);
  const args = call.args.map(a => argument(a, framework)).join(", ");
  if (framework === "VITEST") return {
    imports: `import { ${call.export} as brTarget } from ${quote("../" + call.file)};`,
    expression: `await brTarget(${args})`,
  };
  const moduleName = pythonModule(call.file);
  return {
    imports: `import ast, asyncio, importlib, inspect
from pathlib import Path
br_module = importlib.import_module(${quote(moduleName)})
if Path(br_module.__file__).resolve() != Path(${quote("/work/" + call.file)}):
    raise ImportError("IMPORT_PATH")
br_target = getattr(br_module, ${quote(call.export)})
if not (inspect.isfunction(br_target) or inspect.isbuiltin(br_target)):
    raise TypeError("NEEDS_SETUP")
async def br_call(*args):
    result = br_target(*args)
    return await result if inspect.isawaitable(result) else result`,
    expression: `await br_call(${args})`,
  };
}

export type CallExample = { id: string; call: ProbeTarget; actual: string; expected: string };

export function generateCallTest(example: CallExample, framework: TestgenFramework, fileTree: unknown): GeneratedTest {
  const { imports, expression } = callHarness(example.call, framework, fileTree);
  const py = framework === "PYTEST", slug = example.id.toLowerCase().replace("-", "_");
  const target = example.call;
  const described = isScenario(target)
    ? { title: `${example.id} ${target.title}`, given: `Scenario: ${target.title}`, when: `Run the scenario with ${target.imports.map(item => item.file).join(", ")}` }
    : { title: `${example.id} ${target.export} return value`, given: `Confirmed arguments: ${target.args.join(", ")}`, when: `Call ${target.export} in ${target.file}` };
  return {
    exampleId: example.id, ...described, then: `Returns ${example.expected}`,
    actualLiteral: argument(canonicalLiteral(example.actual, framework), framework),
    expectedLiteral: argument(canonicalLiteral(example.expected, framework), framework),
    testFilePath: py ? `__bloodyroar__/test_${slug}.py` : `__bloodyroar__/${slug}.test.ts`,
    testCode: py ? `import pytest
from br_expect import br_expect
${imports}
async def br_measure():
    return ${expression}

@pytest.mark.parametrize("case", [0], ids=["[TC:{{ID}}]"])
def test_value(case):
    result = asyncio.run(br_measure())
    br_expect(result, __BR_EXPECT__)
` : `import { it } from "vitest";
import { brExpect } from "/br-reporters/br_expect.mjs";
${imports}
it("[TC:{{ID}}] return value", async () => {
  brExpect(${expression}, __BR_EXPECT__);
}, 20_000);
`,
  };
}

export function sameValue(actual: string, expected: string, framework: TestgenFramework) {
  return framework === "PYTEST" ? pythonLiteral(actual, true) === pythonLiteral(expected, true)
    : actual === expected || (actual.startsWith("{") && expected.startsWith("{") && literalMatches(actual, expected));
}

export function checkCallBrief(brief: BugBriefV2, snapshot: { fileTree: unknown; framework: TestgenFramework }) {
  const errors: string[] = [];
  for (const example of brief.examples) {
    try {
      canonicalTarget(example.call, snapshot.framework, snapshot.fileTree);
      const actual = canonicalLiteral(example.actual, snapshot.framework), expected = canonicalLiteral(example.expected, snapshot.framework);
      const confirmation = example.oracleConfirmation;
      if (example.kind === "bug" && literalTypesDiffer(actual, expected, snapshot.framework) &&
          (!confirmation || confirmation.actual !== example.actual || confirmation.expected !== example.expected)) {
        errors.push(`${example.id}: ORACLE_TYPE_CONFIRMATION: measured ${literalType(actual, snapshot.framework)}, expected ${literalType(expected, snapshot.framework)}; confirm the return contract for these exact values`);
      }
      if (sameValue(actual, expected, snapshot.framework) !== (example.kind === "guard")) errors.push(`${example.id}: expected must ${example.kind === "guard" ? "equal" : "differ from"} the measured value`);
    } catch (error) {
      errors.push(`${example.id}: ${error instanceof Error ? error.message : "Invalid call"}`);
    }
  }
  return { errors, warnings: [] };
}
