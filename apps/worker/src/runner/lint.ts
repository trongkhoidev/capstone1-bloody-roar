import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { addedLines, lintTool, onlyAddedLines, type LintFinding } from "@bloody-roar/shared/lint-patch";
import { scanAndMask } from "@bloody-roar/shared/ai/scanner";
import { command } from "./command";
import { extractArchive } from "./sandbox";

export const lintImage = "bloodyroar-lint-runner:1";
export const LINT_VERSIONS = { biome: "1.9.4", ruff: "0.9.10" } as const;
const MAX_FINDINGS = 200;

export async function lintPatch(input: { snapshotPath: string; patch: string; timeoutMs?: number }) {
  const added = addedLines(input.patch);
  const files = [...added.keys()].filter((file) => lintTool(file) && !file.split("/").includes(".."));
  const biome = files.filter((file) => lintTool(file) === "biome"), ruff = files.filter((file) => lintTool(file) === "ruff");
  const tools = [biome.length ? "biome" : "", ruff.length ? "ruff" : ""].filter(Boolean);
  const result = { tool: tools.join("+") || null, version: tools.map((tool) => `${tool} ${LINT_VERSIONS[tool as keyof typeof LINT_VERSIONS]}`).join(", "), findings: [] as LintFinding[] };
  if (!files.length) return result;
  const root = await mkdtemp(path.join(tmpdir(), "br-lint-")), work = path.join(root, "work"), name = `br-lint-${randomUUID()}`;
  const deadline = Date.now() + (input.timeoutMs ?? 120_000), remaining = () => Math.max(1, deadline - Date.now());
  try {
    await mkdir(work);
    await extractArchive(input.snapshotPath, work, remaining());
    await writeFile(path.join(root, "submission.patch"), input.patch);
    const env = { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" };
    const git = (args: string[]) => promisify(execFile)("git", args, { cwd: work, env, timeout: remaining() });
    await git(["init", "-q"]);
    await git(["apply", path.join(root, "submission.patch")]);
    await rm(path.join(work, ".git"), { recursive: true, force: true });
    await chmod(work, 0o777);
    const quote = (list: string[]) => list.map((file) => `'${file.replaceAll("'", "'\\''")}'`).join(" ");
    const script = [
      biome.length ? `/opt/br-lint/node_modules/.bin/biome lint --colors=off --config-path=/opt/br-lint/biome.json --reporter=json ${quote(biome)} 2>/dev/null > /tmp/biome.json || true` : "",
      ruff.length ? `ruff check --isolated --output-format json --no-cache ${quote(ruff)} 2>/dev/null > /tmp/ruff.json || true` : "",
      "cat /tmp/biome.json 2>/dev/null; echo @@BR@@; cat /tmp/ruff.json 2>/dev/null",
    ].filter(Boolean).join("; ");
    const uid = process.getuid?.(), user = uid ? `${uid}:${process.getgid?.() || 1000}` : "1000:1000";
    const run = await command(["docker", "run", "--rm", "--name", name, "--network", "none", "--memory", "1g", "--cpus", "1", "--pids-limit", "128", "--cap-drop=ALL", "--security-opt=no-new-privileges", "--read-only", "--tmpfs", "/tmp:rw,nosuid,size=64m", "--user", user, "-e", "HOME=/tmp", "-v", `${work}:/work:ro`, "-w", "/work", lintImage, "sh", "-c", script], work, remaining(), 20_000_000);
    if (run.timedOut) throw new Error("Lint timed out");
    const [biomeText = "", ruffText = ""] = run.log.split("@@BR@@");
    const found: LintFinding[] = [];
    if (biomeText.trim()) {
      const report = JSON.parse(biomeText.slice(biomeText.indexOf("{"))) as { diagnostics: Array<{ category: string; severity: string; description: string; location?: { path?: { file?: string }; span?: [number, number] | null } }> };
      for (const item of report.diagnostics) {
        const file = item.location?.path?.file, offset = item.location?.span?.[0];
        if (!file || offset === undefined) continue;
        const text = await readFile(path.join(work, file), "utf8").catch(() => "");
        found.push({ file, line: Buffer.from(text).subarray(0, offset).toString("utf8").split("\n").length, rule: item.category, message: item.description, severity: item.severity === "error" ? "error" : item.severity === "warning" ? "warning" : "info" });
      }
    }
    if (ruffText.trim()) {
      const report = JSON.parse(ruffText) as Array<{ code: string | null; message: string; filename: string; location: { row: number } }>;
      for (const item of report) found.push({ file: path.posix.relative("/work", item.filename), line: item.location.row, rule: item.code ?? "syntax", message: item.message, severity: "warning" });
    }
    result.findings = onlyAddedLines(found, added).slice(0, MAX_FINDINGS).map((finding) => ({ ...finding, message: scanAndMask(finding.message).content.slice(0, 300) }));
    return result;
  } finally {
    await command(["docker", "rm", "-f", name], root, 10_000).catch(() => undefined);
    await rm(root, { recursive: true, force: true });
  }
}
