import { randomUUID } from "node:crypto";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { addedLines, lintTool, onlyAddedLines, type LintFinding } from "@bloody-roar/shared/lint-patch";
import { safeRelativePath } from "@bloody-roar/shared/test-runner";
import { scanAndMask } from "@bloody-roar/shared/ai/scanner";
import { command } from "./command";
import { extractArchive } from "./sandbox";

export const lintImage = "bloodyroar-lint-runner:1";
export const LINT_VERSIONS = { biome: "1.9.4", ruff: "0.9.10" } as const;
const MAX_FINDINGS = 200;

export async function lintPatch(input: { snapshotPath: string; patch: string; timeoutMs?: number }) {
  const files = [...addedLines(input.patch)].filter(([file, lines]) => lines.size && safeRelativePath(file) && lintTool(file)).map(([file]) => file);
  const biome = files.filter((file) => lintTool(file) === "biome"), ruff = files.filter((file) => lintTool(file) === "ruff");
  const tools = [biome.length ? "biome" : "", ruff.length ? "ruff" : ""].filter(Boolean);
  const result = { tool: tools.join("+") || null, version: tools.map((tool) => `${tool} ${LINT_VERSIONS[tool as keyof typeof LINT_VERSIONS]}`).join(", "), findings: [] as LintFinding[] };
  if (!files.length) return result;
  const root = await mkdtemp(path.join(tmpdir(), "br-lint-")), work = path.join(root, "work"), name = `br-lint-${randomUUID()}`;
  const deadline = Date.now() + (input.timeoutMs ?? 120_000), remaining = () => Math.max(1, deadline - Date.now());
  try {
    await mkdir(work);
    await extractArchive(input.snapshotPath, work, remaining());
    const patchPath = path.join(root, "submission.patch");
    await writeFile(patchPath, input.patch);
    const applied = await command(["env", "LC_ALL=C", "git", "apply", "--verbose", "--whitespace=nowarn", patchPath], work, remaining(), input.patch.length * 4 + 1000);
    if (applied.code !== 0) throw new Error("Could not apply the patch for linting");
    const offsets = new Map<string, number>();
    let section = 0;
    for (const line of applied.log.split("\n")) {
      if (line.startsWith("Checking patch ")) section++;
      const hunk = line.match(/^Hunk #(\d+) succeeded at \d+ \(offset (-?\d+) lines?\)\.$/);
      if (hunk) offsets.set(`${section}:${hunk[1]}`, Number(hunk[2]));
    }
    const added = addedLines(input.patch, (section, hunk) => offsets.get(`${section}:${hunk}`) ?? 0);
    await chmod(work, 0o777);
    const quote = (list: string[]) => list.map((file) => `'${("./" + file).replaceAll("'", "'\\''")}'`).join(" ");
    const script = [
      "set -e",
      biome.length ? `/opt/br-lint/node_modules/.bin/biome lint --colors=off --config-path=/opt/br-lint/biome.json --reporter=json ${quote(biome)} > /tmp/biome.json || [ "$?" -eq 1 ]; test -s /tmp/biome.json; cat /tmp/biome.json` : "",
      "printf '\n@@BR@@\n'",
      ruff.length ? `ruff check --isolated --output-format json --no-cache ${quote(ruff)} > /tmp/ruff.json || [ "$?" -eq 1 ]; test -s /tmp/ruff.json; cat /tmp/ruff.json` : "",
    ].filter(Boolean).join("; ");
    const uid = process.getuid?.(), user = uid ? `${uid}:${process.getgid?.() || 1000}` : "1000:1000";
    let reportText = "";
    const run = await command(["docker", "run", "--rm", "--name", name, "--network", "none", "--memory", "1g", "--cpus", "1", "--pids-limit", "128", "--cap-drop=ALL", "--security-opt=no-new-privileges", "--read-only", "--tmpfs", "/tmp:rw,nosuid,size=64m", "--user", user, "-e", "HOME=/tmp", "-v", `${work}:/work:ro`, "-w", "/work", lintImage, "sh", "-c", script], work, remaining(), 20_000, { stdin: "", stdout: (chunk) => { if (reportText.length <= 20_000_000) reportText += chunk; } });
    if (run.timedOut) throw new Error("Lint timed out");
    if (run.code !== 0 || reportText.length > 20_000_000) throw new Error("Lint runner could not finish");
    const [biomeText = "", ruffText = ""] = reportText.split("\n@@BR@@\n");
    const found: LintFinding[] = [];
    if (biomeText.trim()) {
      const report = JSON.parse(biomeText.slice(biomeText.indexOf("{"))) as { diagnostics: Array<{ category: string; severity: string; description: string; location?: { path?: { file?: string }; span?: [number, number] | null } }> };
      for (const item of report.diagnostics) {
        const file = item.location?.path?.file?.replace(/^\.\//, ""), offset = item.location?.span?.[0];
        if (!file || !added.has(file) || offset === undefined) continue;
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
