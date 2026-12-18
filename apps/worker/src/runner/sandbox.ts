import { scanAndMask } from "@bloody-roar/shared/ai/scanner";
import { guardContainer, assertExecutableSource, type SourceSecurityObserver } from "./source-security";
import { randomUUID } from "node:crypto";
import { chmod, lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validTestPath } from "@bloody-roar/shared/test-runner";
import { command } from "./command";

export type CaseResult = { testCaseId: string; status: "passed" | "failed" | "skipped"; message?: string; assertion?: boolean };
export function readRunReport(text: string, nonce: string, files: { id: string; path: string }[], exit: number): CaseResult[] {
  const report = JSON.parse(text);
  if (report?.version !== 1 || report.nonce !== nonce || !Array.isArray(report.results) || report.results.length !== files.length || ![0, 1].includes(exit)) throw new Error("Incomplete test report");
  const results = files.map((file) => {
    const matches = report.results.filter((r: Partial<CaseResult> & { path: string; collectionFailure?: boolean }) =>
      r?.path === file.path && (r.collectionFailure === true
        ? r.testCaseId === undefined && r.status === "failed" && !r.assertion && typeof r.message === "string"
        : r.testCaseId === file.id));
    if (matches.length !== 1 || !["passed", "failed", "skipped"].includes(matches[0].status)) throw new Error("Unexpected test result");
    if (matches[0].collectionFailure === true) return { testCaseId: file.id, status: "failed" as const, assertion: false, message: "Collection failure: " + matches[0].message.slice(0, 1900) };
    const { status, message, assertion } = matches[0];
    return { testCaseId: file.id, status, message: typeof message === "string" ? message.slice(0, 2000) : "", assertion: assertion === true };
  });
  if ((exit === 1) !== results.some(r => r.status === "failed")) throw new Error("Test exit disagrees with report");
  return results;
}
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
    const link = result.log.match(/^ValueError: Archive contains (?:an unsafe link|a link or special file): ([^\r\n]+)/m);
    if (link) throw new Error(`Archive contains a link or special file: ${link[1]!.slice(0, 250)}`);
    const reason = ["Archive exceeds", "Unsafe archive entry", "Archive has duplicate entries"].find(text => result.log.includes(text));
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
type SandboxSource = { scanOwner?: string; snapshotPath: string; framework: "VITEST" | "PYTEST"; cacheDir?: string; onSecurityReport?: SourceSecurityObserver };

async function extractExecutableSource(source: SandboxSource, destination: string, timeoutMs?: number) {
  await extractArchive(source.snapshotPath, destination, timeoutMs).catch(async error => {
    await source.onSecurityReport?.({ version: "", contentHash: "", complete: false, findings: [], engines: {}, scanMs: 0, issues: ["Source extraction could not be completed. Retry or replace the source."] });
    throw error;
  });
  return assertExecutableSource(destination, source.onSecurityReport, source.scanOwner);
}

export const runnerImage = "bloodyroar-test-runner:4";
export const pythonRunnerImage = "bloodyroar-test-runner-python:4";

export function dependencyCacheDir(snapshotDir: string, sha256: string, framework: SandboxSource["framework"]) {
  return path.join(snapshotDir, "..", "deps-cache", `${sha256}-${framework}-runner4`);
}

let activeContainers = 0;
const containerWaiters: (() => void)[] = [];

async function docker(work: string, framework: SandboxSource["framework"], script: string, network: "none" | "bridge", timeout: number, run?: { nonce: string; probeNonce?: string | undefined; report: (chunk: string) => void }) {
  const queuedAt = performance.now();
  if (activeContainers >= 2) await new Promise<void>(resolve => containerWaiters.push(resolve));
  else activeContainers++;
  const name = `br-${randomUUID()}`;
  const image = framework === "VITEST" ? runnerImage : pythonRunnerImage;
  const uid = process.getuid?.(), user = uid ? `${uid}:${process.getgid?.() || 1000}` : "1000:1000";
  const args = ["docker", "run", "--rm", "--name", name, "--network", network, "--memory", "2g", "--cpus", "2", "--pids-limit", "256", "--cap-drop=ALL", "--security-opt=no-new-privileges", "--read-only", "--tmpfs", "/tmp:rw,nosuid,size=256m", "--user", user, "-e", "HOME=/tmp", ...(run ? ["-i", "-v", fileURLToPath(new URL("./reporters", import.meta.url)) + ":/br-reporters:ro", ...(run.probeNonce ? ["-e", "BR_RUN_NONCE=" + run.probeNonce] : [])] : []), "-e", "PYTHONPATH=/br-reporters:/opt/br-pytest:/work/.br-deps:/work/src:/work", "-e", "PYTEST_DISABLE_PLUGIN_AUTOLOAD=1", "-v", `${work}:/work`, "-w", "/work", image, "sh", "-c", run ? `exec 3<&0 0</dev/null 4>&1 1>&2; ${script}` : script];
  try {
    return await command(args, work, Math.max(1, timeout - (performance.now() - queuedAt)), 20_000, run && { stdin: run.nonce + "\n", stdout: run.report });
  } finally {
    await command(["docker", "rm", "-f", name], work, 10_000).catch(() => undefined);
    const next = containerWaiters.shift();
    if (next) next(); else activeContainers--;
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
    const caches = await Promise.all(entries.filter((entry) => entry.isDirectory() && /^[a-f0-9]{64}-(?:VITEST|PYTEST)-runner[234]$/.test(entry.name)).map(async (entry) => {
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
    await extractExecutableSource(source, work);
    await rm(path.join(work, "__bloodyroar__"), { recursive: true, force: true });
    if (await lstat(cacheDir).then((stat) => stat.isDirectory(), () => false)) {
      await touchCache(cacheDir);
      return;
    }

    const installed = await installDependencies(work, framework);
    if (installed.code) throw new Error("Dependency installation failed");
    await publishCache(work, cacheDir);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

export type LiveCase = { testCaseId: string; status: CaseResult["status"] | "running" | "pending"; message?: string; durationMs?: number };

async function restoreDependencies(work: string, cacheDir: string, framework: SandboxSource["framework"]) {
  const directory = framework === "PYTEST" ? ".br-deps" : "node_modules";
  const source = path.join(cacheDir, directory);
  const destination = path.join(work, directory);
  if (!await lstat(source).then(stat => stat.isDirectory(), () => false)) return false;
  if (framework === "VITEST") {
    const manifest = JSON.stringify(JSON.parse(await readFile(path.join(cacheDir, "package.json"), "utf8")));
    if (/workspaces|patchedDependencies|workspace:|file:|link:|portal:|":\s*"\.\.?\//.test(manifest)) return false;
  }
  await mkdir(destination);
  try {
    await copyDirectory(source, destination);
    await touchCache(cacheDir);
    return true;
  } catch {
    await rm(destination, { recursive: true, force: true });
    return false;
  }
}

export async function runInSandbox(input: SandboxSource & { onCase?: (item: LiveCase) => void; onPhase?: (phase: string) => void; probe?: boolean; patchPath?: string; files: { id: string; path: string; code: string }[]; installCommand: string; timeoutMs?: number; deadlineMs?: number }) {
  const started = performance.now();
  const timings = { extractionMs: 0, dependenciesMs: 0, importCollectionExecutionMs: 0, collectionMs: null as number | null, testExecutionMs: null as number | null, totalMs: 0 };
  let cache: "cold" | "warm" = "cold";
  const nonce = randomUUID(), probeNonce = randomUUID();
  let reportText = "", buffer = "", received = 0;
  const live = new Map<string, LiveCase>();
  function receive(chunk: string) {
    received += chunk.length;
    if (received > 4_000_000) return;
    const lines = (buffer + chunk).split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.startsWith("case ")) {
        reportText += line + "\n";
        continue;
      }
      if (!input.onCase || line.length > 20_000) continue;
      let event;
      try { event = JSON.parse(line.slice(5)); } catch { continue; }
      if (event?.nonce !== nonce || !input.files.some(file => file.id === event.testCaseId && file.path === event.path)) continue;
      const { testCaseId, status, durationMs } = event;
      const previous = live.get(testCaseId);
      if (previous && (previous.status !== "running" || status === "running")) continue;
      if (!["running", "passed", "failed", "skipped"].includes(status)) continue;
      const item: LiveCase = { testCaseId, status };
      if (Number.isFinite(durationMs) && durationMs >= 0) item.durationMs = Math.round(durationMs);
      if (status === "failed" && typeof event.message === "string") item.message = mask(event.message.slice(0, 2000));
      live.set(testCaseId, item);
      input.onCase(item);
    }
  }
  const root = await mkdtemp(path.join(tmpdir(), "br-run-")), work = path.join(root, "work");
  const cacheDir = input.patchPath ? undefined : input.cacheDir;
  const deadlineExpired = () => input.deadlineMs !== undefined && Date.now() >= input.deadlineMs;
  const remaining = (limit: number) => {
    if (deadlineExpired()) throw new Error("Sandbox deadline expired");
    return Math.min(limit, Math.max(1, (input.deadlineMs ?? Infinity) - Date.now()));
  };
  let log = "";
  let privateOutput = false;
  let measurement: { actual: string } | { error: string } | undefined;
  const mask = (text: string) => privateOutput ? "Output withheld because source contains sensitive data" : scanAndMask(text).content;
  const finish = (status: "passed" | "failed" | "error" | "timeout", results: CaseResult[] = []) => ({
    nonce, status, cache,
    results: results.map(result => {
      const durationMs = live.get(result.testCaseId)?.durationMs;
      return { ...result, message: mask(result.message ?? ""), ...(durationMs !== undefined && { durationMs }) };
    }),
    measurement: privateOutput && measurement ? { error: "SENSITIVE_SOURCE_OUTPUT" } : measurement,
    timings: { ...timings, totalMs: performance.now() - started },
    log: mask(log).slice(-20_000),
  });
  try {
    if (!input.files.length || input.files.some((f) => !validTestPath(f.path)) || new Set(input.files.map((f) => f.path)).size !== input.files.length) throw new Error("Invalid test file paths");
    remaining(60_000);
    input.onPhase?.("Verifying source");
    const extractionStart = performance.now();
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
        cache = "warm";
      } catch {
        await rm(work, { recursive: true, force: true });
        await mkdir(work);
      }
    }
    if (!cached) await rename(guarded, work);
    timings.extractionMs = performance.now() - extractionStart;
    let pytestConfig = "[pytest]\n";
    if (input.framework === "PYTEST") {
      for (const name of ["pytest.ini", "pyproject.toml", "tox.ini", "setup.cfg"]) {
        const content = await readFile(path.join(work, name), "utf8").catch((error: NodeJS.ErrnoException) => { if (error.code === "ENOENT") return null; throw error; });
        if (content === null) continue;
        if (name === "pyproject.toml" && !/^\s*\[tool\.pytest\.ini_options\]\s*(?:#.*)?$/m.test(content)) continue;
        if (name === "tox.ini" && !/^\s*\[pytest\]\s*(?:[#;].*)?$/m.test(content)) continue;
        if (name === "setup.cfg" && !/^\s*\[tool:pytest\]\s*(?:[#;].*)?$/m.test(content)) continue;
        const options: Record<string, string> = {}, section = name === "pyproject.toml" ? "tool.pytest.ini_options" : name === "setup.cfg" ? "tool:pytest" : "pytest";
        let inside = false, key = "";
        for (const line of content.split(/\r?\n/)) {
          if (!line.trim() || /^\s*[#;]/.test(line)) continue;
          const header = line.match(/^\s*\[\[?([^\]]+)\]\]?\s*(?:[#;].*)?$/);
          if (header) { inside = header[1]!.trim() === section; key = ""; continue; }
          const pair = inside && line.match(/^(\S[^=:]*?)\s*[=:]\s*(.*)$/);
          if (pair) options[key = pair[1]!] = pair[2]!;
          else if (inside && key) options[key] += " " + line.trim();
        }
        const pythonpath = (name === "pyproject.toml" ? [...(options.pythonpath ?? "").matchAll(/"([^"]*)"|'([^']*)'/g)].map((match) => match[1] ?? match[2]!) : (options.pythonpath ?? "").split(/\s+/)).filter((entry) => /^[\w.\/-]+$/.test(entry));
        const namespaces = String(options.consider_namespace_packages).toLowerCase();
        pytestConfig += (pythonpath.length ? `pythonpath = ${pythonpath.join(" ")}\n` : "") + (namespaces === "true" || namespaces === "false" ? `consider_namespace_packages = ${namespaces}\n` : "");
        break;
      }
    }
    let canRestore = Boolean(input.patchPath && input.cacheDir);
    if (input.patchPath) {
      input.onPhase?.("Applying patch");
      await writeFile(path.join(work, ".br.patch"), await readFile(input.patchPath));
      // git apply does not execute project code and rejects paths outside the work tree.
      const initialized = await command(["git", "init", "-q"], work);
      if (initialized.code) throw new Error("Could not initialize patch work tree");
      let stdout = "";
      const numstat = await command(["git", "apply", "--numstat", "-z", ".br.patch"], work, undefined, undefined, { stdin: "", stdout: (chunk) => { if (stdout.length <= 10_000_000) stdout += chunk; } });
      if (numstat.code !== 0 || stdout.length > 10_000_000) { log += "Patch does not apply"; return finish("error"); }
      const fields = stdout.split("\0");
      for (let i = 0; i < fields.length; i++) {
        const entry = fields[i]!;
        if (!entry) continue;
        const name = entry.slice(entry.indexOf("\t", entry.indexOf("\t") + 1) + 1);
        const paths = name ? [name] : [fields[++i] ?? "", fields[++i] ?? ""];
        if (paths.some(p => !/\.(?:[cm]?[jt]sx?|py)$/.test(p) || /(^|\/)(node_modules|\.br-deps|patches)(\/|$)/i.test(p))) canRestore = false;
        // Vitest 2.1.9 also loads workspace files with --config, so patches must not change them.
        if (paths.some((p) => /^(?:conftest\.py|pytest\.ini|sitecustomize\.py|usercustomize\.py|vitest\.config\..+|vite\.config\..+|vitest\.workspace\..+|br_(?:expect|report)\..+)$/.test(path.posix.basename(p)) || p.split("/").includes("br-reporters"))) {
          log += "PATCH_TOUCHES_RUNNER_CONFIG"; return finish("error");
        }
      }
      const checked = await command(["git", "apply", "--check", ".br.patch"], work);
      const patch = checked.code ? checked : await command(["git", "apply", ".br.patch"], work);
      log += patch.log;
      if (patch.code) {
        const missing = [...new Set([...patch.log.matchAll(/^error: (.+): No such file or directory$/gm)].map((match) => match[1]!))].slice(0, 20);
        if (missing.length) {
          const byName = new Map(missing.map((file) => [path.posix.basename(file), [] as string[]]));
          const walk = async (dir: string, depth: number): Promise<void> => {
            if (depth > 12) return;
            remaining(1);
            for (const entry of await readdir(path.join(work, dir), { withFileTypes: true })) {
              if (entry.name === ".git" || entry.name === "node_modules" || entry.isSymbolicLink()) continue;
              const rel = dir ? `${dir}/${entry.name}` : entry.name;
              if (entry.isDirectory()) await walk(rel, depth + 1);
              else if ((byName.get(entry.name)?.length ?? 3) < 3) byName.get(entry.name)!.push(rel);
            }
          };
          await walk("", 0);
          log += "\nPaths in the patch that are not in the source:\n" + missing.map((file) => {
            const similar = byName.get(path.posix.basename(file)) ?? [];
            return `- ${file}${similar.length ? ` (did you mean ${similar.join(" or ")}?)` : ""}`;
          }).join("\n");
        }
        log += "\nPatch does not apply"; return finish(patch.timedOut ? "timeout" : "error");
      }
    }
    await rm(path.join(work, "__bloodyroar__"), { recursive: true, force: true });
    if (input.patchPath) {
      await rm(path.join(work, ".git"), { recursive: true, force: true });
      await rm(path.join(work, ".br.patch"), { force: true });
      input.onPhase?.("Scanning patched source");
      const patchedSecurity = await assertExecutableSource(work, undefined, input.scanOwner);
      privateOutput ||= patchedSecurity.findings.some(f => f.kind === "secret" || f.kind === "sensitive_file");
    }
    const dependencyStart = performance.now();
    if (canRestore && input.cacheDir) {
      input.onPhase?.("Restoring dependencies");
      cached = await restoreDependencies(work, input.cacheDir, input.framework).catch(() => false);
      if (cached) cache = "warm";
      timings.dependenciesMs = performance.now() - dependencyStart;
    }
    if (!cached) {
      input.onPhase?.("Installing dependencies");
      const installed = await installDependencies(work, input.framework, remaining(300_000));
      timings.dependenciesMs = performance.now() - dependencyStart;
      const installLog = privateOutput ? "" : scanAndMask(installed.log).content;
      log = (log + installLog).slice(-20_000);
      if (installed.code) {
        const status = installed.timedOut ? "timeout" : "error";
        const prefix = "Dependency install failed: ";
        if (privateOutput) return { ...finish(status), log: prefix + (installed.timedOut ? "timed out" : "[REDACTED]") };
        const lastLine = installLog.split("\n").map((line) => line.trim()).filter(Boolean).at(-1) ?? "no output";
        const detail = installed.timedOut ? "timed out" : lastLine.slice(0, 200);
        log = `${log}\n${prefix}${detail}`.slice(-20_000);
        return finish(status);
      }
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
      const load = projectConfig ? `(await import(${JSON.stringify("./" + projectConfig)})).default` : "{}";
      for (const name of await readdir(work)) if (/^vitest\.(?:workspace|projects)\./.test(name)) await rm(path.join(work, name), { recursive: true, force: true });
      await writeFile(path.join(work, testConfig), `import RunReporter from "/br-reporters/vitest.mjs"; import { readFileSync, closeSync } from "node:fs"; let nonce = ""; try { nonce = readFileSync(3, "utf8").trim(); closeSync(3); } catch {} const reporter = new RunReporter(nonce); export default async (env) => { const project = ${load}; const config = (await (typeof project === "function" ? project(env) : project)) ?? {}; const test = config.test ?? {}; return { resolve: config.resolve, test: { alias: test.alias, environment: ["node", "jsdom", "happy-dom"].includes(test.environment) ? test.environment : "node", reporters: [reporter], setupFiles: ["/br-reporters/br_expect.mjs"], include: ${JSON.stringify(input.files.map((f) => f.path))} } }; };`);
    } else {
      testConfig = ".br-pytest.ini";
      await rm(path.join(work, testConfig), { recursive: true, force: true });
      await writeFile(path.join(work, testConfig), pytestConfig);
    }
    const testPaths = input.files.map((file) => `'${file.path.replaceAll("'", "'\\''")}'`).join(" ");
    input.onPhase?.("Running tests");
    const executionStart = performance.now();
    const result = await docker(work, input.framework, input.framework === "VITEST" ? `node /opt/br-runner/node_modules/vitest/vitest.mjs run --config .br-vitest.config.mjs ${testPaths}` : `python -P -S -m pytest -p br_report -p pytest_asyncio.plugin -p pytest_mock -c ${testConfig} --rootdir=/work --noconftest -p no:cacheprovider ${testPaths} -q`, "none", remaining(input.timeoutMs ?? 600_000), { nonce, probeNonce: input.probe ? probeNonce : undefined, report: receive });
    timings.importCollectionExecutionMs = performance.now() - executionStart;
    log = (log + result.log).slice(-20_000);
    if (result.timedOut) return finish("timeout");
    input.onPhase?.("Verifying results");
    if (received > 4_000_000) throw new Error("Oversized test output");
    reportText += buffer;
    const lines = reportText.trim().split("\n");
    const text = lines[0] ?? "";
    if (lines.length > 1) { log = (log + "\nMultiple test reports").slice(-20_000); return finish("error"); }
    if (!text) { log = (log + "\nNo test report: the test process exited early").slice(-20_000); return finish("error"); }
    if (reportText.length > 2_000_000) throw new Error("Invalid or oversized test report");
    const results = readRunReport(text, nonce, input.files, result.code);
    const stages = JSON.parse(text).timings;
    for (const key of ["collectionMs", "testExecutionMs"] as const) if (typeof stages?.[key] === "number" && Number.isFinite(stages[key]) && stages[key] >= 0) timings[key] = stages[key];
    if (input.probe && result.code === 0 && results.length === 1 && results[0]?.status === "passed") {
      const output = path.join(work, `.br-probe-${probeNonce}.json`);
      const stat = await lstat(output);
      if (!stat.isFile() || stat.size > 4096) throw new Error("Invalid probe output");
      const value = JSON.parse(await readFile(output, "utf8"));
      if (value?.nonce !== probeNonce) throw new Error("Invalid probe output");
      if (typeof value.actual === "string" && value.actual.length <= 500) measurement = { actual: value.actual };
      else if (["EXCEPTION", "VALUE_UNSUPPORTED"].includes(value.error)) measurement = { error: value.error };
      else throw new Error("Invalid probe output");
    }
    return finish(result.code === 0 && results.every((r) => r.status === "passed") ? "passed" : "failed", results);
  } catch (error) {
    const expired = deadlineExpired();
    const timedOut = expired || error instanceof Error && error.message === "Source operation timed out";
    log += `\n${expired ? "Sandbox deadline expired" : error instanceof Error ? error.message : String(error)}`;
    return finish(timedOut ? "timeout" : "error");
  }
  finally { await rm(root, { recursive: true, force: true }); }
}
