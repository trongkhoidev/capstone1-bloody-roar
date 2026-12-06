import { CallTarget, sourceFilePaths, type BugBriefV2 } from "./brief";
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

export function canonicalCall(input: CallTarget, framework: TestgenFramework, fileTree: unknown): CallTarget {
  const call = CallTarget.parse(input);
  const py = framework === "PYTEST";
  if (!sourceFilePaths(fileTree).includes(call.file) || call.file.split("/").some(s => !s || s === "." || s === "..") ||
      !(py ? /^(?:[A-Za-z_]\w*\/)*[A-Za-z_]\w*\.py$/ : /^[\w./-]+\.(?:[cm]?[jt]sx?)$/).test(call.file)) throw new Error("IMPORT_PATH");
  return { ...call, args: call.args.map(a => canonicalLiteral(a, framework)) };
}

function argument(value: string, framework: TestgenFramework) {
  if (framework === "PYTEST") return `ast.literal_eval(${quote(value)})`;
  if (value.startsWith("{") || value.startsWith("[")) return `JSON.parse(${quote(value)})`;
  return value.startsWith('"') ? quote(JSON.parse(value)) : value;
}

export function callHarness(input: CallTarget, framework: TestgenFramework, fileTree: unknown) {
  const call = canonicalCall(input, framework, fileTree);
  const args = call.args.map(a => argument(a, framework)).join(", ");
  if (framework === "VITEST") return {
    imports: `import { ${call.export} as brTarget } from ${quote("../" + call.file)};`,
    expression: `await brTarget(${args})`,
  };
  const moduleName = call.file.replace(/^src\//, "").replace(/\.py$/, "").replace(/\/__init__$/, "").replaceAll("/", ".");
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

export function generateCallTest(example: BugBriefV2["examples"][number], framework: TestgenFramework, fileTree: unknown): GeneratedTest {
  const { imports, expression } = callHarness(example.call, framework, fileTree);
  const py = framework === "PYTEST", slug = example.id.toLowerCase().replace("-", "_");
  const title = `${example.id} ${example.call.export} return value`;
  return {
    exampleId: example.id, title, given: `Confirmed arguments: ${example.call.args.join(", ")}`, when: `Call ${example.call.export} in ${example.call.file}`, then: `Returns ${example.expected}`,
    actualLiteral: argument(canonicalLiteral(example.actual, framework), framework),
    expectedLiteral: argument(canonicalLiteral(example.expected, framework), framework),
    testFilePath: py ? `__bloodyroar__/test_${slug}.py` : `__bloodyroar__/${slug}.test.ts`,
    testCode: py ? `import pytest
${imports}
async def br_measure():
    return ${expression}

def br_same(a, b):
    if type(a) is not type(b):
        return False
    if isinstance(a, (list, tuple)):
        return len(a) == len(b) and all(br_same(x, y) for x, y in zip(a, b))
    if isinstance(a, dict):
        return len(a) == len(b) and all(any(br_same(k, j) and br_same(v, b[j]) for j in b) for k, v in a.items())
    if isinstance(a, (set, frozenset)):
        return len(a) == len(b) and all(any(br_same(x, y) for y in b) for x in a)
    return a == b

@pytest.mark.parametrize("case", [0], ids=["[TC:{{ID}}]"])
def test_value(case):
    result = asyncio.run(br_measure())
    expected = __BR_EXPECT__
    assert br_same(result, expected), f"{result!r} != {expected!r}"
` : `import { it, expect } from "vitest";
${imports}
it("[TC:{{ID}}] return value", async () => {
  expect(${expression}).toEqual(__BR_EXPECT__);
});
`,
  };
}

export function checkCallBrief(brief: BugBriefV2, snapshot: { fileTree: unknown; framework: TestgenFramework }) {
  const errors: string[] = [];
  for (const example of brief.examples) {
    try {
      canonicalCall(example.call, snapshot.framework, snapshot.fileTree);
      const actual = canonicalLiteral(example.actual, snapshot.framework), expected = canonicalLiteral(example.expected, snapshot.framework);
      const equal = snapshot.framework === "PYTEST" ? pythonLiteral(actual, true) === pythonLiteral(expected, true)
        : actual === expected || (actual.startsWith("{") && expected.startsWith("{") && literalMatches(actual, expected));
      if (equal !== (example.kind === "guard")) errors.push(`${example.id}: expected must ${example.kind === "guard" ? "equal" : "differ from"} the measured value`);
    } catch (error) {
      errors.push(`${example.id}: ${error instanceof Error ? error.message : "Invalid call"}`);
    }
  }
  return { errors, warnings: [] };
}
