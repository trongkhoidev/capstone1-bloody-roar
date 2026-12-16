"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { CoveragePlan, PlanReview } from "@bloody-roar/shared/testgen";
import { targetLabel } from "@bloody-roar/shared/testgen/target";

export type PlanReport = {
  severity: string; range: [number, number]; planned: number; verified: number; unconfirmed: number; dropped: number; notRun: number; needsInfo: number;
  measuredBlockers?: string[];
  criteria?: { index: number; text: string; cases: string[]; status: string }[];
  uncovered: { id: string; text: string; priority: string }[]; gaps: { kind: string; text: string }[];
  shortfall: { min: number; found: number; reasons: string[] } | null; notRead: string[];
};
export type PlanView = { id: string; plan: CoveragePlan; review: PlanReview; report: PlanReport; confirmations: Record<string, string> };
export type PlanPayload = { id: string; plan: string; review: string; report: string; confirmations: string };

export function readPlan(payload: PlanPayload | null): PlanView | null {
  try {
    return payload ? { id: payload.id, plan: JSON.parse(payload.plan), review: JSON.parse(payload.review), report: JSON.parse(payload.report), confirmations: JSON.parse(payload.confirmations) } : null;
  } catch { return null; }
}

const reasons: Record<string, string> = {
  SAME_PARTITION: "Checks the same behaviour as another test", SAME_INPUT: "Same input and expected value as another test", OVER_TARGET: "Left out to keep the number of tests manageable",
  UNSUPPORTED_TECHNIQUE: "The runner cannot run this kind of check", QUOTE_NOT_FOUND: "Its rule is not quoted from your brief", DERIVATION_MISMATCH: "The expected value did not match the system's own calculation",
  ORACLE_TYPE_CONFIRMATION: "Confirm the exact result and its type in your bug brief, then generate again",
  ORACLE_MISAPPLIED: "An example cannot be applied to a different input", NO_BASIS: "No basis for the expected value", NO_EXPECTED: "No expected value", EXPECTED_INVALID: "The expected value is not a single value",
  CONFLICTING_EXPECTED: "Two sources disagree about the expected value", CONTRADICTS_SEED: "Contradicts one of your confirmed examples", IMPORT_PATH: "The file or export is not in the source",
};
const whyWaiting: Record<string, string> = {
  DERIVATION_REQUIRES_REVIEW: "The calculation matches your examples, but you still need to confirm this input and result.",
  NO_DERIVATION: "The rule applies, but we cannot calculate the result yet.", DERIVATION_UNBOUND: "The calculation uses a number your brief does not state.", DERIVATION_UNCHECKED: "The calculation could not be checked.",
  BOUNDARY_SOURCE_UNVERIFIED: "The boundary rule is not quoted from your brief.", BOUNDARY_UNITS_UNBOUND: "Your brief does not tie the boundary value to its units.",
  BOUNDARY_CLOCK_REQUIRED: "This boundary depends on time, and the test cannot control the clock.", BOUNDARY_CONTRADICTION: "The boundary says inclusive and exclusive at once.",
};

export function CoveragePlanCard({ view, busy, onConfirm, onGenerate }: { view: PlanView; busy: boolean; onConfirm: (candidateId: string, expected: string) => Promise<void>; onGenerate?: (() => void) | undefined }) {
  const { report, plan, review } = view;
  const [values, setValues] = useState<Record<string, string>>({});
  const candidate = (id: string) => plan.candidates.find((item) => item.id === id);
  const waiting = review.decisions.filter((item) => item.status === "needs_confirmation" || item.status === "needs_info");
  const conflicts = review.decisions.filter((item) => item.status === "conflict");
  const unused = review.decisions.filter((item) => ["rejected", "duplicate", "deferred", "unsupported"].includes(item.status));
  const otherGaps = report.gaps.filter((gap) => gap.kind !== "UNCOVERED_OBLIGATION");

  return <section aria-label="Coverage plan" className="mt-4 space-y-3 rounded-lg border border-[var(--line)] bg-[var(--surface-2)] p-4 text-sm text-[var(--ink-2)]">
    <div>
      <h3 className="text-[15px] font-semibold text-[var(--ink)]">Coverage plan</h3>
      <p>Severity <strong>{report.severity}</strong>: we aim for <span className="mono">{report.range[0]}–{report.range[1]}</span> tests.</p>
      <details><summary className="cursor-pointer">Technical details</summary><p>{plan.impact.reasons.join(" ")} Confidence in this analysis: {plan.impact.confidence}. Severity only sets the number of tests. It never approves a test.</p></details>
    </div>
    <p className="text-[13px]"><span className="mono">{report.verified}</span> verified · <span className="mono">{report.needsInfo}</span> need your answer · <span className="mono">{report.unconfirmed}</span> ran once · <span className="mono">{report.notRun}</span> not run yet · <span className="mono">{report.dropped}</span> left out</p>
    <p className="text-xs text-[var(--ink-3)]">Verified tests ran twice on your code with the same result. They check behaviour, not line coverage.</p>
    {!!report.measuredBlockers?.length && <p role="status" className="rounded-md bg-[var(--warn-bg)] p-3 text-[var(--warn)]">Measurement needs your answer for {report.measuredBlockers.join(", ")}. Review the measured and proposed values below. A changed return type must be confirmed as an exact bug brief example before replanning.</p>}
    {!!report.criteria?.length && <div><h4 className="font-medium text-[var(--ink)]">Original acceptance criteria</h4><ul className="list-disc pl-5">{report.criteria.map((item) => <li key={item.index}>{item.index}. {item.text} — {item.cases.length ? `Behavior review pending (${item.cases.join(", ")})` : "Uncovered: no verified observation"}</li>)}</ul></div>}
    {report.shortfall && <p role="status" className="rounded-md bg-[var(--warn-bg)] p-3 text-[var(--warn)]">Only {report.shortfall.found} case{report.shortfall.found === 1 ? "" : "s"} could be grounded in your brief, below the target of {report.shortfall.min}. {report.shortfall.reasons.join(" ")}</p>}
    {report.uncovered.length > 0 && <div><h4 className="font-medium text-[var(--ink)]">Requirements with no test yet</h4>
      <ul className="list-disc pl-5">{report.uncovered.map((item) => <li key={item.id} className="break-words">{item.text} <span className="text-xs text-[var(--ink-3)]">({item.priority} priority)</span></li>)}</ul></div>}
    {otherGaps.length > 0 && <ul className="list-disc pl-5">{otherGaps.map((gap, index) => <li key={index} className="break-words">{gap.text}</li>)}</ul>}
    {report.notRead.length > 0 && <p className="text-xs text-[var(--ink-3)]">Files not read: {report.notRead.join(", ")}</p>}
    {report.notRun > 0 && onGenerate && <div className="flex flex-wrap items-center gap-3"><Button type="button" size="sm" disabled={busy} onClick={onGenerate}>Generate the {report.notRun} case{report.notRun === 1 ? "" : "s"} still waiting</Button><span className="text-xs text-[var(--ink-3)]">Answer any questions below first. Cases already verified stay as they are.</span></div>}
    {waiting.length > 0 && <div className="space-y-3"><h4 className="font-medium text-[var(--ink)]">Waiting for your answer</h4>
      {waiting.map((decision) => {
        const item = candidate(decision.id)!;
        const value = values[decision.id] ?? view.confirmations[decision.id] ?? decision.proposed ?? "";
        return <form key={decision.id} className="space-y-2 rounded-md border border-[var(--line)] bg-[var(--surface)] p-3" onSubmit={(event) => { event.preventDefault(); void onConfirm(decision.id, value); }}>
          <p className="break-words"><span className="mono">{decision.id} · {targetLabel(item.target)}</span></p>
          <p>{decision.question ?? `${decision.proposed === undefined ? "What is the expected result?" : `Is the expected result ${decision.proposed}?`} ${whyWaiting[decision.reason ?? ""] ?? ""}`}</p>
          {decision.readings?.map((reading) => <button key={reading.expected} type="button" className="mr-2 rounded border border-[var(--line)] px-2 py-1 text-xs" onClick={() => setValues({ ...values, [decision.id]: reading.expected })}>{reading.expected}: {reading.because}</button>)}
          <div className="flex items-center gap-2"><input aria-label={`Expected result for ${decision.id}`} className="mono w-48 rounded-md border border-[var(--line)] bg-[var(--surface)] px-2 py-1 text-xs" value={value} onChange={(event) => setValues({ ...values, [decision.id]: event.target.value })} />
            <Button type="submit" size="sm" variant="outline" disabled={busy || !value.trim()}>Confirm value</Button></div>
        </form>;
      })}
      <p className="text-xs text-[var(--ink-3)]">After you answer, use the button above to add these cases.</p></div>}
    {conflicts.length > 0 && <ul className="space-y-1 rounded-md bg-[var(--warn-bg)] p-3 text-[var(--warn)]">{conflicts.map((decision) => <li key={decision.id} className="break-words">{decision.id} disagrees with {decision.duplicateOf} about the same input. Fix the brief, then generate again.</li>)}</ul>}
    {unused.length > 0 && <details><summary className="cursor-pointer">{unused.length} proposal{unused.length === 1 ? "" : "s"} not used (these are not tests)</summary>
      <ul className="mt-2 space-y-1">{unused.map((decision) => <li key={decision.id} className="break-words"><span className="mono">{decision.id}</span>: {reasons[decision.reason ?? ""] ?? decision.reason}{decision.duplicateOf ? ` (${decision.duplicateOf})` : ""}</li>)}</ul></details>}
  </section>;
}

type CaseValidation = {
  plan?: { obligation: string; partition: string; hypothesis: string; reason: string; provenance?: string; basis?: string; derivation?: string; quote?: string; where?: string; seed?: string };
  example?: { call: Parameters<typeof targetLabel>[0]; expected: string; actual: string }; observed?: string; evidence?: string; rerun?: string;
};

export function PlanDetails({ validation, expectBaseFail }: { validation: string | null | undefined; expectBaseFail: boolean }) {
  let parsed: CaseValidation | null = null;
  try { parsed = validation ? JSON.parse(validation) : null; } catch { return null; }
  if (!parsed?.plan || !parsed.example) return null;
  const { plan, example } = parsed;
  const basis = plan.provenance === "reviewed_rule" ? `Computed from the executable rule you specified for this target: ${plan.derivation}.` : plan.basis === "derived" ? `AI-inferred calculation ${plan.derivation}, proposed from “${plan.quote}”.`
    : plan.basis === "client" ? "You confirmed this value." : "Taken from your confirmed example.";
  return <dl className="mt-2 grid gap-1 text-xs sm:grid-cols-2">
    <div><dt className="inline font-medium">Input: </dt><dd className="mono inline break-words">{targetLabel(example.call)}</dd></div>
    <div><dt className="inline font-medium">Expected: </dt><dd className="mono inline break-words">{example.expected}</dd></div>
    <div className="sm:col-span-2"><dt className="inline font-medium">Why this test: </dt><dd className="inline break-words">{plan.reason}</dd><details><summary className="cursor-pointer">Technical details</summary><p>Expected value basis: {basis}</p><p>AI fault hypothesis: {plan.hypothesis}.</p></details></div>
    <div className="sm:col-span-2"><dt className="inline font-medium">Run evidence: </dt><dd className="inline break-words">The current code returned {parsed.observed ?? example.actual}. The expected value {expectBaseFail ? "fails" : "passes"} on it{parsed.rerun === "stable" ? ", confirmed in a second independent run" : ", not yet confirmed in a second run"}.</dd></div>
  </dl>;
}

export function obligationOf(validation: string | null | undefined) {
  try { return (JSON.parse(validation ?? "null") as CaseValidation | null)?.plan?.obligation ?? null; } catch { return null; }
}
