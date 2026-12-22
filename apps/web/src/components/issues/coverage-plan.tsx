"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { CoveragePlan, PlanReview } from "@bloody-roar/shared/testgen";
import { isPlanDiagnostic } from "@bloody-roar/shared/testgen/gaps";
import { targetLabel } from "@bloody-roar/shared/testgen/target";
import { useUiPreferences } from "@/lib/ui-preferences";

export type PlanReport = {
  severity: string; range: [number, number]; planned: number; verified: number; unconfirmed: number; dropped: number; notRun: number; needsInfo: number;
  measuredBlockers?: string[]; diagnostics?: string[];
  criteria?: { index: number; text: string; cases: string[]; status: string }[];
  uncovered: { id: string; text: string; priority: string }[]; gaps: { kind: string; text: string }[];
  shortfall: { min: number; found: number; reasons?: string[] } | null; notRead: string[];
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
  BOUNDARY_SOURCE_UNVERIFIED: "The boundary rule is not quoted word for word from your brief. Add the exact sentence to the brief, then generate again.",
  BOUNDARY_UNITS_UNBOUND: "The quoted rule does not state the threshold and its unit. Spell both out in the brief, then generate again.",
  BOUNDARY_CLOCK_REQUIRED: "This boundary depends on time, and the clock it uses is not set.",
  BOUNDARY_CONTRADICTION: "The boundary says inclusive in one place and exclusive in another. Make the brief consistent, then generate again.",
};

function questionGroups({ plan, review }: PlanView) {
  const pending = review.decisions.filter(item => item.status === "needs_confirmation" || item.status === "needs_info").slice(0, 5);
  const remaining = pending.flatMap(decision => {
    if (decision.reason?.startsWith("BOUNDARY_")) return [];
    const candidate = plan.candidates.find(item => item.id === decision.id);
    return candidate ? [{ decision, call: targetLabel(candidate.target), criterion: candidate.criterion, proposed: decision.proposed ?? "" }] : [];
  });
  const groups = (plan.questions ?? []).flatMap(question => {
    const rows = question.rows.flatMap(row => {
      const index = remaining.findIndex(item => item.call === row.call &&
        (item.proposed === row.proposed || item.decision.readings?.some(reading => reading.expected === row.proposed)));
      if (index < 0) return [];
      const [item] = remaining.splice(index, 1);
      return [{ ...item!, proposed: row.proposed }];
    });
    return rows.length ? [{ id: question.id, text: question.text, rows }] : [];
  });
  const fallback = "Are these expected results correct?";
  if (remaining.length && groups.length === 3) remaining.unshift(...groups.pop()!.rows);
  if (remaining.length) {
    const separate = !plan.questions && groups.length + remaining.length <= 3;
    if (separate) {
      for (const row of remaining) {
        groups.push({ id: row.decision.id, text: row.decision.question ?? fallback, rows: [row] });
      }
    } else {
      const id = ["Q-1", "Q-2", "Q-3"].find(id => !groups.some(group => group.id === id))!;
      groups.push({ id, text: fallback, rows: remaining });
    }
  }
  return groups;
}

type Criterion = NonNullable<PlanReport["criteria"]>[number];

export function CoveragePlanCard({ view, busy, onConfirm, onGenerate, onAdd }: {
  view: PlanView; busy: boolean; onConfirm: (candidateId: string, expected: string) => Promise<void | boolean>;
  onGenerate?: (() => void) | undefined; onAdd?: (criterion: Criterion) => void;
}) {
  const { t, rich, detailedChecks } = useUiPreferences();
  const { report, plan, review } = view;
  const [values, setValues] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const summary = plan.clientSummary?.split(/(?<=[.!?])\s+/).filter(sentence => {
    const count = sentence.match(/(\d+)\s+(?:tests?\b|kiểm thử|ca kiểm thử)/i);
    return !count || Number(count[1]) === report.verified;
  }).join(" ");
  const total = `${report.verified} verified tests.`;
  const questions = questionGroups(view);
  const boundaries = review.decisions.filter(item => item.status === "needs_info" && item.reason?.startsWith("BOUNDARY_"));
  const conflicts = review.decisions.filter(item => item.status === "conflict");
  const unused = review.decisions.filter(item => ["rejected", "duplicate", "deferred", "unsupported"].includes(item.status));
  const diagnostics = new Set(report.diagnostics);
  const gaps = report.gaps.filter(gap => {
    if (!isPlanDiagnostic(gap.text)) return true;
    diagnostics.add(gap.text);
    return false;
  });
  const notices = new Set(Array.from(diagnostics, message => message.startsWith("OUTPUT_TRUNCATED")
    ? "The AI response was incomplete."
    : "Some AI suggestions could not be validated. Review the coverage above."));
  const clientGaps = plan.clientSummary ? gaps.filter(gap => gap.kind === "PLANNER").slice(0, 3) : [];
  const otherGaps = gaps.filter(gap => gap.kind !== "UNCOVERED_OBLIGATION" && !clientGaps.includes(gap));
  const disabled = busy || submitting;

  return <section aria-label={t("Coverage plan")} className="mt-4 space-y-3 rounded-lg border border-[var(--line)] bg-[var(--surface-2)] p-4 text-sm text-[var(--ink-2)]">
    <h3 className="text-[15px] font-semibold text-[var(--ink)]">{t("Coverage plan")}</h3>
    <p>{summary && <span>{summary} </span>}{(!summary || summary !== plan.clientSummary) && <span>{t(total)}</span>}</p>
    {!!report.criteria?.length && <table className="w-full text-left">
      <thead className="text-[var(--ink)]"><tr><th scope="col">{t("Acceptance criteria")}</th><th scope="col">{t("Tests")}</th></tr></thead>
      <tbody>{report.criteria.map(item => {
        const count = questions.filter(group => group.rows.some(row => row.criterion === item.index)).length;
        return <tr key={item.index} className="border-t border-[var(--line)] align-top">
          <td className="break-words py-2 pr-3"><span className="mono">{item.index}.</span> {item.text}</td>
          <td className="py-2">
            {item.cases.length ? <><span className="text-[var(--ok)]">✓</span> <span className="mono">{item.cases.length}</span>{" "}{t(item.cases.length > 1 ? "tests" : "test")}{detailedChecks && <span className="mono text-xs"> ({item.cases.join(", ")})</span>}</>
              : onAdd ? <button type="button" className="text-[var(--link)]" onClick={() => onAdd(item)}>{t("Add tests")}</button>
              : t("No verified tests")}
            {count > 0 && <> · <span className="mono">{count}</span> {count === 1 ? t("question") : t("questions")}</>}
          </td>
        </tr>;
      })}</tbody>
    </table>}
    {questions.length > 0 && <div className="space-y-2">
      <h4 className="font-medium text-[var(--ink)]">{t("Waiting for your answer")}{" "}<span className="mono">({questions.length})</span></h4>
      {questions.map(group => {
        const rows = group.rows.map(row => ({ ...row, value: values[row.decision.id] ?? view.confirmations[row.decision.id] ?? row.proposed }));
        const submit = async () => {
          if (disabled) return;
          setSubmitting(true);
          try {
            for (const row of rows) {
              if (await onConfirm(row.decision.id, row.value) === false) break;
            }
          } finally { setSubmitting(false); }
        };
        return <form key={group.id} className="space-y-2 rounded-md border border-[var(--line)] bg-[var(--surface)] p-3" onSubmit={event => { event.preventDefault(); void submit(); }}>
          <p>{detailedChecks && <span className="mono mr-2 text-[var(--ink-3)]">{group.id}</span>}<span>{t(group.text)}</span></p>
          {rows.map(({ decision, call, value }) => <div key={decision.id} className="flex flex-wrap items-center gap-2">
            <label className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
              <span className="mono min-w-0 flex-1 break-words text-xs">{call}</span> →
              <input aria-label={t("Expected result for {id}", { id: decision.id })} className="mono w-28 rounded-md border border-[var(--line)] bg-[var(--surface)] px-2 py-1 text-xs" value={value} disabled={disabled} onChange={event => setValues({ ...values, [decision.id]: event.target.value })} />
            </label>
            {decision.readings?.map(reading => <button key={reading.expected} type="button" disabled={disabled} className="rounded border border-[var(--line)] px-2 py-1 text-xs" onClick={() => setValues({ ...values, [decision.id]: reading.expected })} title={reading.because}>{reading.expected}{!plan.questions && `: ${reading.because}`}</button>)}
          </div>)}
          <Button type="submit" size="sm" variant="outline" disabled={disabled || rows.some(row => !row.value.trim())}>
            {rows.length === 1 ? t("Confirm value") : t("Confirm {count} values", { count: rows.length })}
          </Button>
        </form>;
      })}
    </div>}
    {[...new Set(boundaries.map(item => item.reason!))].map(reason => <p key={reason}>{t(whyWaiting[reason] ?? "")}</p>)}
    {clientGaps.map((gap, i) => <p key={i}>{gap.text}</p>)}
    {!!report.measuredBlockers?.length && <p role="status">{t("Measurement needs your answer for {measuredBlockers}. Confirm changed types in the bug brief.", { measuredBlockers: report.measuredBlockers.join(", ") })}</p>}
    {conflicts.length > 0 && <p role="status" className="text-[var(--warn)]">{detailedChecks ? <>{conflicts.map(item => item.id).join(", ")}{" "}{t("disagree with another result. Fix the brief, then generate again.")}</> : t("Some expected results contradict each other. Fix the brief, then generate again.")}</p>}
    {report.notRun > 0 && onGenerate && <Button type="button" size="sm" disabled={disabled} onClick={onGenerate}>
      {t(report.notRun === 1 ? "Generate the {count} case still waiting" : "Generate the {count} cases still waiting", { count: report.notRun })}
    </Button>}
    {detailedChecks && <details className="space-y-2 text-xs text-[var(--ink-3)]">
      <summary className="cursor-pointer">{t("Technical details")}</summary>
      <p>{rich("Severity {severity}: we aim for {range} tests.", { severity: <strong>{t(report.severity)}</strong>, range: <span className="mono">{report.range[0]}–{report.range[1]}</span> })}</p>
      <p>{t("{reasons} Confidence in this analysis: {confidence}.", { reasons: plan.impact.reasons.join(" "), confidence: t(plan.impact.confidence) })}</p>
      <p className="mono">{t("{verified} verified · {needsInfo} need your answer · {unconfirmed} ran once · {notRun} not run yet · {dropped} left out", { verified: report.verified, needsInfo: report.needsInfo, unconfirmed: report.unconfirmed, notRun: report.notRun, dropped: report.dropped })}</p>
      <p>{t("Verified tests ran twice on your code with the same result. They check behaviour, not line coverage.")}</p>
      {report.shortfall && <p>{t("Only {found} cases could be grounded in your brief, below the target of {min}.", { found: report.shortfall.found, min: report.shortfall.min })}</p>}
      {report.uncovered.length > 0 && <div><h4>{t("Requirements with no test yet")}</h4>
        <ul className="list-disc pl-5">{report.uncovered.map(item => <li key={item.id}>{item.text} <span>{t("({priority} priority)", { priority: t(item.priority) })}</span></li>)}</ul></div>}
      {questions.flatMap(group => group.rows).map(({ decision }) => decision.reason && whyWaiting[decision.reason] && <p key={decision.id}>{decision.id} · {t(whyWaiting[decision.reason]!)}</p>)}
      {otherGaps.map((gap, i) => <p key={i}>{gap.text}</p>)}
      {Array.from(notices, message => <p key={message}>{t(message)}</p>)}
      {report.notRead.length > 0 && <p className="break-words">{t("Files not read: {notRead}", { notRead: report.notRead.join(", ") })}</p>}
      {unused.length > 0 && <div><p>{t(unused.length === 1 ? "{count} proposal not used (these are not tests)" : "{count} proposals not used (these are not tests)", { count: unused.length })}</p>
        <ul>{unused.map(item => <li key={item.id}>{item.id}: {t(reasons[item.reason ?? ""] ?? item.reason ?? "")}{item.duplicateOf ? ` (${item.duplicateOf})` : ""}</li>)}</ul></div>}
    </details>}
  </section>;
}


type CaseValidation = {
  plan?: { obligation: string; partition?: string; hypothesis?: string; reason: string; provenance?: string; basis?: string; derivation?: string; quote?: string; where?: string; seed?: string };
  example?: { call: Parameters<typeof targetLabel>[0]; expected: string; actual: string }; observed?: string; evidence?: string; rerun?: string;
};

export function PlanDetails({ validation, expectBaseFail }: { validation: string | null | undefined; expectBaseFail: boolean }) {
  const { t } = useUiPreferences();
  let parsed: CaseValidation | null = null;
  try { parsed = validation ? JSON.parse(validation) : null; } catch { return null; }
  if (!parsed?.plan || !parsed.example) return null;
  const { plan, example } = parsed;
  const basis = plan.provenance === "client_criteria" ? `From your acceptance criterion “${plan.quote}”.` : plan.provenance === "reviewed_rule" ? `Computed from the executable rule you specified for this target: ${plan.derivation}.` : plan.basis === "derived" ? `AI-inferred calculation ${plan.derivation}, proposed from “${plan.quote}”.`
    : plan.basis === "client" ? "You confirmed this value." : "Taken from your confirmed example.";
  return <dl className="mt-2 grid gap-1 text-xs sm:grid-cols-2">
    <div><dt className="inline font-medium">{t("Input:")}{" "}</dt><dd className="mono inline break-words">{targetLabel(example.call)}</dd></div>
    <div><dt className="inline font-medium">{t("Expected:")}{" "}</dt><dd className="mono inline break-words">{example.expected}</dd></div>
    <div className="sm:col-span-2"><dt className="inline font-medium">{t("Why this test:")}{" "}</dt><dd className="inline break-words">{plan.reason}</dd><details><summary className="cursor-pointer">{t("Technical details")}</summary><p>{t("Expected value basis: {basis}", { basis: t(basis) })}</p>{plan.hypothesis && <p>{t("AI fault hypothesis: {hypothesis}.", { hypothesis: plan.hypothesis })}</p>}</details></div>
    <div className="sm:col-span-2"><dt className="inline font-medium">{t("Run evidence:")}{" "}</dt><dd className="inline break-words">{t(expectBaseFail ? "The current code returned {observed}. The expected value fails on it" : "The current code returned {observed}. The expected value passes on it", { observed: parsed.observed ?? example.actual })}{parsed.rerun === "stable" ? t(", confirmed in a second independent run.") : t(", not yet confirmed in a second run.")}</dd></div>
  </dl>;
}

export function obligationOf(validation: string | null | undefined) {
  try { return (JSON.parse(validation ?? "null") as CaseValidation | null)?.plan?.obligation ?? null; } catch { return null; }
}
