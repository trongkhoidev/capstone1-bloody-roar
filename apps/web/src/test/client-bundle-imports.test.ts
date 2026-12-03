// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const root = path.resolve(__dirname, "../components");
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? files(path.join(dir, entry.name)) : /\.tsx?$/.test(entry.name) ? [path.join(dir, entry.name)] : []);

it("keeps Node-only shared modules out of browser components", () => {
  const offenders = files(root).filter((file) => {
    const source = readFileSync(file, "utf8");
    return /^"use client"/.test(source) && /^import (?!type\b)[^\n]*"@bloody-roar\/shared\/testgen"/m.test(source);
  });
  expect(offenders.map((file) => path.relative(root, file))).toEqual([]);
});
