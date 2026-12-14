import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const rules = (css: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: m[1]!.trim(), body: m[2]! }));
const declarations = (body: string): Record<string, string> => Object.fromEntries(body.split(";").map((d) => d.split(/:(.*)/s).map((s) => s.trim())).filter(([p, v]) => p && v));

const design = rules(read("../styles/claude-design.css"));
const tokens = (selectorStart: string): Record<string, string> => Object.fromEntries(
  Object.entries(declarations(design.find((r) => r.selector.startsWith(selectorStart))!.body)).filter(([p]) => p.startsWith("--")),
);
const themes = { light: tokens(":root"), dark: tokens("html.dark") };

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

describe("text selection colours (US-175)", () => {
  const global = rules(read("../app/globals.css")).filter((r) => r.selector === "::selection");
  const effective = declarations(global.map((r) => r.body).join(";"));
  const token = (property: string) => effective[property]?.match(/^var\(--([\w-]+)\)$/)?.[1];

  it("has one global ::selection rule whose final background and colour are design tokens", () => {
    expect(global).toHaveLength(1);
    expect(token("background-color")).toBeDefined();
    expect(token("color")).toBeDefined();
  });

  it.each(Object.keys(themes) as Array<keyof typeof themes>)("keeps selected text readable in %s theme", (theme) => {
    const background = themes[theme][`--${token("background-color")}`], text = themes[theme][`--${token("color")}`];
    expect(background).toMatch(/^#[0-9a-fA-F]{6}$/);
    expect(text).toMatch(/^#[0-9a-fA-F]{6}$/);
    expect(contrast(background!, text!)).toBeGreaterThanOrEqual(4.5);
  });
});
