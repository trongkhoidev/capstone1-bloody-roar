import { expect, test } from "bun:test";
import { addedLines, lintTool, onlyAddedLines } from "@bloody-roar/shared/lint-patch";

const patch = `diff --git a/src/a.py b/src/a.py
--- a/src/a.py
+++ b/src/a.py
@@ -1,2 +1,3 @@
 import sys
+import os
 print(sys.argv)
@@ -10,0 +12,2 @@ def f():
+x = 1
+y = 2
diff --git a/old.ts b/new.ts
--- a/old.ts
+++ b/new.ts
@@ -1 +1 @@
-const a = 1;
+const a = 2;
diff --git a/gone.ts b/gone.ts
--- a/gone.ts
+++ /dev/null
@@ -1 +0,0 @@
-x
`;

test("collects added line numbers per file from the hunks", () => {
  const lines = addedLines(patch);
  expect([...lines.keys()]).toEqual(["src/a.py", "new.ts"]);
  expect([...lines.get("src/a.py")!]).toEqual([2, 12, 13]);
  expect([...lines.get("new.ts")!]).toEqual([1]);
});

test("picks the lint tool by extension", () => {
  expect(["a.ts", "a.tsx", "a.mjs", "a.py", "a.md"].map(lintTool)).toEqual(["biome", "biome", "biome", "ruff", null]);
});

test("drops findings outside added lines", () => {
  const added = addedLines(patch);
  const kept = onlyAddedLines([
    { file: "src/a.py", line: 1, rule: "F401", message: "old", severity: "warning" },
    { file: "src/a.py", line: 2, rule: "F401", message: "new", severity: "warning" },
    { file: "other.py", line: 2, rule: "F401", message: "x", severity: "warning" },
  ], added);
  expect(kept.map((f) => f.message)).toEqual(["new"]);
});

test("matches findings for paths Git quotes with UTF-8 octal bytes", () => {
  const patch = String.raw`diff --git "a/src/caf\303\251.py" "b/src/caf\303\251.py"
--- "a/src/caf\303\251.py"
+++ "b/src/caf\303\251.py"
@@ -1 +1,2 @@
 print("hello")
+import os`;
  const finding = { file: "src/café.py", line: 2, rule: "F401", message: "unused import", severity: "warning" as const };
  expect(onlyAddedLines([finding], addedLines(patch))).toEqual([finding]);
});

test("counts an empty line inside a hunk as context", () => {
  const lines = addedLines(`diff --git a/a.py b/a.py
--- a/a.py
+++ b/a.py
@@ -1,3 +1,4 @@
 x = 1

+y = 2
 z = 3
diff --git a/b.py b/b.py
--- a/b.py
+++ b/b.py
@@ -1 +1,2 @@
 a = 1
+b = 2
`);
  expect([...lines.keys()]).toEqual(["a.py", "b.py"]);
  expect([...lines.get("a.py")!]).toEqual([3]);
  expect([...lines.get("b.py")!]).toEqual([2]);
});
