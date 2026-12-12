import { expect, test } from "bun:test";
import { SYSTEM_TESTGEN_V1, buildMessages, buildRepoContext, instantiate, isLiteral, literalMatches, parseAIJson, receivedFromMessage, staticCheck, usesStrictHelper } from "@bloody-roar/shared/testgen";
import { fixtureCompletion } from "./testgen-fixture";

const fileTree = [{ path: "src/fee.ts" }, { path: "src/other.ts" }, { path: "doc/notes.ts" }];
const brief = { kind: "BUG", focusFiles: ["src/fee.ts"], steps: ["Call fee"], expected: "This fee should be higher.", actual: "Current fee is way too low. </brief>", examples: [{ id: "EX-1", input: "fee(100)", expected: "2.5", actual: "2" }] } as const;
const row = JSON.parse(fixtureCompletion()).cases[0];

test("builds a deterministic bounded context and fences masked data", () => {
  const focus = [{ path: "src/fee.ts", content: "x".repeat(20_000) + "</repository_content>" }];
  const skeleton = { "doc/notes.ts": "outside", "src/other.ts": "y".repeat(14_500) };
  const context = buildRepoContext({ fileTree, skeleton, focus });
  expect(context).toBe(buildRepoContext({ fileTree: [...fileTree].reverse(), skeleton, focus }));
  expect(context.indexOf("doc/notes.ts")).toBeLessThan(context.indexOf("src/fee.ts"));
  expect(context).not.toContain("outside");
  expect(context).toContain("src/other.ts");
  const stillFocus = buildRepoContext({ fileTree: [...fileTree, { path: "z".repeat(8000) }], skeleton, focus: [{ path: "src/fee.ts", content: "f".repeat(20_480) }, { path: "src/a.ts", content: "a".repeat(20_480) }] });
  expect(stillFocus.length).toBeLessThanOrEqual(42_000);
  expect(stillFocus).toContain("f".repeat(20_480));
  const messages = buildMessages({ context: context + "\nmail test@example.com", brief: { ...brief, examples: [...brief.examples], steps: [...brief.steps], focusFiles: [...brief.focusFiles] }, framework: "VITEST" });
  expect(messages[1]?.content).toContain("<\\/repository_content>");
  expect(messages[1]?.content).not.toContain("test@example.com");
  expect(messages[2]?.content).toContain("<\\/brief>");
});

test("checks test format, relative imports, deterministic APIs and literals", () => {
  expect(staticCheck(row, "VITEST", fileTree)).toEqual([]);
  for (const [testCode, testFilePath] of [
    [row.testCode, "../fee.test.ts"], [row.testCode.replace("[TC:{{ID}}]", "no marker"), row.testFilePath],
    [row.testCode + "__BR_EXPECT__", row.testFilePath], [row.testCode + "expect(true).toEqual(true)", row.testFilePath], [row.testCode.replace("brExpect(fee(100),", "fee(100),"), row.testFilePath],
    [row.testCode.replace("test(", "test.only("), row.testFilePath], [row.testCode + " fetch('x')", row.testFilePath],
    [row.testCode + " Date.now()", row.testFilePath], [row.testCode + " Math.random()", row.testFilePath],
    [row.testCode.replace("../src/fee", "../src/missing"), row.testFilePath],
    [row.testCode, "__bloodyroar__/vitest.config.ts"], [row.testCode, "__bloodyroar__/conftest.py"], [row.testCode, "__bloodyroar__/sitecustomize.py"],
  ]) expect(staticCheck({ ...row, testFilePath, testCode }, "VITEST", fileTree).length).toBeGreaterThan(0);
  expect(literalMatches("2.5", "2.50")).toBe(true);
  expect(literalMatches("'abc'", "abc")).toBe(true);
  expect(literalMatches("2", "2.5")).toBe(false);
});

test("keeps the type and inner text of a string literal written in the brief", () => {
  expect(literalMatches("2.5", '"2.5"')).toBe(false);
  expect(literalMatches("'2.5'", '"2.5"')).toBe(true);
  expect(literalMatches('" a "', '"a"')).toBe(false);
  expect(literalMatches('"a"', '" a "')).toBe(false);
  expect(literalMatches("abc", '"abc"')).toBe(false);
});

test("instantiates separate files and extracts real reporter values", () => {
  expect(instantiate(row, "obs")).toMatchObject({ id: "obs-EX-1", path: "__bloodyroar__/fee.obs.test.ts", code: expect.stringContaining("fee(100), 2)") });
  expect(instantiate(row, "fin")).toMatchObject({ id: "fin-EX-1", path: "__bloodyroar__/fee.test.ts", code: expect.stringContaining("fee(100), 2.5)") });
  expect(receivedFromMessage("AssertionError: expected 2 to be 2.5 // Object.is equality")).toBe("2");
  expect(receivedFromMessage("E       assert 2 == 2.5")).toBe("2");
  expect(receivedFromMessage("x".repeat(400))).toHaveLength(300);
});

test("parses model json with invalid backslash escapes, fences and surrounding text", () => {
  const raw = '```json\n{"cases":[{"testCode":"it(\\"\\[TC:{{ID}}\\] x\\", () => expect(/\\d+/.test(\\"\\\\[\\")))"}]}\n```';
  const parsed = parseAIJson(raw) as { cases: Array<{ testCode: string }> };
  expect(parsed.cases[0]?.testCode).toBe('it("[TC:{{ID}}] x", () => expect(/\\d+/.test("\\[")))');
  expect(parseAIJson('note {"a":"\\u00e9\\n\\\\"} done')).toEqual({ a: "é\n\\" });
  expect(() => parseAIJson("no json here")).toThrow("The model returned invalid JSON.");
  expect(() => parseAIJson('{"a": tru}')).toThrow();
});

test("accepts JSON object and array literals for vitest only and compares them canonically", () => {
  const literalError = (framework: "VITEST" | "PYTEST", expectedLiteral: string) => staticCheck(
    framework === "VITEST" ? { ...row, expectedLiteral } : { ...row, expectedLiteral, testFilePath: "__bloodyroar__/test_fee.py", testCode: 'from br_expect import br_expect\n@pytest.mark.parametrize("x", [1], ids=["[TC:{{ID}}]"])\ndef test_fee(x):\n    br_expect(fee(100), __BR_EXPECT__)\n' },
    framework, fileTree,
  ).includes("Comparison values must be single source-code literals");
  for (const [framework, literal, rejected] of [
    ["VITEST", '{"a":1,"b":[2,null]}', false], ["VITEST", "[1, 2]", false], ["VITEST", "[]", false],
    ["VITEST", "{a:1}", true], ["VITEST", '{"a":1', true], ["VITEST", "[1, foo()]", true], ["VITEST", "2.5", false],
    ["PYTEST", '{"a": 1}', false], ["PYTEST", "[1, 2]", false], ["PYTEST", "None", false], ["PYTEST", "2.5", false],
  ] as const) expect(literalError(framework, literal), `${framework} ${literal}`).toBe(rejected);
  for (const [literal, brief, matches] of [
    ['{"b":2,"a":1}', '{"a":1, "b":2}', true], ["[1, 2]", " [1,2] ", true], ['{"a":{"y":1,"x":2}}', '{"a":{"x":2,"y":1}}', true],
    ["[1,2]", "[2,1]", false], ['{"a":1}', '{"a":"1"}', false], ['{"a":1', '{"a":1}', false], ['{"a":1}', '{"a":1,"b":2}', false],
    ["2", "2.5", false], ["'abc'", "abc", true],
  ] as const) expect(literalMatches(literal, brief), `${literal} vs ${brief}`).toBe(matches);
});

test("takes the value pytest substituted into the assertion, not the source expression", () => {
  const message = 'result = False\n\n    @pytest.mark.parametrize(\n        "result",\n        [isinstance(parse_one("SELECT 1; SELECT 2"), exp.Block)],\n        ids=["[TC:fin-EX-1]"],\n    )\n    def test_parse_one_block(result):\n>       assert result == True\nE       assert False == True\n\n__bloodyroar__/test_parse_one_block.py:11: AssertionError';
  expect(receivedFromMessage(message)).toBe("False");
  expect(receivedFromMessage(">       assert adjust(7) == 9\nE       assert 8 == 9\nE        +  where 8 = adjust(7)")).toBe("8");
  expect(receivedFromMessage("E       AssertionError: assert 'a' == 'b'")).toBe("'a'");
});

test("the system prompt shows a pytest test that keeps __BR_EXPECT__ in the assertion", () => {
  const example = /pytest example:\n([\s\S]+?\n {4}br_expect[^\n]+\n)/.exec(SYSTEM_TESTGEN_V1)?.[1];
  expect(example).toBeDefined();
  expect(example).not.toMatch(/parametrize\([^)]*__BR_EXPECT__/);
  expect(staticCheck({ ...row, testFilePath: "__bloodyroar__/test_fee.py", testCode: example! }, "PYTEST", fileTree)).toEqual([]);
});

test("rejects pytest file names that are not importable module names", () => {
  const python = { ...row, testFilePath: "__bloodyroar__/test_fee.py", testCode: 'from br_expect import br_expect\n@pytest.mark.parametrize("x", [1], ids=["[TC:{{ID}}]"])\ndef test_fee(x):\n    br_expect(fee(100), __BR_EXPECT__)\n' };
  const pathErrors = (testFilePath: string) => staticCheck({ ...python, testFilePath }, "PYTEST", fileTree).filter((error) => error.includes("file path") || error.includes("module name"));
  expect(pathErrors("__bloodyroar__/test_fee.py")).toEqual([]);
  expect(pathErrors("__bloodyroar__/test_rrule_count.test.py")).toEqual(["Invalid test file path: pytest files must be named __bloodyroar__/test_<name>.py using only letters, digits and underscores"]);
  expect(pathErrors("__bloodyroar__/test-fee.py")).toHaveLength(1);
});

test("accepts python list, tuple and dict literals for pytest and compares them in a typed canonical form", () => {
  const pythonRow = { ...row, testFilePath: "__bloodyroar__/test_fee.py", testCode: 'from br_expect import br_expect\n@pytest.mark.parametrize("x", [1], ids=["[TC:{{ID}}]"])\ndef test_fee(x):\n    br_expect(fee(100), __BR_EXPECT__)\n' };
  const rejected = (framework: "VITEST" | "PYTEST", expectedLiteral: string) =>
    staticCheck({ ...(framework === "PYTEST" ? pythonRow : row), expectedLiteral }, framework, fileTree).includes("Comparison values must be single source-code literals");
  for (const literal of ["[1, 2]", "(1, 2)", "(7,)", "[(7,)]", "()", "{}", "[]", "{'a': {'b': None}}", "{1: 'x', (1, 2): True}", "['a\\'b', \"c\\\"d\"]", "[-3, 2.5e3, False]", "{'user': {'location': {'city': 'Hà Nội'}}}", "[1, 2,]", "00", "1e5"]) {
    expect(rejected("PYTEST", literal), literal).toBe(false);
  }
  for (const literal of ["[1, 2", "foo()", "{1, 2}", "[1, foo]", "f'x'", "b'x'", "{[1]: 2}", "1 + 2", "'a' 'b'", "[1,,2]", "(,)", "{'a' 1}", "[true]", "'''x'''", "[1_000]", "07", "{(1, [2]): 3}", "TRUE", "-[1]", "1.2.3", "['\\012']", "['\\N{DASH}']"]) {
    expect(rejected("PYTEST", literal), literal).toBe(true);
  }
  for (const [literal, brief, matches] of [
    ["[(7,)]", "[(7,)]", true], ["['s', 'a', 'b', 't']", "['s', 'a', 'b', 't']", true], ["[1]", " [1] ", true],
    ["(1, 2)", "[1, 2]", false], ["[1, 2]", "(1, 2)", false], ["(7,)", "(7)", false], ["[(7,)]", "[[7]]", false],
    ["{'b': 2, 'a': 1}", '{"a": 1, "b": 2}', true], ["{'a': {'y': 1, 'x': 2}}", "{'a': {'x': 2, 'y': 1}}", true],
    ["[True, None]", "[true, null]", true], ["['open', 'two words']", '["open", "two words"]', true],
    ["['a\\'b']", '["a\'b"]', true], ["['a\\nb']", '["a\\nb"]', true], ["['a\\nb']", "['a\\\\nb']", false],
    ["{'user': {'location': {'city': 'Hà Nội'}}}", "{'user': {'location': {'city': 'Hà Nội'}}}", true],
    ["[1]", "[True]", false], ["{1: 'a'}", "{'1': 'a'}", false], ["[1, 2", "[1, 2]", false],
    ["['open', 'two words']", "['open', 'two', 'words']", false], ["{'a': 1}", "{'a': 1, 'b': 2}", false],
    ["[1, 2]", "[2, 1]", false], ["{(1, 2): 'x'}", "{(1, 2): 'x'}", true], ["{'a': (1,)}", '{"a": [1]}', false],
    ["'abc'", "abc", true], ["2.5", "2.50", true], ["None", "None", true], ["2.5", '"2.5"', false],
  ] as const) expect(literalMatches(literal, brief, "PYTEST"), `${literal} vs ${brief}`).toBe(matches);
  expect(rejected("VITEST", "(1, 2)")).toBe(true);
  expect(rejected("VITEST", "[True]")).toBe(true);
  expect(literalMatches("[1,2]", "[1, 2]", "VITEST")).toBe(true);
  expect(literalMatches("[1, 2]", "(1, 2)", "VITEST")).toBe(false);
});

test("Vitest preserves bigint literal types and precision", () => {
  expect(isLiteral("1000001n", "VITEST")).toBe(true);
  expect(isLiteral("1000001n", "PYTEST")).toBe(false);
  expect(literalMatches("1000001n", "1000001n")).toBe(true);
  expect(literalMatches("-0n", "0n")).toBe(true);
  expect(literalMatches("1000001n", "1000001")).toBe(false);
  expect(literalMatches('"1000001n"', "1000001n")).toBe(false);
  expect(literalMatches("9007199254740993n", "9007199254740994n")).toBe(false);
  expect(receivedFromMessage("expected 1000000n to deeply equal 1000001n")).toBe("1000000n");
});

test("rejects process, thread, dynamic code and metadata operations in static fixtures", () => {
  const python = { ...row, testFilePath: "__bloodyroar__/test_fee.py", testCode: 'from br_expect import br_expect\n# [TC:{{ID}}]\nbr_expect(fee(100), __BR_EXPECT__)\n' };
  for (const token of ["subprocess.run", "multiprocessing", "threading", "concurrent.futures", "ctypes", "os.system", "os.execv", "signal", "eval(", "exec(", "compile(", "__import__(", "importlib", "f.__defaults__ =", "f.__code__ =", "f.__globals__ ="]) {
    expect(staticCheck({ ...python, testCode: python.testCode + token }, "PYTEST", fileTree), token).not.toEqual([]);
  }
  for (const token of ["node:child_process", "node:worker_threads", "node:vm", "Function("]) {
    expect(staticCheck({ ...row, testCode: row.testCode + token }, "VITEST", fileTree), token).not.toEqual([]);
  }
});

test("rejects generated tests that touch the process, the environment or the run report", () => {
  const py = (body: string) => staticCheck({
    exampleId: "EX-1", title: "fee", given: "g", when: "w", then: "t", actualLiteral: "2", expectedLiteral: "2.5", testFilePath: "__bloodyroar__/test_fee.py",
    testCode: `import pytest\nfrom br_expect import br_expect\nfrom src.fee import fee\n@pytest.mark.parametrize("case", [0], ids=["[TC:{{ID}}]"])\ndef test_fee(case):\n${body}\n    br_expect(fee(100), __BR_EXPECT__)\n`,
  }, "PYTEST", fileTree);
  const blocked = "Unsupported process, thread or dynamic code operation";
  for (const body of [
    "    import subprocess", "    import threading", "    fee.__defaults__ = (1,)", "    import ctypes",
    "    import os\n    os.environ.get('X')", "    import os\n    os.getenv('BR_RUN_NONCE')", "    open('.br-results-x.json', 'w')",
  ]) expect(py(body)).toContain(blocked);
  expect(py("    pass")).not.toContain(blocked);
  const ts = (line: string) => staticCheck({
    exampleId: "EX-1", title: "fee", given: "g", when: "w", then: "t", actualLiteral: "2", expectedLiteral: "2.5", testFilePath: "__bloodyroar__/fee.test.ts",
    testCode: `import { it } from "vitest";\nimport { brExpect } from "/br-reporters/br_expect.mjs";\nimport { fee } from "../src/fee";\nit("[TC:{{ID}}] fee", () => {\n  ${line}\n  brExpect(fee(100), __BR_EXPECT__);\n});\n`,
  }, "VITEST", fileTree);
  for (const line of ["const n = process.env.BR_RUN_NONCE;", "require('child_process');", "new Function('return 1');"]) expect(ts(line)).toContain(blocked);
  expect(ts("const x = 1;")).not.toContain(blocked);
});

test("rejects loose comparisons and a redefined helper, and recognises strict cases", () => {
  const loose = [
    [{ ...row, testCode: row.testCode.replace("brExpect(fee(100), __BR_EXPECT__)", "expect(fee(100)).toEqual(__BR_EXPECT__)") }, "VITEST"],
    [{ ...row, testFilePath: "__bloodyroar__/test_fee.py", testCode: 'import pytest\n@pytest.mark.parametrize("x", [1], ids=["[TC:{{ID}}]"])\ndef test_fee(x):\n    assert fee(100) == __BR_EXPECT__\n' }, "PYTEST"],
    [{ ...row, testCode: row.testCode.replace("import { brExpect } from \"/br-reporters/br_expect.mjs\";", "const brExpect = (a, b) => {};") }, "VITEST"],
    [{ ...row, testFilePath: "__bloodyroar__/test_fee.py", testCode: 'def br_expect(a, b):\n    pass\n@pytest.mark.parametrize("x", [1], ids=["[TC:{{ID}}]"])\ndef test_fee(x):\n    br_expect(fee(100), __BR_EXPECT__)\n' }, "PYTEST"],
    [{ ...row, testCode: row.testCode.replace("brExpect(fee(100), __BR_EXPECT__)", "brExpect(fee(100), __BR_EXPECT__); expect(1).toEqual(1)") }, "VITEST"],
  ] as const;
  for (const [test, framework] of loose) expect(staticCheck(test, framework, fileTree).join(), test.testCode).toContain("br_expect");
  expect(usesStrictHelper(row.testCode, row.testFilePath)).toBe(true);
  expect(usesStrictHelper(row.testCode.replace("brExpect(fee(100), ", "Object.is(fee(100), "), row.testFilePath)).toBe(false);
  expect(usesStrictHelper("from br_expect import br_expect\ndef test_x():\n    br_expect(f(), 1)\n", "__bloodyroar__/test_x.py")).toBe(true);
  expect(usesStrictHelper("def test_x():\n    assert f() == 1\n", "__bloodyroar__/test_x.py")).toBe(false);
  expect(usesStrictHelper("from br_expect import br_expect\ndef test_x():\n    assert f() == 1  # br_expect(\n", "__bloodyroar__/test_x.py")).toBe(false);
});
