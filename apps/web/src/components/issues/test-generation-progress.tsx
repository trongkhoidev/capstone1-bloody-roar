"use client";

import { X, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { StoredBugBrief } from "@bloody-roar/shared/testgen";
import { targetLabel } from "@bloody-roar/shared/testgen/target";
import { useUiPreferences } from "@/lib/ui-preferences";

export type TestGenRun = {
  id: string;
  reverifyCaseId?: string | null;
  status: "QUEUED" | "RUNNING" | "NEEDS_INFO" | "DONE" | "FAILED" | "CANCELLED";
  stage: string | null;
  repairAttempt: number | null;
  examples: string | null;
  needsInfo: string | null;
  error: string | null;
};

type ExampleProgress = { id: string; status: "checking" | "verified" | "needs_info" | "dropped" | "unconfirmed" | "not_run"; reason?: string; detail?: string };
type NeedsInfo = { exampleId: string; received: string; clientActual: string };

const stageNames = ["GENERATING", "RUNNING_BASE", "REPAIRING", "RERUNNING"];
const statusText = { checking: "checking", verified: "verified", needs_info: "needs your input", dropped: "dropped", unconfirmed: "ran once, not confirmed", not_run: "not run yet" };
const errors: Record<string, string> = {
  BUDGET: "AI could not produce verified tests within the budget.",
  NO_VERIFIED_TESTS: "AI could not produce a verified test. Clarify an example or write the test by hand.",
  NO_SUPPORTED_EXAMPLES: "The examples could not be checked by comparing a returned value. Add a supported example or write the test by hand.",
  "worker lost": "Test generation was interrupted. You can retry.",
  PLAN_FAILED: "The coverage plan could not be created. Only your confirmed examples were checked.",
  REVERIFY_FAILED: "The saved test did not pass the stability check again. It stays a draft. Generate tests again or write the test by hand.",
};

export function readGenerationJson<T>(value: string | null | undefined): T | null {
  try { return value ? JSON.parse(value) as T : null; } catch { return null; }
}

export function TestGenerationProgress({ run, brief, busy, canRetry, onCancel, onRetry, onManual }: {
  run: TestGenRun;
  brief: StoredBugBrief | null;
  busy: boolean;
  canRetry: boolean;
  onCancel: () => void;
  onRetry: () => void;
  onManual?: (exampleId: string) => void;
}) {
  const { t } = useUiPreferences();
  const active = run.status === "QUEUED" || run.status === "RUNNING";
  const stage = stageNames.findIndex((name) => name === run.stage);
  const stages = [run.reverifyCaseId ? "Loading the saved test" : "Generating", "Running on your current code", run.repairAttempt ? `Fixing tests (${run.repairAttempt}/2)` : "Fixing tests", "Re-running to drop flaky tests"];
  const examples = readGenerationJson<ExampleProgress[]>(run.examples) ?? [];
  const needsInfo = readGenerationJson<NeedsInfo[]>(run.needsInfo) ?? [];
  const dropped = examples.filter((example) => example.status === "dropped" && example.id !== "PLAN");
  const planFailed = examples.some((example) => example.id === "PLAN");
  const pending = examples.filter((example) => example.status === "unconfirmed" || example.status === "not_run");

  if (run.status === "DONE" && !needsInfo.length && !dropped.length && !pending.length && !planFailed) return null;
  if (run.status === "CANCELLED") return <p role="status" className="mt-3 text-sm text-[var(--ink-3)]">{t("Test generation cancelled.")}</p>;

  return <section aria-label={t("AI test generation progress")} aria-live="polite" className="mt-4 space-y-3 rounded-lg border border-[var(--line)] bg-[var(--surface-2)] p-4 text-sm text-[var(--ink-2)]">
    {active && <>
      <div><h3 className="text-[15px] font-semibold text-[var(--ink)]">{run.reverifyCaseId ? t("Checking the saved test again") : t("Writing tests and checking them on your code")}</h3><p>{t("Bug tests must fail on your current code. Other tests must pass. Each test runs twice so flaky ones are dropped.")}</p></div>
      <div role="progressbar" aria-label={t("Test generation progress")} aria-valuemin={0} aria-valuemax={stages.length} aria-valuenow={Math.max(stage, 0)} className="h-2 overflow-hidden rounded-full bg-[var(--sunk)]"><div className="h-full bg-[var(--link)]" style={{ width: `${Math.round(((Math.max(stage, 0) + 0.5) / stages.length) * 100)}%` }} /></div>
      <p className="mono text-[13px]">{run.status === "QUEUED" ? t("Waiting for a test runner…") : t("{count} tests written · {verified} verified · {stages}", { count: examples.length, verified: examples.filter((e) => e.status === "verified").length, stages: t(stages[Math.max(stage, 0)]!) })}</p>
      {examples.length > 0 && <ul className="space-y-1 rounded-md border border-[var(--line)] bg-[var(--surface)] p-3">
        {examples.map(({ id, status, reason }) => {
          const example = brief?.examples.find((item) => item.id === id);
          const input = example && ("input" in example ? example.input : targetLabel(example.call));
          return <li key={id} className="break-words">
            <span className="mono">{id}{input && ` · ${input}`}</span>
            <span> · {t(statusText[status])}{reason ? `: ${reason}` : ""}</span>
          </li>;
        })}
      </ul>}
      <p>{t("You can close this page.")} {run.reverifyCaseId ? t("Return here to see the verification result.") : t("We will notify you when the tests are ready.")}</p>
      <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onCancel}><X />{run.reverifyCaseId ? t("Cancel verification") : t("Cancel generation")}</Button>
    </>}
    {(run.status === "NEEDS_INFO" || run.status === "DONE") && needsInfo.length > 0 && <>
      <ul className="space-y-1 rounded-md bg-[var(--warn-bg)] p-3 text-[var(--warn)]">
        {needsInfo.map(({ exampleId, received, clientActual }) => {
          const example = examples.find((item) => item.id === exampleId);
          return <li key={exampleId} className="break-words">{example?.reason === "ORACLE_TYPE_CONFIRMATION" ? <>{t("Your code returns {received}, and you expect {clientActual}, which is a different type. Confirm the exact result in your bug brief, then generate again. Or add this test by hand.", { received, clientActual })}</> : <>{t("On your current code, {exampleId} returns {received}, but your brief says {clientActual}.", { exampleId, received, clientActual })}</>}{exampleId.startsWith("SC-") && onManual && <Button type="button" variant="outline" size="sm" className="ml-2" onClick={() => onManual(exampleId)}>{t("Add {exampleId} manually", { exampleId })}</Button>}</li>;
        })}
      </ul>
    </>}
    {run.status === "DONE" && planFailed && <p role="status" className="rounded-md bg-[var(--warn-bg)] p-3 text-[var(--warn)]">{t(errors.PLAN_FAILED!)} {t("You can generate again to retry the plan.")}</p>}
    {(run.status === "DONE" || run.status === "FAILED") && pending.length > 0 && <p role="status" className="rounded-md bg-[var(--warn-bg)] p-3 text-[var(--warn)]">
      {t("{count} planned cases did not run and {once} ran only once because the time or sandbox budget ran out. Generate again to continue. Finished cases are kept.", { count: pending.filter((example) => example.status === "not_run").length, once: pending.filter((example) => example.status === "unconfirmed").length })}</p>}
    {run.status === "DONE" && dropped.length > 0 && <ul className="space-y-1">
      {dropped.map(({ id, reason, detail }) => <li key={id} className="break-words">{t("No verified test for {id}: {reason}. Add a clearer example or write the test by hand.", { id, reason })}{detail && <span className="block text-xs text-[var(--ink-3)]">{detail}</span>}</li>)}
    </ul>}
    {run.status === "FAILED" && <>
      <p role="alert" className="text-[var(--bad)]">{run.error === "NO_VERIFIED_TESTS" && dropped.some(({ reason }) => reason === "STATIC_LITERAL")
        ? t("AI could not produce a verified test. The expected value must be one concrete value: a number, a BigInt such as 1000001n, a quoted string, true, false or null, or JSON for Vitest.")
        : t(errors[run.error ?? ""] ?? "") || t("AI test generation failed. Try again or write the test by hand.")}</p>
      <Button type="button" variant="outline" size="sm" disabled={busy || !canRetry} onClick={onRetry}><RotateCw />{t("Retry")}</Button>
    </>}
  </section>;
}
