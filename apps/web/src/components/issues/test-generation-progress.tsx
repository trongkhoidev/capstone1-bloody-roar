"use client";

import { Check, Loader2, X, Pencil, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { BugBrief } from "@bloody-roar/shared/testgen";

export type TestGenRun = {
  id: string;
  status: "QUEUED" | "RUNNING" | "NEEDS_INFO" | "DONE" | "FAILED" | "CANCELLED";
  stage: string | null;
  repairAttempt: number | null;
  examples: string | null;
  needsInfo: string | null;
  error: string | null;
};

type ExampleProgress = { id: string; status: "checking" | "verified" | "needs_info" | "dropped"; reason?: string; detail?: string };
type NeedsInfo = { exampleId: string; received: string; clientActual: string };

const stageNames = ["GENERATING", "RUNNING_BASE", "REPAIRING", "RERUNNING"];
const statusText = { checking: "checking", verified: "verified", needs_info: "needs your input", dropped: "dropped" };
const errors: Record<string, string> = {
  BUDGET: "AI could not produce verified tests within the budget.",
  NO_VERIFIED_TESTS: "AI could not produce a verified test. Clarify an example or write the test by hand.",
  NO_SUPPORTED_EXAMPLES: "The examples could not be checked by comparing a returned value. Add a supported example or write the test by hand.",
  "worker lost": "Test generation was interrupted. You can retry.",
};

export function readGenerationJson<T>(value: string | null | undefined): T | null {
  try { return value ? JSON.parse(value) as T : null; } catch { return null; }
}

export function TestGenerationProgress({ run, brief, busy, canGenerate, onCancel, onRetry }: {
  run: TestGenRun;
  brief: BugBrief | null;
  busy: boolean;
  canGenerate: boolean;
  onCancel: () => void;
  onRetry: () => void;
}) {
  const active = run.status === "QUEUED" || run.status === "RUNNING";
  const stage = stageNames.findIndex((name) => name === run.stage);
  const stages = ["Generating", "Running on your current code", `Fixing tests${run.repairAttempt ? ` (${run.repairAttempt}/2)` : ""}`, "Re-running to drop flaky tests"];
  const examples = readGenerationJson<ExampleProgress[]>(run.examples) ?? [];
  const needsInfo = readGenerationJson<NeedsInfo[]>(run.needsInfo) ?? [];
  const dropped = examples.filter((example) => example.status === "dropped");
  const editBrief = () => {
    const form = document.getElementById("bug-brief");
    form?.focus();
    form?.scrollIntoView?.({ block: "start" });
  };

  if (run.status === "DONE" && !needsInfo.length && !dropped.length) return null;
  if (run.status === "CANCELLED") return <p role="status" className="mt-3 text-sm text-[var(--ink-3)]">Test generation cancelled.</p>;

  return <section aria-label="AI test generation progress" aria-live="polite" className="mt-4 space-y-3 rounded-lg border border-[var(--line)] bg-[var(--surface-2)] p-4 text-sm text-[var(--ink-2)]">
    {active && <>
      {run.status === "QUEUED" && <p>Waiting for a test runner…</p>}
      <ol className="space-y-2">{stages.map((name, index) => <li key={stageNames[index]} aria-current={index === stage ? "step" : undefined} className={`flex items-center gap-2 ${index > stage ? "text-[var(--ink-3)]" : "text-[var(--ink)]"}`}>
        {index < stage && <Check aria-label="Complete" className="h-4 w-4 text-[var(--ok)]" />}
        {index === stage && <Loader2 aria-label="Running" className="h-4 w-4 motion-safe:animate-spin text-[var(--link)]" />}
        {name}
      </li>)}</ol>
      {examples.length > 0 && <ul className="space-y-1 rounded-md border border-[var(--line)] bg-[var(--surface)] p-3">
        {examples.map(({ id, status, reason }) => {
          const input = brief?.examples.find((example) => example.id === id)?.input;
          return <li key={id} className="break-words">
            <span className="mono">{id}{input && ` · ${input}`}</span>
            <span> · {statusText[status]}{reason ? `: ${reason}` : ""}</span>
          </li>;
        })}
      </ul>}
      <p>You can close this page. We will notify you when the tests are ready.</p>
      <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onCancel}><X />Cancel generation</Button>
    </>}
    {(run.status === "NEEDS_INFO" || run.status === "DONE") && needsInfo.length > 0 && <>
      <ul className="space-y-1 rounded-md bg-[var(--warn-bg)] p-3 text-[var(--warn)]">
        {needsInfo.map(({ exampleId, received, clientActual }) => <li key={exampleId} className="break-words">
          On your current code, {exampleId} returns {received}, but your brief says {clientActual}. Update the example or the code you attached.
        </li>)}
      </ul>
      <Button type="button" variant="outline" size="sm" onClick={editBrief}><Pencil />Edit brief</Button>
    </>}
    {run.status === "DONE" && dropped.length > 0 && <ul className="space-y-1">
      {dropped.map(({ id, reason, detail }) => <li key={id} className="break-words">No verified test for {id}: {reason}. Add a clearer example or write the test by hand.{detail && <span className="block text-xs text-[var(--ink-3)]">{detail}</span>}</li>)}
    </ul>}
    {run.status === "FAILED" && <>
      <p role="alert" className="text-[var(--bad)]">{run.error === "NO_VERIFIED_TESTS" && dropped.some(({ reason }) => reason === "STATIC_LITERAL")
        ? "AI could not produce a verified test. The expected value must be one concrete value: a number, a quoted string, true, false or null, or JSON for Vitest."
        : errors[run.error ?? ""] ?? "AI test generation failed. Try again or write the test by hand."}</p>
      <Button type="button" variant="outline" size="sm" disabled={busy || !canGenerate} onClick={onRetry}><RotateCw />Retry</Button>
    </>}
  </section>;
}
