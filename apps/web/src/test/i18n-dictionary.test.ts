import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { TestCasePriority } from "@bloody-roar/database";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { vi as vietnamese } from "@/lib/i18n";
import { en } from "@/lib/i18n/en";

const componentsDir = join(process.cwd(), "src/components");
const placeholders = (text: string) => new Set(text.match(/\{\w+\}/g) ?? []);

function literals(node: ts.Expression): string[] {
  if (ts.isStringLiteralLike(node)) return [node.text];
  if (ts.isParenthesizedExpression(node)) return literals(node.expression);
  if (ts.isConditionalExpression(node)) return [...literals(node.whenTrue), ...literals(node.whenFalse)];
  if (ts.isBinaryExpression(node)) return [...literals(node.left), ...literals(node.right)];
  return [];
}

function translatedTexts(file: string) {
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && ["t", "rich"].includes(node.expression.text) && node.arguments[0]) found.push(...literals(node.arguments[0]));
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

describe("Vietnamese dictionary", () => {
  it("covers every text the components translate", () => {
    const files = readdirSync(componentsDir, { recursive: true, encoding: "utf8" }).filter((name) => /^[^.].*\/[^.][^/]*\.tsx$/.test(name));
    const texts = files.flatMap((name) => translatedTexts(join(componentsDir, name))).filter((text) => /[A-Za-z]{2}/.test(text) && !text.startsWith("https://"));
    expect(texts.length).toBeGreaterThan(900);
    expect([...new Set(texts)].filter((text) => !Object.hasOwn(vietnamese, text))).toEqual([]);
  });

  it("covers labels that are built at run time", () => {
    const texts = ["NEUTRAL", ...Object.values(TestCasePriority).map((priority) => priority.toLowerCase()), ...["given", "when", "then"].map((field) => `New criterion ${field}`)];
    expect(texts.filter((text) => !Object.hasOwn(vietnamese, text))).toEqual([]);
  });

  it("only uses placeholders that exist in the English text", () => {
    const wrong = Object.entries(vietnamese).filter(([key, translation]) => {
      const source = placeholders(Object.hasOwn(en, key) ? en[key as keyof typeof en] : key);
      return [...placeholders(translation)].some((name) => !source.has(name));
    });
    expect(wrong).toEqual([]);
  });
});
