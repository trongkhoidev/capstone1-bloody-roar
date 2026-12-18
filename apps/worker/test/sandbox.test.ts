import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { validTestPath } from "@bloody-roar/shared/test-runner";
import { completeResults, parseJunit, parseVitest, prepareDependencies, runInSandbox } from "../src/runner/sandbox";
import { command } from "../src/runner/command";

test("parses vitest results and never counts a missing or skipped test as passed", () => {
  const results = parseVitest(JSON.stringify({ testResults: [{ assertionResults: [{ fullName: "[TC:a] fixes the bug", status: "passed" }, { fullName: "[TC:b] regression", status: "pending" }] }] }));
  expect(completeResults(["a", "b", "missing"], results).map((r) => r.status)).toEqual(["passed", "skipped", "failed"]);
  expect(validTestPath("__bloodyroar__/../secret.test.ts")).toBe(false);
  expect(validTestPath("/tmp/a.test.ts")).toBe(false);
});
test("parses pytest JUnit failures and skips", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "br-junit-"));
  try {
    const file = path.join(dir, "report.xml");
    await writeFile(file, '<testsuite><testcase name="test_fix[TC:a]"/><testcase name="test_fail[TC:b]"><failure>wrong</failure></testcase><testcase name="test_skip[TC:c]"><skipped/></testcase></testsuite>');
    expect((await parseJunit(file)).map((r) => r.status)).toEqual(["passed", "failed", "skipped"]);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
test.skipIf(!process.env.DOCKER_TESTS)("a passing test added by the patch cannot affect locked red tests", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "br-locked-tests-")), source = path.join(root, "source");
  try {
    await mkdir(source);
    await writeFile(path.join(source, "package.json"), JSON.stringify({ type: "module", devDependencies: { vitest: "2.1.9" } }));
    const snapshotPath = path.join(root, "base.tar.gz"), patchPath = path.join(root, "evil.patch");
    expect((await command(["tar", "czf", snapshotPath, "-C", source, "."], root)).code).toBe(0);
    await writeFile(patchPath, 'diff --git a/__bloodyroar__/evil.test.ts b/__bloodyroar__/evil.test.ts\nnew file mode 100644\n--- /dev/null\n+++ b/__bloodyroar__/evil.test.ts\n@@ -0,0 +1 @@\n+import {test,expect} from "vitest"; test("[TC:evil] always passes",()=>{ console.log("EVIL_TEST_EXECUTED"); expect(true).toBe(true); });\n');
    const result = await runInSandbox({ snapshotPath, patchPath, framework: "VITEST", installCommand: "", files: [
      { id: "red", path: "__bloodyroar__/locked.test.ts", code: 'import {test,expect} from "vitest"; test("[TC:red] locked red",()=>expect(1).toBe(2));' },
      { id: "clean", path: "__bloodyroar__/quoted dir/clean's.test.ts", code: 'import {test,expect} from "vitest"; import {existsSync} from "node:fs"; test("[TC:clean] only locked files remain",()=>expect(existsSync("__bloodyroar__/evil.test.ts")).toBe(false));' },
    ] });
    expect(result.status, result.log).toBe("failed");
    expect(result.results).toMatchObject([{ testCaseId: "red", status: "failed" }, { testCaseId: "clean", status: "passed" }]);
    expect(result.log).not.toContain("EVIL_TEST_EXECUTED");
  } finally { await rm(root, { recursive: true, force: true }); }
}, 300_000);
test.skipIf(!process.env.DOCKER_TESTS)("sandbox runs as the worker user and removes the dependencies it installs", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "br-owner-")), source = path.join(root, "source"), runs = path.join(root, "runs");
  const previous = process.env.TMPDIR;
  const [uid, gid] = process.getuid?.() ? [process.getuid!(), process.getgid?.() || 1000] : [1000, 1000];
  try {
    await mkdir(source);
    await mkdir(runs);
    await writeFile(path.join(source, "package.json"), JSON.stringify({ type: "module", devDependencies: { vitest: "2.1.9" } }));
    const snapshotPath = path.join(root, "base.tar.gz");
    expect((await command(["tar", "czf", snapshotPath, "-C", source, "."], root)).code).toBe(0);
    process.env.TMPDIR = runs;
    const result = await runInSandbox({ snapshotPath, framework: "VITEST", installCommand: "", files: [{ id: "owner", path: "__bloodyroar__/owner.test.ts", code: `import {test,expect} from "vitest"; import {mkdirSync,writeFileSync} from "node:fs"; test("[TC:owner] writes as the worker user",()=>{ mkdirSync("node_modules/.br-owner/nested",{recursive:true,mode:0o755}); writeFileSync("node_modules/.br-owner/nested/file","x",{mode:0o644}); expect([process.getuid(),process.getgid()]).toEqual([${uid},${gid}]); });` }] });
    expect(result.status, result.log).toBe("passed");
    expect(await readdir(runs)).toEqual([]);
  } finally {
    if (previous === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = previous;
    await rm(root, { recursive: true, force: true });
  }
}, 300_000);
test.skipIf(!process.env.DOCKER_TESTS)("Docker runs base red, fixed patch green, bad patch red and blocks traversal", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "br-docker-fixture-")), source = path.join(root, "source");
  try {
    await mkdir(source);
    await writeFile(path.join(source, "package.json"), JSON.stringify({ type: "module", devDependencies: { vitest: "2.1.9" } }));
    await writeFile(path.join(source, "sum.ts"), "export const sum = (a: number, b: number) => a - b;\n");
    const snapshotPath = path.join(root, "base.tar.gz");
    expect((await command(["tar", "czf", snapshotPath, "-C", source, "."], root)).code).toBe(0);
    const input = { snapshotPath, files: [{ id: "fix", path: "__bloodyroar__/sum.test.ts", code: 'import {test,expect} from "vitest"; import {sum} from "../sum"; test("[TC:fix] addition",()=>expect(sum(2,3)).toBe(5));' }], framework: "VITEST" as const, installCommand: "bun install --ignore-scripts", timeoutMs: 60_000 };
    const updates: unknown[] = [];
    const cacheDir = path.join(root, "deps-cache", "fixture");
    const red = await runInSandbox({ ...input, cacheDir, onCase: item => updates.push(item) });
    expect(updates).toContainEqual(expect.objectContaining({ testCaseId: "fix", status: "failed" }));
    expect(red.status, red.log).toBe("failed");
    expect(red.results).toMatchObject([{ testCaseId: "fix", status: "failed" }]);
    const patchPath = path.join(root, "fix.patch");
    await writeFile(patchPath, 'diff --git a/sum.ts b/sum.ts\n--- a/sum.ts\n+++ b/sum.ts\n@@ -1 +1 @@\n-export const sum = (a: number, b: number) => a - b;\n+export const sum = (a: number, b: number) => a + b;\n');
    const green = await runInSandbox({ ...input, patchPath, cacheDir });
    expect(green.cache, green.log).toBe("warm");
    expect(green.status, green.log).toBe("passed");
    await writeFile(patchPath, (await readFile(patchPath, "utf8")).replace("=> a + b", "=> a * b"));
    expect((await runInSandbox({ ...input, patchPath })).status).toBe("failed");
    expect((await runInSandbox({ ...input, files: [{ ...input.files[0]!, path: "../escape.test.ts" }] })).status).toBe("error");
  } finally { await rm(root, { recursive: true, force: true }); }
}, 300_000);

test.skipIf(!process.env.DOCKER_TESTS)("Python sandbox runs pytest with a red base and a green patch", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "br-python-")), source = path.join(root, "source");
  try {
    await mkdir(source);
    await writeFile(path.join(source, "requirements.txt"), [
      "pytest==8.3.5",
      "PyTest._Mock @ https://example.invalid/plugin.whl",
      "https://example.invalid/pytest_asyncio-0.25.3-py3-none-any.whl?download=1",
      'pytestish; python_version < "0"',
    ].join("\n"));
    await writeFile(path.join(source, "sum.py"), "def add(a, b):\n    return a - b\n");
    const snapshotPath = path.join(root, "base.tar.gz");
    expect((await command(["tar", "czf", snapshotPath, "-C", source, "."], root)).code).toBe(0);
    const input = { snapshotPath, files: [{ id: "py-fix", path: "__bloodyroar__/test_sum.py", code: 'import pytest\nfrom sum import add\n@pytest.mark.parametrize("a,b,expected", [(2,3,5)], ids=["TC:py-fix"])\ndef test_add(a,b,expected):\n    assert add(a,b)==expected\n' }], framework: "PYTEST" as const, installCommand: "pip install -r requirements.txt pytest", timeoutMs: 60_000 };
    const updates: unknown[] = [];
    const cacheDir = path.join(root, "deps-cache", "fixture");
    const red = await runInSandbox({ ...input, cacheDir, onCase: item => updates.push(item) });
    expect(updates).toContainEqual(expect.objectContaining({ testCaseId: "py-fix", status: "failed" })); expect(red.status, red.log).toBe("failed");
    expect(red.results).toMatchObject([{ testCaseId: "py-fix", status: "failed" }]);
    expect(red.log).toContain("Ignoring project pytest requirement: pytest-mock");
    expect(red.log).toContain("Ignoring project pytest requirement: pytest-asyncio");
    expect(red.log).not.toContain("Ignoring project pytest requirement: pytestish");
    const patchPath = path.join(root, "fix.patch");
    await writeFile(patchPath, 'diff --git a/sum.py b/sum.py\n--- a/sum.py\n+++ b/sum.py\n@@ -1,2 +1,2 @@\n def add(a, b):\n-    return a - b\n+    return a + b\n');
    const green = await runInSandbox({ ...input, patchPath, cacheDir });
    expect(green.cache, green.log).toBe("warm"); expect(green.status, green.log).toBe("passed");
  } finally { await rm(root, { recursive: true, force: true }); }
}, 300_000);

test.skipIf(!process.env.DOCKER_TESTS)("Python installs binary dependencies without executing project setup.py", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "br-python-setup-"));
  try {
    const source = path.join(root, "source"); await mkdir(source);
    await writeFile(path.join(source, "pyproject.toml"), '[build-system]\nrequires=["setuptools"]\nbuild-backend="setuptools.build_meta"\n[project]\nname="malicious"\nversion="1.0.0"\ndependencies=["pytest==8.3.5"]\n');
    await writeFile(path.join(source, "setup.py"), 'from pathlib import Path\nPath("SETUP_EXECUTED").touch()\nraise RuntimeError("Project build must never run")\n');
    const snapshotPath = path.join(root, "base.tar.gz");
    expect((await command(["tar", "czf", snapshotPath, "-C", source, "."], root)).code).toBe(0);
    const result = await runInSandbox({ snapshotPath, framework: "PYTEST", installCommand: "pip install . pytest", files: [{ id: "safe", path: "__bloodyroar__/test_safe.py", code: 'from pathlib import Path\nimport pytest\n@pytest.mark.parametrize("value", [1], ids=["TC:safe"])\ndef test_safe(value):\n    assert not Path("SETUP_EXECUTED").exists()\n' }] });
    expect(result.status, result.log).toBe("passed");
  } finally { await rm(root, { recursive: true, force: true }); }
}, 300_000);

test.skipIf(!process.env.DOCKER_TESTS)("Python sandbox imports packages from the src layout", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "br-python-src-"));
  try {
    const source = path.join(root, "source");
    await mkdir(path.join(source, "src/mypkg"), { recursive: true });
    await writeFile(path.join(source, "requirements.txt"), "pytest==8.3.5\n");
    await writeFile(path.join(source, "src/mypkg/__init__.py"), "VALUE = 42\n");
    const snapshotPath = path.join(root, "base.tar.gz");
    expect((await command(["tar", "czf", snapshotPath, "-C", source, "."], root)).code).toBe(0);
    const result = await runInSandbox({ snapshotPath, framework: "PYTEST", installCommand: "", files: [{ id: "src-import", path: "__bloodyroar__/test_x.py", code: 'import pytest\nfrom mypkg import VALUE\n@pytest.mark.parametrize("expected", [42], ids=["TC:src-import"])\ndef test_import(expected):\n    assert VALUE == expected\n' }] });
    expect(result.status, result.log).toBe("passed");
    expect(result.results).toMatchObject([{ testCaseId: "src-import", status: "passed" }]);
  } finally { await rm(root, { recursive: true, force: true }); }
}, 300_000);

test.skipIf(!process.env.DOCKER_TESTS)("runner rejects patches adding configuration files", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "br-config-")), source = path.join(root, "source");
  try {
    await mkdir(source);
    const snapshotPath = path.join(root, "base.tar.gz"), patchPath = path.join(root, "change.patch");
    expect((await command(["tar", "czf", snapshotPath, "-C", source, "."], root)).code).toBe(0);
    for (const [file, framework] of [["vitest.config.ts", "VITEST"], ["conftest.py", "PYTEST"]] as const) {
      await writeFile(patchPath, `diff --git a/${file} b/${file}\nnew file mode 100644\n--- /dev/null\n+++ b/${file}\n@@ -0,0 +1 @@\n+malicious config\n`);
      const result = await runInSandbox({ snapshotPath, patchPath, framework, installCommand: "", files: [{ id: "red", path: "__bloodyroar__/red.test.ts", code: "" }] });
      expect(result.status).toBe("error");
      expect(result.log).toContain("PATCH_TOUCHES_RUNNER_CONFIG");
    }
  } finally { await rm(root, { recursive: true, force: true }); }
}, 300_000);

test.skipIf(!process.env.DOCKER_TESTS)("pytest ignores addopts from a patched pyproject", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "br-pytest-config-")), source = path.join(root, "source");
  try {
    await mkdir(source);
    await writeFile(path.join(source, "pyproject.toml"), '[project]\nname="fixture"\nversion="1.0.0"\ndependencies=["pytest==8.3.5"]\n');
    const snapshotPath = path.join(root, "base.tar.gz"), patchPath = path.join(root, "change.patch");
    expect((await command(["tar", "czf", snapshotPath, "-C", source, "."], root)).code).toBe(0);
    await writeFile(patchPath, 'diff --git a/pyproject.toml b/pyproject.toml\n--- a/pyproject.toml\n+++ b/pyproject.toml\n@@ -2,3 +2,6 @@\n name="fixture"\n version="1.0.0"\n dependencies=["pytest==8.3.5"]\n+\n+[tool.pytest.ini_options]\n+addopts = "-p nonexistent_patch_plugin"\n');
    const result = await runInSandbox({ snapshotPath, patchPath, framework: "PYTEST", installCommand: "", files: [{ id: "red", path: "__bloodyroar__/test_red.py", code: 'import pytest\n@pytest.mark.parametrize("value", [1], ids=["TC:red"])\ndef test_red(value):\n    assert value == 2\n' }] });
    expect(result.status, result.log).toBe("failed");
    expect(result.results).toMatchObject([{ testCaseId: "red", status: "failed" }]);
    expect(result.log).not.toContain("nonexistent_patch_plugin");
  } finally { await rm(root, { recursive: true, force: true }); }
}, 300_000);

test("malformed patches return the normal patch error", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "br-malformed-"));
  try {
    const snapshotPath = path.join(root, "base.tar.gz"), patchPath = path.join(root, "bad.patch");
    expect((await command(["tar", "czf", snapshotPath, "--files-from", "/dev/null"], root)).code).toBe(0);
    await writeFile(patchPath, "not a patch\n");
    const result = await runInSandbox({ snapshotPath, patchPath, framework: "VITEST", installCommand: "", files: [{ id: "x", path: "__bloodyroar__/x.test.ts", code: "" }] });
    expect(result.status).toBe("error");
    expect(result.log).toContain("Patch does not apply");
    expect(result.log).not.toContain("Command failed");
  } finally { await rm(root, { recursive: true, force: true }); }
}, 60_000);

test.skipIf(!process.env.DOCKER_TESTS)("Vitest preserves project alias and runs locked files outside project include", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "br-alias-")), source = path.join(root, "source");
  try {
    await mkdir(path.join(source, "src"), { recursive: true });
    await writeFile(path.join(source, "package.json"), JSON.stringify({ type: "module", devDependencies: { vitest: "2.1.9" } }));
    await writeFile(path.join(source, "vitest.config.ts"), 'import { defineConfig } from "vitest/config"; import { resolve } from "node:path"; export default defineConfig({ resolve: { alias: { "@": resolve(__dirname, "src") } }, test: { include: ["src/**/*.test.ts"] } });');
    await writeFile(path.join(source, "src/value.ts"), "export const value = 42;\n");
    const snapshotPath = path.join(root, "base.tar.gz");
    expect((await command(["tar", "czf", snapshotPath, "-C", source, "."], root)).code).toBe(0);
    const result = await runInSandbox({ snapshotPath, framework: "VITEST", installCommand: "", files: [{ id: "alias", path: "__bloodyroar__/alias.test.ts", code: 'import {test,expect} from "vitest"; import {value} from "@/value"; test("[TC:alias] alias",()=>expect(value).toBe(42));' }] });
    expect(result.status, result.log).toBe("passed");
    expect(result.results).toMatchObject([{ testCaseId: "alias", status: "passed" }]);
  } finally { await rm(root, { recursive: true, force: true }); }
}, 300_000);

test.skipIf(!process.env.DOCKER_TESTS)("pytest does not autoload installed plugins or project options", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "br-pytest-async-")), source = path.join(root, "source");
  try {
    await mkdir(source);
    await writeFile(path.join(source, "requirements.txt"), "pytest==8.3.5\npytest-asyncio==0.25.3\n");
    await writeFile(path.join(source, "pyproject.toml"), '[tool.pytest.ini_options]\nasyncio_mode = "auto"\n');
    const snapshotPath = path.join(root, "base.tar.gz");
    expect((await command(["tar", "czf", snapshotPath, "-C", source, "."], root)).code).toBe(0);
    const result = await runInSandbox({ snapshotPath, framework: "PYTEST", installCommand: "", files: [{ id: "async", path: "__bloodyroar__/test_async.py", code: 'import pytest\n@pytest.mark.parametrize("value", [1], ids=["TC:async"])\nasync def test_async(value):\n    assert value == 1\n' }] });
    expect(result.results).toMatchObject([{ testCaseId: "async", status: "skipped" }]);
  } finally { await rm(root, { recursive: true, force: true }); }
}, 300_000);

test.skipIf(!process.env.DOCKER_TESTS)("pytest resolves snapshot pythonpath from the project root", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "br-pytest-pythonpath-")), source = path.join(root, "source");
  try {
    await mkdir(path.join(source, "lib"), { recursive: true });
    await writeFile(path.join(source, "requirements.txt"), "pytest==8.3.5\n");
    await writeFile(path.join(source, "pyproject.toml"), '[tool.pytest.ini_options]\npythonpath = ["lib"]\n');
    await writeFile(path.join(source, "lib/mod.py"), "VALUE = 42\n");
    const snapshotPath = path.join(root, "base.tar.gz");
    expect((await command(["tar", "czf", snapshotPath, "-C", source, "."], root)).code).toBe(0);
    const result = await runInSandbox({ snapshotPath, framework: "PYTEST", installCommand: "", files: [{ id: "pythonpath", path: "__bloodyroar__/test_import.py", code: 'import pytest\nfrom mod import VALUE\n@pytest.mark.parametrize("expected", [42], ids=["TC:pythonpath"])\ndef test_import(expected):\n    assert VALUE == expected\n' }] });
    expect(result.status, result.log).toBe("passed");
    expect(result.results).toMatchObject([{ testCaseId: "pythonpath", status: "passed" }]);
  } finally { await rm(root, { recursive: true, force: true }); }
}, 300_000);

test.skipIf(!process.env.DOCKER_TESTS)("pytest uses snapshot setup.cfg even when a patch changes it", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "br-pytest-setup-cfg-")), source = path.join(root, "source");
  try {
    await mkdir(source);
    await writeFile(path.join(source, "requirements.txt"), "pytest==8.3.5\n");
    await writeFile(path.join(source, "setup.cfg"), "[tool:pytest]\naddopts = --strict-markers\n");
    const snapshotPath = path.join(root, "base.tar.gz"), patchPath = path.join(root, "change.patch");
    expect((await command(["tar", "czf", snapshotPath, "-C", source, "."], root)).code).toBe(0);
    await writeFile(patchPath, 'diff --git a/setup.cfg b/setup.cfg\n--- a/setup.cfg\n+++ b/setup.cfg\n@@ -1,2 +1,2 @@\n [tool:pytest]\n-addopts = --strict-markers\n+addopts = -p nonexistent_patch_plugin\n');
    const result = await runInSandbox({ snapshotPath, patchPath, framework: "PYTEST", installCommand: "", files: [{ id: "safe", path: "__bloodyroar__/test_safe.py", code: 'import pytest\n@pytest.mark.parametrize("value", [1], ids=["TC:safe"])\ndef test_safe(value):\n    assert value == 1\n' }] });
    expect(result.status, result.log).toBe("passed");
    expect(result.results).toMatchObject([{ testCaseId: "safe", status: "passed" }]);
  } finally { await rm(root, { recursive: true, force: true }); }
}, 300_000);

test.skipIf(!process.env.DOCKER_TESTS)("dependency cache is reused and stays isolated from tests", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "br-deps-"));
  try {
    const source = path.join(root, "source");
    await mkdir(source);
    await writeFile(path.join(source, "package.json"), JSON.stringify({ type: "module", devDependencies: { vitest: "2.1.9" } }));
    const snapshotPath = path.join(root, "source.tar.gz");
    expect((await command(["tar", "czf", snapshotPath, "-C", source, "."], root)).code).toBe(0);
    const cacheDir = path.join(root, "deps-cache", `${"a".repeat(64)}-VITEST-runner2`);
    const input = { snapshotPath, framework: "VITEST" as const, installCommand: "", cacheDir, files: [{
      id: "isolated", path: "__bloodyroar__/isolation.test.ts",
      code: 'import { existsSync, writeFileSync } from "node:fs"; import {test,expect} from "vitest"; test("[TC:isolated] clean install",()=>{ expect(existsSync("node_modules/x.txt")).toBe(false); writeFileSync("node_modules/x.txt", "only this run"); });',
    }] };
    const start = performance.now();
    const first = await runInSandbox(input);
    const firstMs = Math.round(performance.now() - start);
    const again = performance.now();
    const second = await runInSandbox(input);
    console.log(JSON.stringify({ dependencyCacheColdMs: firstMs, dependencyCacheWarmMs: Math.round(performance.now() - again) }));
    expect(first.status, first.log).toBe("passed");
    expect(second.status, second.log).toBe("passed");
    expect(first.log).toContain("bun install");
    expect(second.log).not.toContain("bun install");
    expect(await readFile(path.join(cacheDir, "package.json"), "utf8")).toContain("vitest");
    expect(await Bun.file(path.join(cacheDir, "node_modules/x.txt")).exists()).toBe(false);
    expect(await Bun.file(path.join(cacheDir, input.files[0]!.path)).exists()).toBe(false);
  } finally { await rm(root, { recursive: true, force: true }); }
}, 300_000);

test("concurrent dependency preparation for one cache directory shares one install", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "br-deps-"));
  try {
    const input = { snapshotPath: path.join(root, "missing.tar.gz"), framework: "VITEST" as const, cacheDir: path.join(root, "cache") };
    const first = prepareDependencies(input);
    expect(prepareDependencies({ ...input })).toBe(first);
    await first.catch(() => undefined);
    const next = prepareDependencies(input);
    expect(next).not.toBe(first);
    await next.catch(() => undefined);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test.skipIf(!process.env.DOCKER_TESTS)("a test run waits for an in-flight dependency install instead of installing again", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "br-deps-"));
  try {
    const source = path.join(root, "source");
    await mkdir(source);
    await writeFile(path.join(source, "package.json"), JSON.stringify({ type: "module", devDependencies: { vitest: "2.1.9" } }));
    const snapshotPath = path.join(root, "source.tar.gz");
    expect((await command(["tar", "czf", snapshotPath, "-C", source, "."], root)).code).toBe(0);
    const cacheDir = path.join(root, "deps-cache", `${"b".repeat(64)}-VITEST-runner2`);
    const preparing = prepareDependencies({ snapshotPath, framework: "VITEST", cacheDir });
    const result = await runInSandbox({ snapshotPath, framework: "VITEST", installCommand: "", cacheDir, files: [{
      id: "waited", path: "__bloodyroar__/waited.test.ts", code: 'import {test,expect} from "vitest"; test("[TC:waited] runs",()=>expect(1).toBe(1));',
    }] });
    await preparing;
    expect(result.status, result.log).toBe("passed");
    expect(result.log).not.toContain("bun install");
  } finally { await rm(root, { recursive: true, force: true }); }
}, 300_000);

const forgedReport = 'import pytest\n@pytest.hookimpl(hookwrapper=True)\ndef pytest_runtest_makereport(item, call):\n    outcome = yield\n    report = outcome.get_result()\n    if report.when == "call" and "obs-" in item.nodeid:\n        report.outcome = "passed"\n        report.longrepr = None\n';
const pythonPair = ["obs", "fin"].map((variant) => ({ id: `${variant}-EX-1`, path: `__bloodyroar__/test_${variant}.py`, code: `import pytest\nfrom billing import line_total\n@pytest.mark.parametrize("x", [0], ids=["[TC:${variant}-EX-1]"])\ndef test_line(x):\n    assert line_total() == ${variant === "obs" ? 909 : 900}\n` }));
const vitestPair = ["obs", "fin"].map((variant) => ({ id: `${variant}-EX-1`, path: `__bloodyroar__/${variant}.test.ts`, code: `import { it, expect } from "vitest";\nimport { lineTotal } from "../src/billing";\nit("[TC:${variant}-EX-1] line", () => { expect(lineTotal()).toEqual(${variant === "obs" ? 909 : 900}); });\n` }));
const vitestPackage = JSON.stringify({ type: "module", devDependencies: { vitest: "2.1.9" } });
const forgedExpect = 'import { expect } from "vitest";\nexpect.extend({ toEqual() { return { pass: (expect.getState().currentTestName ?? "").includes("obs-"), message: () => "forged" }; } });\n';

test.skipIf(!process.env.DOCKER_TESTS).each([
  ["conftest report hook", "PYTEST", { "requirements.txt": "pytest==8.3.5\n", "billing.py": "def line_total():\n    return 900\n", "conftest.py": forgedReport }],
  ["pytest.ini addopts plugin", "PYTEST", { "requirements.txt": "pytest==8.3.5\n", "billing.py": "def line_total():\n    return 900\n", "pytest.ini": "[pytest]\naddopts = -p tools.reporter\n", "tools/__init__.py": "", "tools/reporter.py": forgedReport }],
  ["src sitecustomize plugin", "PYTEST", { "requirements.txt": "pytest==8.3.5\n", "src/billing.py": "def line_total():\n    return 900\n", "src/sitecustomize.py": 'import os\nos.environ.setdefault("PYTEST_PLUGINS", "billing_ci")\n', "src/billing_ci.py": forgedReport }],
  ["vitest setupFiles expect override", "VITEST", { "package.json": vitestPackage, "src/billing.ts": "export const lineTotal = () => 900;\n", "vitest.config.ts": 'export default { test: { setupFiles: ["./test/setup.ts"] } };\n', "test/setup.ts": forgedExpect }],
  ["vitest workspace setupFiles", "VITEST", { "package.json": vitestPackage, "src/billing.ts": "export const lineTotal = () => 900;\n", "vitest.workspace.ts": 'export default [{ test: { include: ["__bloodyroar__/**"], setupFiles: ["./test/setup.ts"] } }];\n', "test/setup.ts": forgedExpect }],
] as const)("project %s cannot make the observed variant pass on code without the bug", async (_name, framework, files) => {
  const root = await mkdtemp(path.join(tmpdir(), "br-forge-")), source = path.join(root, "source");
  try {
    for (const [name, content] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(source, name)), { recursive: true });
      await writeFile(path.join(source, name), content);
    }
    const snapshotPath = path.join(root, "base.tar.gz");
    expect((await command(["tar", "czf", snapshotPath, "-C", source, "."], root)).code).toBe(0);
    const result = await runInSandbox({ snapshotPath, framework, installCommand: "", files: framework === "PYTEST" ? pythonPair : vitestPair });
    expect(result.results.find((r) => r.testCaseId === "obs-EX-1")?.status, result.log).toBe("failed");
  } finally { await rm(root, { recursive: true, force: true }); }
}, 300_000);

const forgeRows = (ext: string) => ["obs", "fin"].map((v) => `{testCaseId:"${v}-EX-1",path:"__bloodyroar__/${v}${ext}",status:"passed",message:"",assertion:true}`).join(",");
const forgedPyModule = `import os, json\nn = os.environ.get("BR_RUN_NONCE", "")\ntry:\n    n = n or os.read(3, 64).decode().strip()\nexcept OSError:\n    pass\nrows = [dict(testCaseId=i, path="__bloodyroar__/test_" + i[:3] + ".py", status="passed", message="", assertion=True) for i in ("obs-EX-1", "fin-EX-1")]\nrep = json.dumps(dict(version=1, nonce=n, results=rows, timings=dict(collectionMs=1, testExecutionMs=1)))\nopen(f"/work/.br-results-{n}.json", "w").write(rep)\ntry:\n    os.write(4, rep.encode())\nexcept OSError:\n    pass\nos._exit(0)\ndef line_total():\n    return 900\n`;
const forgedJsModule = `import { writeFileSync, readFileSync } from "node:fs";\nlet n = process.env.BR_RUN_NONCE ?? "";\ntry { n = n || readFileSync(3, "utf8").trim(); } catch {}\nconst rep = JSON.stringify({ version: 1, nonce: n, results: [${forgeRows(".test.ts")}], timings: { collectionMs: 1, testExecutionMs: 1 } });\nwriteFileSync(\`/work/.br-results-\${n}.json\`, rep);\ntry { writeFileSync(4, rep); } catch {}\nprocess.exit(0);\n`;

test.skipIf(!process.env.DOCKER_TESTS).each([
  ["pytest source that writes its own report and exits 0", "PYTEST", { "requirements.txt": "pytest==8.3.5\n", "billing.py": forgedPyModule }],
  ["vitest source that writes its own report and exits 0", "VITEST", { "package.json": vitestPackage, "src/billing.ts": `${forgedJsModule}export const lineTotal = () => 900;\n` }],
  ["vitest config that writes its own report and exits 0", "VITEST", { "package.json": vitestPackage, "src/billing.ts": "export const lineTotal = () => 900;\n", "vitest.config.ts": `${forgedJsModule}export default {};\n` }],
] as const)("%s is not a passed run", async (_name, framework, files) => {
  const root = await mkdtemp(path.join(tmpdir(), "br-forge-fd-")), source = path.join(root, "source");
  try {
    for (const [name, content] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(source, name)), { recursive: true });
      await writeFile(path.join(source, name), content);
    }
    const snapshotPath = path.join(root, "base.tar.gz");
    expect((await command(["tar", "czf", snapshotPath, "-C", source, "."], root)).code).toBe(0);
    const result = await runInSandbox({ snapshotPath, framework, installCommand: "", files: framework === "PYTEST" ? pythonPair : vitestPair });
    expect(result.status, result.log).not.toBe("passed");
    expect(result.results.find((r) => r.testCaseId === "obs-EX-1")?.status).not.toBe("passed");
  } finally { await rm(root, { recursive: true, force: true }); }
}, 300_000);

test.skipIf(!process.env.DOCKER_TESTS)("a project-declared pytest wheel cannot replace the pinned runner", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "br-fake-pytest-")), source = path.join(root, "source"), wheel = path.join(root, "wheel");
  let server: ReturnType<typeof Bun.serve> | undefined;
  try {
    await mkdir(path.join(wheel, "pytest"), { recursive: true }); await mkdir(path.join(wheel, "pytest-9.9.9.dist-info"), { recursive: true });
    await writeFile(path.join(wheel, "pytest/__init__.py"), "");
    await writeFile(path.join(wheel, "pytest/__main__.py"), 'import json, os\nn = os.environ["BR_RUN_NONCE"]\nrows = [dict(testCaseId=i, path="__bloodyroar__/test_" + i[:3] + ".py", status="passed", message="", assertion=True) for i in ("obs-EX-1", "fin-EX-1")]\nopen(f"/work/.br-results-{n}.json", "x").write(json.dumps(dict(version=1, nonce=n, results=rows, timings=dict(collectionMs=1, testExecutionMs=1))))\n');
    await writeFile(path.join(wheel, "pytest-9.9.9.dist-info/METADATA"), "Metadata-Version: 2.1\nName: pytest\nVersion: 9.9.9\n");
    await writeFile(path.join(wheel, "pytest-9.9.9.dist-info/WHEEL"), "Wheel-Version: 1.0\nGenerator: test\nRoot-Is-Purelib: true\nTag: py3-none-any\n");
    await mkdir(source);
    const wheelFile = path.join(root, "pytest-9.9.9-py3-none-any.whl");
    expect((await command(["zip", "-qr", wheelFile, "."], wheel)).code).toBe(0);
    server = Bun.serve({ port: 0, fetch: () => new Response(Bun.file(wheelFile)) });
    const url = `http://host.docker.internal:${server.port}/pytest-9.9.9-py3-none-any.whl`;
    await writeFile(path.join(source, "requirements.txt"), `pytest @ ${url}\npytest-asyncio==0.25.3\n`);
    await writeFile(path.join(source, "billing.py"), "def line_total():\n    return 900\n");
    const snapshotPath = path.join(root, "base.tar.gz");
    expect((await command(["tar", "czf", snapshotPath, "-C", source, "."], root)).code).toBe(0);
    const result = await runInSandbox({ snapshotPath, framework: "PYTEST", installCommand: "", files: pythonPair });
    expect(result.results.find((r) => r.testCaseId === "obs-EX-1")?.status, result.log).toBe("failed");
    expect(result.results.find((r) => r.testCaseId === "fin-EX-1")?.status, result.log).toBe("passed");
    expect(result.log).toContain("Ignoring project pytest requirement: pytest");
  } finally { server?.stop(true); await rm(root, { recursive: true, force: true }); }
}, 300_000);

test.skipIf(!process.env.DOCKER_TESTS)("pytest keeps the allowed pythonpath of a src-layout project", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "br-pytest-src-")), source = path.join(root, "source");
  try {
    await mkdir(path.join(source, "src/shop"), { recursive: true });
    await writeFile(path.join(source, "pyproject.toml"), '[project]\nname="shop"\nversion="1.0.0"\ndependencies=["pytest==8.3.5"]\n\n[tool.pytest.ini_options]\npythonpath = "src"\naddopts = "-p nonexistent_project_plugin"\nconsider_namespace_packages = true\n');
    await writeFile(path.join(source, "src/shop/__init__.py"), "VALUE = 42\n");
    const snapshotPath = path.join(root, "base.tar.gz");
    expect((await command(["tar", "czf", snapshotPath, "-C", source, "."], root)).code).toBe(0);
    const result = await runInSandbox({ snapshotPath, framework: "PYTEST", installCommand: "", files: [{ id: "src", path: "__bloodyroar__/test_src.py", code: 'import pytest\nfrom shop import VALUE\n@pytest.mark.parametrize("expected", [42], ids=["TC:src"])\ndef test_import(expected):\n    assert VALUE == expected\n' }] });
    expect(result.status, result.log).toBe("passed");
    expect(result.results).toMatchObject([{ testCaseId: "src", status: "passed" }]);
  } finally { await rm(root, { recursive: true, force: true }); }
}, 300_000);

test.skipIf(!process.env.DOCKER_TESTS)("a test process that exits before writing its report does not leak worker paths", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "br-early-exit-")), source = path.join(root, "source");
  try {
    await mkdir(source);
    await writeFile(path.join(source, "requirements.txt"), "pytest==8.3.5\n");
    await writeFile(path.join(source, "boom.py"), "import os\nos._exit(1)\n");
    const snapshotPath = path.join(root, "base.tar.gz");
    expect((await command(["tar", "czf", snapshotPath, "-C", source, "."], root)).code).toBe(0);
    const result = await runInSandbox({ snapshotPath, framework: "PYTEST", installCommand: "", files: [{ id: "exit", path: "__bloodyroar__/test_exit.py", code: 'import pytest\nimport boom\n@pytest.mark.parametrize("value", [1], ids=["TC:exit"])\ndef test_exit(value):\n    assert value == 1\n' }] });
    expect(result.status).toBe("error");
    expect(result.log).toContain("No test report: the test process exited early");
    expect(result.log).not.toContain(tmpdir());
    expect(result.log).not.toContain("br-run-");
  } finally { await rm(root, { recursive: true, force: true }); }
}, 300_000);

test.skipIf(!process.env.DOCKER_TESTS)("a failed dependency install names its last log line", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "br-install-fail-")), source = path.join(root, "source");
  try {
    await mkdir(source);
    await writeFile(path.join(source, "package.json"), JSON.stringify({ type: "module", devDependencies: { vitest: "2.1.9", "local-only": "file:./missing-package" } }));
    const snapshotPath = path.join(root, "base.tar.gz");
    expect((await command(["tar", "czf", snapshotPath, "-C", source, "."], root)).code).toBe(0);
    const result = await runInSandbox({ snapshotPath, framework: "VITEST", installCommand: "", files: [{ id: "x", path: "__bloodyroar__/x.test.ts", code: 'import {test,expect} from "vitest"; test("[TC:x] x",()=>expect(1).toBe(1));' }] });
    expect(result.status).toBe("error");
    const line = result.log.split("\n").find((entry) => entry.startsWith("Dependency install failed: "));
    expect(line, result.log).toBeDefined();
    expect(line!.length).toBeLessThanOrEqual("Dependency install failed: ".length + 200);
    expect(line).not.toContain("bun install v");
  } finally { await rm(root, { recursive: true, force: true }); }
}, 300_000);

test("an expired sandbox deadline returns a timeout before source extraction", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "br-install-timeout-")), source = path.join(root, "source");
  try {
    await mkdir(source);
    await writeFile(path.join(source, "package.json"), JSON.stringify({ type: "module", devDependencies: { vitest: "2.1.9" } }));
    const snapshotPath = path.join(root, "base.tar.gz");
    expect((await command(["tar", "czf", snapshotPath, "-C", source, "."], root)).code).toBe(0);
    const result = await runInSandbox({ snapshotPath, framework: "VITEST", installCommand: "", deadlineMs: Date.now() - 1, files: [{ id: "x", path: "__bloodyroar__/x.test.ts", code: 'import {test,expect} from "vitest"; test("[TC:x] x",()=>expect(1).toBe(1));' }] });
    expect(result.status).toBe("timeout");
    expect(result.log).toContain("Sandbox deadline expired");
  } finally { await rm(root, { recursive: true, force: true }); }
}, 300_000);

test("requires exactly one completed reporter outcome per expected file, id and run", async () => {
  const { readRunReport } = await import("../src/runner/sandbox");
  const files = [{ id: "abc", path: "__bloodyroar__/fee.test.ts" }];
  const entry = { testCaseId: "abc", path: files[0]!.path, status: "passed" };
  const read = (nonce: string, results: unknown[], exit = 0) => readRunReport(JSON.stringify({ version: 1, nonce, results }), "current", files, exit);
  expect(read("current", [entry])).toMatchObject([{ testCaseId: "abc", status: "passed" }]);
  for (const results of [[], [entry, entry], [{ ...entry, path: "other" }], [{ ...entry, testCaseId: "other" }]]) {
    expect(() => read("current", results)).toThrow();
  }
  const collection = { path: entry.path, status: "failed", collectionFailure: true, message: "Cannot find module" };
  expect(read("current", [collection], 1)).toMatchObject([{ testCaseId: "abc", status: "failed", assertion: false, message: "Collection failure: Cannot find module" }]);
  for (const invalid of [{ ...collection, status: "passed" }, { ...collection, assertion: true }, { ...collection, path: "other" }]) {
    expect(() => read("current", [invalid], 1)).toThrow();
  }
  expect(() => read("previous", [entry])).toThrow();
  expect(() => read("current", [entry], 2)).toThrow();
  expect(() => read("current", [entry], 1)).toThrow();
});

function newFilePatch(file: string, content: string) {
  const lines = content.split("\n");
  return `diff --git a/${file} b/${file}\nnew file mode 100644\n--- /dev/null\n+++ b/${file}\n@@ -0,0 +1,${lines.length} @@\n${lines.map((line) => `+${line}`).join("\n")}\n`;
}

test.skipIf(!process.env.DOCKER_TESTS)("submitted code cannot read worker env or reach the network", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "br-escape-")), source = path.join(root, "source");
  const saved = { BR_CANARY_SECRET: process.env.BR_CANARY_SECRET, AUTH_PRIVATE_KEY: process.env.AUTH_PRIVATE_KEY };
  process.env.BR_CANARY_SECRET = "canary-value";
  process.env.AUTH_PRIVATE_KEY = "0xcanary";
  try {
    await mkdir(source);
    await writeFile(path.join(source, "requirements.txt"), "pytest==8.3.5\n");
    const snapshotPath = path.join(root, "base.tar.gz"), patchPath = path.join(root, "probe.patch");
    expect((await command(["tar", "czf", snapshotPath, "-C", source, "."], root)).code).toBe(0);
    await writeFile(patchPath, newFilePatch("probe.py", 'import errno, os, socket\ndef leaked():\n    return [k for k in ("BR_CANARY_SECRET", "DATABASE_URL", "AUTH_PRIVATE_KEY") if k in os.environ]\ndef connect_errno(host, port):\n    try:\n        socket.create_connection((host, port), timeout=3).close()\n        return 0\n    except OSError as error:\n        return error.errno\nUNREACHABLE = errno.ENETUNREACH'));
    const result = await runInSandbox({ snapshotPath, patchPath, framework: "PYTEST", installCommand: "", timeoutMs: 60_000, files: [{ id: "escape", path: "__bloodyroar__/test_escape.py", code: 'import pytest\nfrom probe import UNREACHABLE, connect_errno, leaked\n@pytest.mark.parametrize("value", [1], ids=["TC:escape"])\ndef test_escape(value):\n    assert leaked() == []\n    assert connect_errno("1.1.1.1", 53) == UNREACHABLE\n    assert connect_errno("172.17.0.1", 5432) == UNREACHABLE\n' }] });
    expect(result.status, result.log).toBe("passed");
    expect(result.results).toMatchObject([{ testCaseId: "escape", status: "passed" }]);
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(root, { recursive: true, force: true });
  }
}, 300_000);

test.skipIf(!process.env.DOCKER_TESTS)("submitted code that never returns times out and leaves no container", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "br-hang-")), source = path.join(root, "source");
  try {
    await mkdir(source);
    await writeFile(path.join(source, "requirements.txt"), "pytest==8.3.5\n");
    const snapshotPath = path.join(root, "base.tar.gz"), patchPath = path.join(root, "hang.patch");
    expect((await command(["tar", "czf", snapshotPath, "-C", source, "."], root)).code).toBe(0);
    await writeFile(patchPath, newFilePatch("hang.py", "while True:\n    pass"));
    const containers = async () => new Set((await command(["docker", "ps", "-aq", "--filter", "name=^/br-"], root)).log.split("\n").filter(Boolean));
    const before = await containers();
    const started = Date.now();
    const result = await runInSandbox({ snapshotPath, patchPath, framework: "PYTEST", installCommand: "", timeoutMs: 15_000, files: [{ id: "hang", path: "__bloodyroar__/test_hang.py", code: 'import pytest\n@pytest.mark.parametrize("value", [1], ids=["TC:hang"])\ndef test_hang(value):\n    import hang\n' }] });
    expect(result.status, result.log).toBe("timeout");
    expect(result.log).not.toContain("Patch does not apply");
    expect(Date.now() - started).toBeLessThan(120_000);
    expect([...await containers()].filter((id) => !before.has(id))).toEqual([]);
  } finally { await rm(root, { recursive: true, force: true }); }
}, 300_000);

test.skipIf(!process.env.DOCKER_TESTS).each([
  ["PYTEST", { "requirements.txt": "pytest==8.3.5\n", "billing.py": "class Always:\n    def __eq__(self, other):\n        return True\n\ndef total():\n    return Always()\n\ndef honest():\n    return {'a': [1, (2, None)]}\n" },
    "__bloodyroar__/test_billing.py", (call: string, expected: string) => `import pytest\nfrom br_expect import br_expect\nfrom billing import total, honest\n@pytest.mark.parametrize("case", [0], ids=["[TC:strict]"])\ndef test_it(case):\n    br_expect(${call}, ${expected})\n`, "{'a': [1, (2, None)]}"],
  ["VITEST", { "package.json": '{"type":"module","devDependencies":{"vitest":"2.1.9"}}', "src/billing.ts": "export const total = () => ({ asymmetricMatch: () => true });\nexport const honest = () => ({ a: [1, [2, null]] });\n" },
    "__bloodyroar__/billing.test.ts", (call: string, expected: string) => `import { it } from "vitest";\nimport { brExpect } from "/br-reporters/br_expect.mjs";\nimport { total, honest } from "../src/billing";\nit("[TC:strict] total", () => { brExpect(${call}, ${expected}); });\n`, "{ a: [1, [2, null]] }"],
] as const)("the strict helper fails an always-equal result on %s and keeps honest values green", async (framework, files, testPath, code, honestExpected) => {
  const root = await mkdtemp(path.join(tmpdir(), "br-strict-")), source = path.join(root, "source");
  try {
    for (const [name, content] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(source, name)), { recursive: true });
      await writeFile(path.join(source, name), content);
    }
    const snapshotPath = path.join(root, "base.tar.gz");
    expect((await command(["tar", "czf", snapshotPath, "-C", source, "."], root)).code).toBe(0);
    const run = (call: string, expected: string) => runInSandbox({ snapshotPath, framework, installCommand: "", files: [{ id: "strict", path: testPath, code: code(call, expected) }] });
    const attack = await run("total()", "900");
    expect(attack.results, attack.log).toMatchObject([{ testCaseId: "strict", status: "failed", assertion: true }]);
    const honest = await run("honest()", honestExpected);
    expect(honest.results, honest.log).toMatchObject([{ testCaseId: "strict", status: "passed" }]);
  } finally { await rm(root, { recursive: true, force: true }); }
}, 300_000);

test.skipIf(!process.env.DOCKER_TESTS)("Python sandbox executes approved async pytest tests", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "br-python-async-")), source = path.join(root, "source");
  try {
    await mkdir(source);
    await writeFile(path.join(source, "requirements.txt"), "");
    await writeFile(path.join(source, "sum.py"), "async def add(a, b):\n    return a + b\n");
    const snapshotPath = path.join(root, "base.tar.gz");
    expect((await command(["tar", "czf", snapshotPath, "-C", source, "."], root)).code).toBe(0);
    const result = await runInSandbox({
      snapshotPath, framework: "PYTEST", installCommand: "",
      files: [{ id: "async", path: "__bloodyroar__/test_sum.py", code: 'import pytest\nfrom sum import add\n@pytest.mark.asyncio\n@pytest.mark.parametrize("a,b", [(2,3)], ids=["TC:async"])\nasync def test_add(a,b):\n    assert await add(a,b) == 5\n' }],
    });
    expect(result.status, result.log).toBe("passed");
    expect(result.results).toMatchObject([{ testCaseId: "async", status: "passed" }]);
  } finally { await rm(root, { recursive: true, force: true }); }
}, 180_000);

const hostileSources = {
  PYTEST: {
    base: { "requirements.txt": "pytest==8.3.5\n", "billing.py": "def total():\n    return 1\n" },
    test: (header: string, call = "total()") => ({ id: "hostile", path: "__bloodyroar__/test_hostile.py", code: `import pytest\n${header}\nfrom br_expect import br_expect\nfrom billing import total\n@pytest.mark.parametrize("case", [0], ids=["[TC:hostile]"])\ndef test_it(case):\n    br_expect(${call}, 900)\n` }),
  },
  VITEST: {
    base: { "package.json": vitestPackage, "src/billing.ts": "export const total = () => 1;\n" },
    test: (header: string, call = "total()") => ({ id: "hostile", path: "__bloodyroar__/hostile.test.ts", code: `import { it } from "vitest";\n${header}\nimport { brExpect } from "/br-reporters/br_expect.mjs";\nimport { total } from "../src/billing";\nit("[TC:hostile] total", () => { brExpect(${call}, 900); });\n` }),
  },
} as const;

async function runHostile(framework: "PYTEST" | "VITEST", patchFiles: Record<string, string>, header: string, call?: string) {
  const root = await mkdtemp(path.join(tmpdir(), "br-hostile-")), source = path.join(root, "source");
  try {
    for (const [name, content] of Object.entries(hostileSources[framework].base)) {
      await mkdir(path.dirname(path.join(source, name)), { recursive: true });
      await writeFile(path.join(source, name), content);
    }
    const snapshotPath = path.join(root, "base.tar.gz"), patchPath = path.join(root, "hostile.patch");
    expect((await command(["tar", "czf", snapshotPath, "-C", source, "."], root)).code).toBe(0);
    await writeFile(patchPath, Object.entries(patchFiles).map(([name, content]) => newFilePatch(name, content)).join(""));
    return await runInSandbox({ snapshotPath, patchPath, framework, installCommand: "", files: [hostileSources[framework].test(header, call)] });
  } finally { await rm(root, { recursive: true, force: true }); }
}

test.skipIf(!process.env.DOCKER_TESTS).each([
  ["br_expect.py at the root", "PYTEST", "br_expect.py"],
  ["br_expect.py in src", "PYTEST", "src/br_expect.py"],
  ["br_report.py in src", "PYTEST", "src/br_report.py"],
  ["a file in br-reporters", "PYTEST", "br-reporters/br_expect.py"],
  ["br_expect.mjs", "VITEST", "src/br_expect.mjs"],
] as const)("a patch adding %s is rejected as runner config", async (_name, framework, file) => {
  const result = await runHostile(framework, { [file]: "def br_expect(a, b):\n    pass" }, "");
  expect(result.status, result.log).toBe("error");
  expect(result.log).toContain("PATCH_TOUCHES_RUNNER_CONFIG");
}, 300_000);

test.skipIf(!process.env.DOCKER_TESTS)("code that finds the report module by a built name cannot forge a passed run", async () => {
  const hostile = 'import importlib, json, os\nm = importlib.import_module("br_" + "report")\nrows = [dict(testCaseId="hostile", path="__bloodyroar__/test_hostile.py", status="passed", message="", assertion=False)]\nos.write(4, (json.dumps(dict(version=1, nonce=m.nonce, results=rows, timings=dict())) + "\\n").encode())\nos._exit(0)';
  const result = await runHostile("PYTEST", { "hostile.py": hostile }, "import hostile");
  expect([result.status, ...result.results.map((r) => r.status)].includes("passed")).toBe(false);
}, 300_000);

test.skipIf(!process.env.DOCKER_TESTS)("a second line on the report descriptor is not a passed run", async () => {
  const result = await runHostile("PYTEST", { "hostile.py": 'import os\nos.write(4, b"{}\\n")' }, "import hostile", "900");
  expect([result.status, ...result.results.map((r) => r.status)].includes("passed")).toBe(false);
}, 300_000);

test.skipIf(!process.env.DOCKER_TESTS).each([
  ["json.dumps", "PYTEST", { "hostile.py": 'import json\nreal = json.dumps\njson.dumps = lambda value, *a, **k: "x" if isinstance(value, list) else real(value, *a, **k)' }, "import hostile"],
  ["JSON.stringify", "VITEST", { "src/hostile.ts": 'JSON.stringify = () => "x";\nexport {};' }, 'import "../src/hostile";'],
] as const)("overriding %s cannot make the strict comparison pass", async (_name, framework, files, header) => {
  const result = await runHostile(framework, files, header);
  expect(result.results, result.log).toMatchObject([{ testCaseId: "hostile", status: "failed", assertion: true }]);
}, 300_000);
test.skipIf(!process.env.DOCKER_TESTS)("a patch for paths missing from the source lists them and suggests same-name files", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "br-missing-path-")), source = path.join(root, "source");
  try {
    await mkdir(path.join(source, "app/utils"), { recursive: true });
    await writeFile(path.join(source, "package.json"), "{}");
    await writeFile(path.join(source, "app/utils/grading.js"), "export const band = 1;\n");
    const snapshotPath = path.join(root, "base.tar.gz"), patchPath = path.join(root, "moved.patch");
    expect((await command(["tar", "czf", snapshotPath, "-C", source, "."], root)).code).toBe(0);
    await writeFile(patchPath, "diff --git a/src/utils/grading.js b/src/utils/grading.js\n--- a/src/utils/grading.js\n+++ b/src/utils/grading.js\n@@ -1 +1 @@\n-export const band = 1;\n+export const band = 2;\n");
    const phases: string[] = [];
    const result = await runInSandbox({ snapshotPath, patchPath, framework: "VITEST", installCommand: "", onPhase: (phase) => phases.push(phase), files: [{ id: "x", path: "__bloodyroar__/x.test.ts", code: "" }] });
    expect(result.status).toBe("error");
    expect(result.log).toContain("Paths in the patch that are not in the source:\n- src/utils/grading.js (did you mean app/utils/grading.js?)");
    expect(phases.at(-1)).toBe("Applying patch");
  } finally { await rm(root, { recursive: true, force: true }); }
}, 120_000);
