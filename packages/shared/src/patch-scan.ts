export const PATCH_FLAG_LABELS = {
  LOOSE_COMPARISON: "An approved test uses a loose comparison",
  FORCED_EXIT: "Forces the process to exit",
  MODULE_TABLE: "Reads or edits the module table",
  GC_ACCESS: "Inspects live objects through the garbage collector",
  PROC_SELF: "Reads the process's own memory or files",
  BUILTINS_ASSIGN: "Reassigns built-in functions",
  GLOBAL_TEST_FUNCTION: "Replaces a global test function",
} as const;

export type PatchFlag = keyof typeof PATCH_FLAG_LABELS;

const RUNNER_INTERNALS = [
  /br_report/, /br-reporters/, /\.br-results/, /\.br-probe/, /BR_RUN_NONCE/, /\/opt\/br-/, /__bloodyroar__\//,
  /\b(?:def|class|function|const|let|var)\s+(?:br_expect|brExpect)\b/, /\b(?:br_expect|brExpect)\s*=(?!=)/,
];

const RISKY: Array<[PatchFlag, RegExp]> = [
  ["FORCED_EXIT", /\bos\._exit\b|\bprocess\.(?:exit|reallyExit)\b/],
  ["MODULE_TABLE", /\bsys\.modules\b/],
  ["GC_ACCESS", /\bgc\.get_objects\b/],
  ["PROC_SELF", /\/proc\/self\b/],
  ["BUILTINS_ASSIGN", /\bbuiltins\.\w+\s*=(?!=)/],
  ["GLOBAL_TEST_FUNCTION", /\bglobalThis\.(?:expect|describe|it)\s*=(?!=)/],
];

export function patchLines(patch: string) {
  const lines: Array<string | null> = [];
  let oldLines = 0, newLines = 0;
  for (const raw of patch.split(/\r?\n/)) {
    if ((oldLines > 0 || newLines > 0) && (raw === "" || /^[+\- ]/.test(raw))) {
      if (raw[0] !== "+") oldLines--;
      if (raw[0] !== "-") newLines--;
      lines.push(raw);
      continue;
    }
    if ((oldLines > 0 || newLines > 0) && raw.startsWith("\\")) { lines.push(null); continue; }
    oldLines = newLines = 0;
    const hunk = raw.match(/^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/);
    if (hunk) { oldLines = Number(hunk[1] ?? 1); newLines = Number(hunk[2] ?? 1); }
    lines.push(hunk || /^(?:@@|\+\+\+ |--- |diff )/.test(raw) ? null : raw);
  }
  return lines;
}

export function scanPatch(patch: string) {
  const flags = new Set<PatchFlag>();
  let blocked = false, guardIndent = -1;
  for (const raw of patchLines(patch)) {
    if (raw === null) { guardIndent = -1; continue; }
    if (raw.startsWith("-")) continue;
    const added = raw.startsWith("+"), line = raw.slice(1), indent = line.length - line.trimStart().length;
    if (guardIndent >= 0 && line.trim() && indent <= guardIndent) guardIndent = -1;
    if (/^\s*if\s+__name__\s*==\s*["']__main__["']/.test(line)) guardIndent = indent;
    if (!added) continue;
    if (RUNNER_INTERNALS.some((pattern) => pattern.test(line))) blocked = true;
    for (const [flag, pattern] of RISKY) if (pattern.test(line)) flags.add(flag);
    if (/\bsys\.exit\b/.test(line) && !(guardIndent >= 0 && indent > guardIndent)) flags.add("FORCED_EXIT");
  }
  return { blocked, flags: [...flags] };
}
