import type { CaseResult } from "../src/runner/sandbox";

export function benchmarkVariantPasses(variant: "base" | "obs" | "wrong" | "correct", ids: string[], run: { status: string; results: CaseResult[] }) {
  const remaining = new Set(ids);
  if (!ids.length || run.results.length !== ids.length) return false;
  let failures = 0;
  for (const result of run.results) {
    if (!remaining.delete(result.testCaseId)) return false;
    if (result.status === "passed") continue;
    if (result.status !== "failed" || result.assertion !== true) return false;
    failures++;
  }
  if (remaining.size || run.status !== (failures ? "failed" : "passed")) return false;
  if (variant === "base") return failures === ids.length;
  if (variant === "wrong") return failures > 0;
  return failures === 0;
}
