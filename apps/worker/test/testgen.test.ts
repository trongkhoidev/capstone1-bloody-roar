import { expect, test } from "bun:test";
import { buildMessages, buildRepoContext, instantiate, literalMatches, receivedFromMessage, staticCheck } from "@bloody-roar/shared/testgen";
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
    [row.testCode + "__BR_EXPECT__", row.testFilePath], [row.testCode + "expect(true).toEqual(true)", row.testFilePath], [row.testCode.replace("expect(fee(100)).toEqual", "fee"), row.testFilePath],
    [row.testCode.replace("test(", "test.only("), row.testFilePath], [row.testCode + " fetch('x')", row.testFilePath],
    [row.testCode + " Date.now()", row.testFilePath], [row.testCode + " Math.random()", row.testFilePath],
    [row.testCode.replace("../src/fee", "../src/missing"), row.testFilePath],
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
  expect(instantiate(row, "obs")).toMatchObject({ id: "obs-EX-1", path: "__bloodyroar__/fee.obs.test.ts", code: expect.stringContaining("toEqual(2)") });
  expect(instantiate(row, "fin")).toMatchObject({ id: "fin-EX-1", path: "__bloodyroar__/fee.test.ts", code: expect.stringContaining("toEqual(2.5)") });
  expect(receivedFromMessage("AssertionError: expected 2 to be 2.5 // Object.is equality")).toBe("2");
  expect(receivedFromMessage("E       assert 2 == 2.5")).toBe("2");
  expect(receivedFromMessage("x".repeat(400))).toHaveLength(300);
});
