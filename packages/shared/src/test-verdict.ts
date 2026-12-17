export type BaseFailureKind = "ASSERTION" | "MISSING_API" | "IMPORT_ERROR" | "SYNTAX_ERROR" | "RUNTIME_ERROR" | "TIMEOUT" | "NO_RESULT";

export function classifyFailure(message: string | undefined): BaseFailureKind {
  if (!message?.trim() || /^No result$/i.test(message.trim())) return "NO_RESULT";
  if (/SyntaxError|IndentationError|Transform failed|Error: Parse failure/i.test(message)) return "SYNTAX_ERROR";
  if (/Cannot find module|Failed to load url|ModuleNotFoundError|ImportError: No module named/i.test(message)) return "IMPORT_ERROR";
  if (/is not a function|does not provide an export named|cannot import name|has no attribute/i.test(message)) return "MISSING_API";
  if (message.startsWith("Collection failure: ")) return "RUNTIME_ERROR";
  if (/AssertionError|expected .+ to\b|^\s*(?:E\s+)?assert\s/m.test(message)) return "ASSERTION";
  return "RUNTIME_ERROR";
}

export function baseVerified(c: { expectBaseFail: boolean; baseStatus: string | null; baseFailureKind: string | null }): boolean {
  return c.expectBaseFail ? c.baseStatus === "failed" && c.baseFailureKind === "ASSERTION" : c.baseStatus === "passed";
}

export const MIN_PASSED_SHARE = 0.5;
export function passedEnough(caseIds: string[], results: unknown): boolean {
  const passed = new Set((Array.isArray(results) ? results : [])
    .filter((r): r is { testCaseId: string } => r?.status === "passed" && typeof r.testCaseId === "string")
    .map((r) => r.testCaseId));
  return caseIds.length > 0 && caseIds.filter((id) => passed.has(id)).length >= caseIds.length * MIN_PASSED_SHARE;
}
