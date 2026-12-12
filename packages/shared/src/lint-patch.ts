export type LintFinding = { file: string; line: number; rule: string; message: string; severity: "error" | "warning" | "info" };

export function addedLines(patch: string) {
  const files = new Map<string, Set<number>>();
  let current: Set<number> | null = null, next = 0, oldLines = 0, newLines = 0;
  for (const raw of patch.split(/\r?\n/)) {
    if (oldLines > 0 || newLines > 0) {
      if (raw.startsWith("+")) { current?.add(next++); newLines--; }
      else if (raw.startsWith("-")) oldLines--;
      else if (raw.startsWith(" ")) { next++; oldLines--; newLines--; }
      continue;
    }
    if (raw.startsWith("diff --git ")) current = null;
    if (raw.startsWith("+++ ")) {
      const name = raw.slice(4).split("\t")[0]!.replace(/^b\//, "");
      current = name === "/dev/null" ? null : files.get(name) ?? new Set();
      if (current) files.set(name, current);
      continue;
    }
    const hunk = raw.match(/^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
    if (hunk) {
      oldLines = Number(hunk[1] ?? 1);
      next = Number(hunk[2]);
      newLines = Number(hunk[3] ?? 1);
    }
  }
  return files;
}

export function lintTool(file: string) {
  if (/\.(?:[cm]?[jt]s|[jt]sx)$/.test(file)) return "biome" as const;
  if (/\.py$/.test(file)) return "ruff" as const;
  return null;
}

export function onlyAddedLines(findings: LintFinding[], added: Map<string, Set<number>>) {
  return findings.filter((finding) => added.get(finding.file)?.has(finding.line));
}
