import { scanAndMask } from "@bloody-roar/shared/ai/scanner";
import { guardContainer, assertExecutableSource, type SourceSecurityObserver } from "./source-security";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { chmod, lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validTestPath } from "@bloody-roar/shared/test-runner";
import { command } from "./command";

export type CaseResult = { testCaseId: string; status: "passed" | "failed" | "skipped"; message?: string };
export function parseVitest(text: string, files: { id: string; path: string }[] = []): CaseResult[] {
  const report = JSON.parse(text) as { testResults?: Array<{ name?: string; message?: string; assertionResults?: Array<{ fullName?: string; title?: string; status: string; failureMessages?: string[] }> }> };
  return (report.testResults ?? []).flatMap((suite) => {
    const file = files.find((f) => suite.name === `/work/${f.path}`);
    if (file && suite.message && !suite.assertionResults?.length) {
      return [{ testCaseId: file.id, status: "failed", message: "Collection failure: " + suite.message.slice(0, 2000) }];
    }
    return (suite.assertionResults ?? []).flatMap((test) => {
      const id = (test.fullName ?? test.title ?? "").match(/\[TC:([^\]]+)\]/)?.[1];
      return id ? [{ testCaseId: id, status: test.status === "passed" ? "passed" : test.status === "pending" || test.status === "skipped" ? "skipped" : "failed", message: (test.failureMessages ?? []).join("\n").slice(0, 2000) }] : [];
    });
  });
}
export function completeResults(ids: string[], results: CaseResult[]): CaseResult[] {
  return ids.map((id) => {
    const matches = results.filter((r) => r.testCaseId === id);
    return matches.find((r) => r.status === "failed") ?? matches.find((r) => r.status === "skipped") ?? matches[0] ?? { testCaseId: id, status: "failed", message: "No result" };
  });
}
export async function extractArchive(archive: string, destination: string, timeoutMs?: number) {
  await chmod(destination, 0o777);
  const result = await guardContainer(["-v", `${path.resolve(archive)}:/input:ro`, "-v", `${path.resolve(destination)}:/out`, "--", "/guard/archive.py", "/input", "/out"], destination, timeoutMs ?? 60_000);
  if (result.timedOut) throw new Error("Source operation timed out");
  if (result.code) {
    if (/Multipart archive|Multipart or unreadable/.test(result.log)) throw new Error("Archive unreadable: multipart archives are not supported");
    if (/Encrypted archive/.test(result.log)) throw new Error("Archive unreadable: encrypted archives cannot be inspected");
    const reason = ["Archive exceeds", "Archive contains a link or special file", "Unsafe archive entry", "Archive has duplicate entries"].find(text => result.log.includes(text));
    throw new Error(reason ?? "Archive unreadable or source guard unavailable");
  }
}
export async function parseJunit(file: string, files: { id: string; path: string }[] = []): Promise<CaseResult[]> {
  const result = await command(["python3", "-c", `import json,re,sys,xml.etree.ElementTree as E
r=[]
paths={f["path"].removesuffix(".py").replace("/", "."): f["id"] for f in json.loads(sys.argv[2])}
for t in E.parse(sys.argv[1]).iter('testcase'):
 m=re.search(r'\\[TC:([^\\]]+)\\]',t.get('name',''))
 collection=t.find('error')
 case_id=m.group(1) if m else paths.get(t.get('name','')) if collection is not None and collection.get('message')=='collection failure' else None
 if case_id is not None:
  bad=t.find('failure')
  if bad is None: bad=t.find('error')
  r.append(dict(testCaseId=case_id,status='failed' if bad is not None else 'skipped' if t.find('skipped') is not None else 'passed',message=(('Collection failure: ' if m is None else '')+''.join(bad.itertext())[:2000] if bad is not None else '')))
print(json.dumps(r))`, file, JSON.stringify(files.map(({ id, path }) => ({ id, path })))], path.dirname(file), 120_000, 2_000_000);
  if (result.code) throw new Error("Invalid JUnit report");
  return JSON.parse(result.log) as CaseResult[];
}
type SandboxSource = { snapshotPath: string; framework: "VITEST" | "PYTEST"; cacheDir?: string; onSecurityReport?: SourceSecurityObserver; securityOwnerId?: string };

async function extractExecutableSource(source: SandboxSource, destination: string, timeoutMs?: number) {
  await extractArchive(source.snapshotPath, destination, timeoutMs).catch(async error => {
    await source.onSecurityReport?.({ version: "", contentHash: "", complete: false, findings: [], engines: {}, scanMs: 0, issues: ["Source extraction could not be completed. Retry or replace the source."] });
    throw error;
  });
  return assertExecutableSource(destination, source.onSecurityReport, source.securityOwnerId);
}



export const runnerImage = "bloodyroar-test-runner:2";

export function dependencyCacheDir(snapshotDir: string, sha256: string, framework: SandboxSource["framework"]) {
  return path.join(snapshotDir, "..", "deps-cache", `${sha256}-${framework}-runner2`);
}

async function docker(work: string, framework: SandboxSource["framework"], script: string, network: "none" | "bridge", timeout: number) {
  const name = `br-${randomUUID()}`;
  const image = framework === "VITEST" ? runnerImage : "python:3.12-slim";
  const uid = process.getuid?.(), user = uid ? `${uid}:${process.getgid?.() || 1000}` : "1000:1000";
  const args = ["docker", "run", "--rm", "--name", name, "--network", network, "--memory", "2g", "--cpus", "2", "--pids-limit", "256", "--cap-drop=ALL", "--security-opt=no-new-privileges", "--read-only", "--tmpfs", "/tmp:rw,nosuid,size=256m", "--user", user, "-e", "HOME=/tmp", "-e", "PYTHONPATH=/work/.br-deps:/work/src", "-v", `${work}:/work`, "-w", "/work", image, "sh", "-c", script];
  try {
    return await command(args, work, timeout);
  } finally {
    await command(["docker", "rm", "-f", name], work, 10_000).catch(() => undefined);
  }
}

async function copyDirectory(source: string, destination: string, timeout = 300_000) {
  const options = ["cp", "-a"];
  if (process.platform === "linux") {
    const copy = await command([...options, "--reflink=auto", `${source}/.`, destination], destination, timeout);
    if (!copy.code) return;
  }
  const copy = await command([...options, `${source}/.`, destination], destination, timeout);
  if (copy.code) throw new Error(copy.log || "Dependency cache copy failed");
}

async function touchCache(cacheDir: string) {
  const now = new Date();
  await utimes(cacheDir, now, now).catch(() => undefined);
}

async function publishCache(work: string, cacheDir: string, timeout?: number) {
  const parent = path.dirname(cacheDir);
  await mkdir(parent, { recursive: true });
  const staging = await mkdtemp(`${cacheDir}.tmp-`);
  try {
    await copyDirectory(work, staging, timeout);
    await rename(staging, cacheDir).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "EEXIST" && error.code !== "ENOTEMPTY") throw error;
    });
    const entries = await readdir(parent, { withFileTypes: true });
    const caches = await Promise.all(entries.filter((entry) => entry.isDirectory() && /^[a-f0-9]{64}-(?:VITEST|PYTEST)-runner2$/.test(entry.name)).map(async (entry) => {
      const dir = path.join(parent, entry.name);
      return { dir, time: (await lstat(dir).catch(() => null))?.mtimeMs ?? 0 };
    }));
    caches.sort((a, b) => b.time - a.time);
    const measured = caches.length ? await command(["du", "-sk", "--", ...caches.map(({ dir }) => dir)], parent, timeout ?? 30_000) : null;
    const sizes = new Map(measured?.log.split("\n").flatMap((line) => {
      const match = line.match(/^(\d+)\t(.+)$/);
      return match ? [[match[2]!, Number(match[1])] as const] : [];
    }));
    let used = 0;
    await Promise.all(caches.filter(({ dir }, index) => {
      used += sizes.get(dir) ?? 0;
      return index >= 20 || used > 5 * 1024 * 1024;
    }).map(({ dir }) => rm(dir, { recursive: true, force: true })));
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

async function installDependencies(work: string, framework: SandboxSource["framework"], timeout = 300_000) {
  if (framework === "PYTEST") await writeFile(path.join(work, ".br-install.py"), await readFile(new URL("./install-python.py", import.meta.url)));
  const install = framework === "VITEST" ? "bun install --ignore-scripts" : "python -I .br-install.py";
  return docker(work, framework, install, "bridge", timeout);
}

// shortcut: in-flight installs are shared only inside one worker process; add a file lock before running several workers.
const preparing = new Map<string, Promise<void>>();

export function prepareDependencies(source: SandboxSource & { cacheDir: string }) {
  const pending = preparing.get(source.cacheDir);
  if (pending) return pending;
  const promise = installCache(source).finally(() => preparing.delete(source.cacheDir));
  preparing.set(source.cacheDir, promise);
  return promise;
}

async function installCache(source: SandboxSource & { cacheDir: string }) {
  const { framework, cacheDir } = source;
  const work = await mkdtemp(path.join(tmpdir(), "br-deps-"));
  try {
    const security = await extractExecutableSource(source, work);
    if (await lstat(cacheDir).then((stat) => stat.isDirectory(), () => false)) {
      await touchCache(cacheDir);
      return;
    }
    await rm(path.join(work, "__bloodyroar__"), { recursive: true, force: true });
    const installed = await installDependencies(work, framework);
    if (installed.code) throw new Error(security.findings.some(f => f.kind === "secret" || f.kind === "sensitive_file") ? "Dependency preparation failed; sensitive source output withheld" : scanAndMask(installed.log || "Dependency installation failed").content);
    await publishCache(work, cacheDir);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

export async function runInSandbox(input: SandboxSource & { patchPath?: string; files: { id: string; path: string; code: string }[]; installCommand: string; timeoutMs?: number; deadlineMs?: number }) {
  const root = await mkdtemp(path.join(tmpdir(), "br-run-")), work = path.join(root, "work");
  const cacheDir = input.patchPath ? undefined : input.cacheDir;
  const remaining = (limit: number) => Math.min(limit, Math.max(1, (input.deadlineMs ?? Infinity) - Date.now()));
  let log = "";
  let privateOutput = false;
  const finish = (status: "passed" | "failed" | "error" | "timeout", results: CaseResult[] = []) => ({ status, results: results.map(r => ({ ...r, message: privateOutput ? "Output withheld because source contains sensitive data" : scanAndMask(r.message ?? "").content })), log: privateOutput ? "Output withheld because source contains sensitive data" : scanAndMask(log).content.slice(-20_000) });
  try {
    if (!input.files.length || input.files.some((f) => !validTestPath(f.path)) || new Set(input.files.map((f) => f.path)).size !== input.files.length) throw new Error("Invalid test file paths");
    await mkdir(work);
    const guarded = path.join(root, "guarded");
    await mkdir(guarded);
    const security = await extractExecutableSource(input, guarded, remaining(60_000));
    privateOutput = security.findings.some(f => f.kind === "secret" || f.kind === "sensitive_file");
    let cached = false;
    const pending = cacheDir && preparing.get(cacheDir);
    if (pending) await Promise.race([pending.catch(() => undefined), sleep(remaining(300_000))]);
    if (cacheDir && await lstat(cacheDir).then((stat) => stat.isDirectory(), () => false)) {
      try {
        await copyDirectory(cacheDir, work, remaining(300_000));
        await touchCache(cacheDir);
        cached = true;
      } catch {
        await rm(work, { recursive: true, force: true });
        await mkdir(work);
      }
    }
    if (!cached) await extractArchive(input.snapshotPath, work, remaining(120_000));
    let pytestConfig: { name: string; content: string } | undefined;
    if (input.framework === "PYTEST") {
      for (const name of ["pytest.ini", "pyproject.toml", "tox.ini", "setup.cfg"]) {
        const content = await readFile(path.join(work, name), "utf8").catch((error: NodeJS.ErrnoException) => { if (error.code === "ENOENT") return null; throw error; });
        if (content === null) continue;
        if (name === "pyproject.toml" && !/^\s*\[tool\.pytest\.ini_options\]\s*(?:#.*)?$/m.test(content)) continue;
        if (name === "tox.ini" && !/^\s*\[pytest\]\s*(?:[#;].*)?$/m.test(content)) continue;
        if (name === "setup.cfg" && !/^\s*\[tool:pytest\]\s*(?:[#;].*)?$/m.test(content)) continue;
        pytestConfig = { name, content }; break;
      }
    }
    if (input.patchPath) {
      await writeFile(path.join(work, ".br.patch"), await readFile(input.patchPath));
      // git apply does not execute project code and rejects paths outside the work tree.
      const initialized = await command(["git", "init", "-q"], work);
      if (initialized.code) throw new Error("Could not initialize patch work tree");
      let stdout: string;
      try {
        ({ stdout } = await promisify(execFile)("git", ["apply", "--numstat", "-z", ".br.patch"], { cwd: work, maxBuffer: 10_000_000, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" } }));
      } catch { log += "Patch does not apply"; return finish("error"); }
      const fields = stdout.split("\0");
      for (let i = 0; i < fields.length; i++) {
        const entry = fields[i]!;
        if (!entry) continue;
        const name = entry.slice(entry.indexOf("\t", entry.indexOf("\t") + 1) + 1);
        const paths = name ? [name] : [fields[++i] ?? "", fields[++i] ?? ""];
        // Vitest 2.1.9 also loads workspace files with --config, so patches must not change them.
        if (paths.some((p) => /^(?:conftest\.py|pytest\.ini|sitecustomize\.py|usercustomize\.py|vitest\.config\..+|vite\.config\..+|vitest\.workspace\..+)$/.test(path.posix.basename(p)))) {
          log += "PATCH_TOUCHES_RUNNER_CONFIG"; return finish("error");
        }
      }
      const checked = await command(["git", "apply", "--check", ".br.patch"], work);
      const patch = checked.code ? checked : await command(["git", "apply", ".br.patch"], work);
      log += patch.log;
      if (patch.code) { log += "\nPatch does not apply"; return finish(patch.timedOut ? "timeout" : "error"); }
    }
    await rm(path.join(work, "__bloodyroar__"), { recursive: true, force: true });
    if (input.patchPath) {
      await rm(path.join(work, ".git"), { recursive: true, force: true });
      await rm(path.join(work, ".br.patch"), { force: true });
      const patchedSecurity = await assertExecutableSource(work);
      privateOutput ||= patchedSecurity.findings.some(f => f.kind === "secret" || f.kind === "sensitive_file");
    }
    if (!cached) {
      const installed = await installDependencies(work, input.framework, remaining(300_000));
      log = (log + installed.log).slice(-20_000);
      if (installed.code) return finish(installed.timedOut ? "timeout" : "error");
      if (cacheDir) await publishCache(work, cacheDir, remaining(300_000)).catch(() => undefined);
    }
    for (const file of input.files) {
      let current = work;
      for (const part of file.path.split("/")) {
        current = path.join(current, part);
        const stat = await lstat(current).catch(() => null);
        if (stat?.isSymbolicLink()) throw new Error("Symlink in test path");
      }
      await mkdir(path.dirname(current), { recursive: true, mode: 0o777 });
      await chmod(path.dirname(current), 0o777);
      await writeFile(current, file.code, { mode: 0o666 });
    }
    let testConfig: string;
    if (input.framework === "VITEST") {
      const candidates = ["vitest.config", "vite.config"].flatMap((name) => ["js", "mjs", "ts", "cjs", "mts", "cts"].map((ext) => name + "." + ext));
      let projectConfig: string | undefined;
      for (const name of candidates) if (await lstat(path.join(work, name)).then((stat) => stat.isFile(), () => false)) { projectConfig = name; break; }
      testConfig = ".br-vitest.config.mjs";
      await rm(path.join(work, testConfig), { recursive: true, force: true });
      const base = projectConfig ? `import project from ${JSON.stringify("./" + projectConfig)};` : "const project = {};";
      await writeFile(path.join(work, testConfig), `${base} export default async (env) => { const config = await (typeof project === "function" ? project(env) : project); return { ...config, test: { ...config.test, include: ${JSON.stringify(input.files.map((f) => f.path))} } }; };`);
    } else {
      // Pytest resolves relative ini paths from the config file's directory.
      testConfig = `.br-pytest${path.extname(pytestConfig?.name ?? "pytest.ini")}`;
      await rm(path.join(work, testConfig), { recursive: true, force: true });
      await writeFile(path.join(work, testConfig), pytestConfig?.content ?? "[pytest]\n");
    }
    const testPaths = input.files.map((file) => `'${file.path.replaceAll("'", "'\\''")}'`).join(" ");
    const result = await docker(work, input.framework, input.framework === "VITEST" ? `node node_modules/vitest/vitest.mjs run --config .br-vitest.config.mjs ${testPaths} --reporter=json --outputFile=/work/.br-results.json` : `python -m pytest -c ${testConfig} --rootdir=/work -p no:cacheprovider ${testPaths} --junitxml=/work/.br-results.xml -q`, "none", remaining(input.timeoutMs ?? 600_000));
    log = (log + result.log).slice(-20_000);
    if (result.timedOut) return finish("timeout");
    const report = path.join(work, input.framework === "VITEST" ? ".br-results.json" : ".br-results.xml");
    const stat = await lstat(report);
    if (!stat.isFile() || stat.size > 2_000_000) throw new Error("Invalid or oversized test report");
    const text = await readFile(report, "utf8");
    const parsed = input.framework === "VITEST" ? parseVitest(text, input.files) : await parseJunit(report, input.files);
    if (input.framework === "VITEST") {
      const suites = (JSON.parse(text) as { testResults?: Array<{ message?: string }> }).testResults ?? [];
      for (const suite of suites) if (suite.message) log = (log + "\n" + suite.message).slice(-20_000);
    }
    if (!parsed.length) log = (log + "\nNo assertion results: " + text.slice(-6000)).slice(-20_000);
    const results = completeResults(input.files.map((f) => f.id), parsed);
    return finish(result.code === 0 && results.every((r) => r.status === "passed") ? "passed" : "failed", results);
  } catch (error) { log += `\n${error instanceof Error ? error.message : String(error)}`; return finish("error"); }
  finally { await rm(root, { recursive: true, force: true }); }
}
