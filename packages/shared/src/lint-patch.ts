export type LintFinding = { file: string; line: number; rule: string; message: string; severity: "error" | "warning" | "info" };

const GIT_ESCAPES: Record<string, string> = { '"': '"', "\\": "\\", a: "\x07", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t", v: "\v" };

export function patchPath(value: string) {
  const path = value.split("\t")[0]!;
  const unquoted = path.startsWith('"') && path.endsWith('"')
    ? path.slice(1, -1).replace(/(?:\\[0-3][0-7]{2})+|\\(["\\abfnrtv])/g, (match, escape?: string) =>
        escape ? GIT_ESCAPES[escape]! : new TextDecoder().decode(Uint8Array.from(match.slice(1).split("\\"), (byte) => parseInt(byte, 8))))
    : path;
  return unquoted.replace(/^b\//, "");
}

export function addedLines(patch: string, hunkOffset?: (section: number, hunk: number) => number) {
  const files = new Map<string, Set<number>>();
  let current: Set<number> | null = null, next = 0, oldLines = 0, newLines = 0;
  let section = 0, hunkIndex = 0, hasGitHeader = false;
  for (const raw of patch.split(/\r?\n/)) {
    if (oldLines > 0 || newLines > 0) {
      if (raw.startsWith("+")) { current?.add(next++); newLines--; }
      else if (raw.startsWith("-")) oldLines--;
      else if (raw === "" || raw.startsWith(" ")) { next++; oldLines--; newLines--; }
      continue;
    }
    if (raw.startsWith("diff --git ")) {
      current = null;
      section++;
      hunkIndex = 0;
      hasGitHeader = true;
    }
    if (raw.startsWith("+++ ")) {
      if (!hasGitHeader) {
        section++;
        hunkIndex = 0;
      }
      hasGitHeader = false;
      const name = patchPath(raw.slice(4));
      current = name === "/dev/null" ? null : files.get(name) ?? new Set();
      if (current) files.set(name, current);
      continue;
    }
    const hunk = raw.match(/^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
    if (hunk) {
      oldLines = Number(hunk[1] ?? 1);
      next = Number(hunk[2]) + (hunkOffset?.(section, ++hunkIndex) ?? 0);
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
