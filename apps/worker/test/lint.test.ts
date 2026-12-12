import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { lintPatch } from "../src/runner/lint";
import { command } from "../src/runner/command";

async function snapshot(files: Record<string, string>) {
  const root = await mkdtemp(path.join(tmpdir(), "br-lint-test-")), source = path.join(root, "source");
  await mkdir(source);
  for (const [name, text] of Object.entries(files)) { await mkdir(path.dirname(path.join(source, name)), { recursive: true }); await writeFile(path.join(source, name), text); }
  const snapshotPath = path.join(root, "base.tar.gz");
  expect((await command(["tar", "czf", snapshotPath, "-C", source, "."], root)).code).toBe(0);
  return { root, snapshotPath };
}

test.skipIf(!process.env.DOCKER_TESTS)("ruff reports an unused import added by the patch and ignores one outside it", async () => {
  const { root, snapshotPath } = await snapshot({ "src/a.py": "import json\nimport sys\nprint(sys.argv)\n", "pyproject.toml": '[tool.ruff.lint]\nselect = ["ALL"]\n' });
  try {
    const patch = "diff --git a/src/a.py b/src/a.py\n--- a/src/a.py\n+++ b/src/a.py\n@@ -1,3 +1,4 @@\n import json\n import sys\n+import os\n print(sys.argv)\n";
    const result = await lintPatch({ snapshotPath, patch });
    expect(result.tool).toBe("ruff");
    expect(result.findings).toMatchObject([{ file: "src/a.py", line: 3, rule: "F401" }]);
    expect(result.findings).toHaveLength(1);
  } finally { await rm(root, { recursive: true, force: true }); }
}, 180_000);

test.skipIf(!process.env.DOCKER_TESTS)("biome reports an unused import added by the patch and ignores one outside it", async () => {
  const { root, snapshotPath } = await snapshot({ "src/a.ts": 'import { old } from "./old";\nexport const a = 1;\n', "biome.json": '{"linter":{"enabled":false}}' });
  try {
    const patch = 'diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1,2 +1,3 @@\n import { old } from "./old";\n+import { extra } from "./extra";\n export const a = 1;\n';
    const result = await lintPatch({ snapshotPath, patch });
    expect(result.tool).toBe("biome");
    expect(result.findings).toMatchObject([{ file: "src/a.ts", line: 2, rule: "lint/correctness/noUnusedImports" }]);
    expect(result.findings).toHaveLength(1);
  } finally { await rm(root, { recursive: true, force: true }); }
}, 180_000);

test.skipIf(!process.env.DOCKER_TESTS)("ruff keeps added lines across hunks applied at positive and negative offsets", async () => {
  const { root, snapshotPath } = await snapshot({
    "src/a.py": "# leading\n\nimport decimal\nimport math\nimport os\nimport sys\n# first hunk\n\n# another region\n\n\nimport pathlib\n# second hunk\n\nprint(math.pi, os.name, sys.argv, pathlib.Path)\n",
    "src/b.py": "import typing\nimport math\nprint(math.pi)\n",
  });
  try {
    const patch = `diff --git a/src/a.py b/src/a.py
--- a/src/a.py
+++ b/src/a.py
@@ -2,2 +2,3 @@
 import sys
+import json
 # first hunk
@@ -9,2 +10,3 @@
 import pathlib
+import re
 # second hunk
diff --git a/src/b.py b/src/renamed.py
rename from src/b.py
rename to src/renamed.py
--- a/src/b.py
+++ b/src/renamed.py
@@ -4,2 +4,3 @@
 import math
+import os
 print(math.pi)
`;
    const result = await lintPatch({ snapshotPath, patch });
    expect(result.findings).toMatchObject([
      { file: "src/a.py", line: 7, rule: "F401" },
      { file: "src/a.py", line: 14, rule: "F401" },
      { file: "src/renamed.py", line: 3, rule: "F401" },
    ]);
  } finally { await rm(root, { recursive: true, force: true }); }
}, 180_000);
