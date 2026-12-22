import type { BugBrief } from "./brief";

export function isPlanDiagnostic(text: string) {
  return /^(?:SC-\d+: |Unidentified candidate: )?(?:candidates\.|OUTPUT_|Repair[: ]|REPAIR_|INVALID_JSON:|(?:questions|cases|gaps|obligations|faults|impact|behavior|clientSummary|notRead)(?:\.[\w]+)*:)/.test(text.trim());
}

export function briefGaps(draft: BugBrief, filePaths: string[]): string[] {
  const gaps: string[] = [];
  if (draft.actual.trim().length < 20) gaps.push("Describe the current behavior in at least 20 characters.");
  if (draft.expected.trim().length < 20) gaps.push("Describe the expected behavior in at least 20 characters.");
  const steps = draft.steps.map((step) => step.trim());
  if (!steps.length || steps.some((step) => step.length < 3)) gaps.push("Fill in every step to reproduce, or remove the empty ones.");
  else if (new Set(steps).size < steps.length) gaps.push("Some steps are repeated. Each step should add something new.");
  if (!draft.examples.length) gaps.push("Add one example: the call or action, the result you get now and the result you expect.");
  for (const { id, input, expected, actual } of draft.examples) {
    if (!input.trim() || !expected.trim() || !actual.trim()) gaps.push(`${id} needs an input, an expected result and an actual result.`);
    else if (expected.trim() === actual.trim()) gaps.push(`${id} has the same expected and actual result, so it does not show the bug.`);
  }
  if (!draft.focusFiles.length) gaps.push("Pick 1 to 3 source files where the bug lives.");
  else if (draft.focusFiles.some((file) => !filePaths.includes(file))) gaps.push("A focus file is not in the source snapshot.");
  return gaps;
}
