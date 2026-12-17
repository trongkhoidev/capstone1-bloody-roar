"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, Copy, Play } from "lucide-react";
import { graphqlRequest } from "@/lib/graphql-client";
import { PATCH_FLAG_LABELS } from "@bloody-roar/shared/patch-scan";
import { Button } from "@/components/ui/button";

type Run = { id: string; kind: string; status: string; phase?: string | null; results: string | null; flags: string[]; log: string | null; createdAt: string; startedAt?: string | null; finishedAt?: string | null };
type CaseResult = { testCaseId: string; status: string; message?: string };
type Case = { id: string; title: string; isApproved?: boolean; expectBaseFail?: boolean; testCode?: string | null };

const RUN_STATUS: Record<string, { label: string; badge: string }> = {
  QUEUED: { label: "Waiting to start", badge: "b-mut" },
  RUNNING: { label: "Running checks", badge: "b-prog" },
  PASSED: { label: "All checks passed", badge: "b-open" },
  FAILED: { label: "Some checks failed", badge: "b-bad" },
  ERROR: { label: "The checks could not run", badge: "b-bad" },
  TIMEOUT: { label: "The checks took too long", badge: "b-bad" },
};
const PHASES = [["QUEUED", "Queued"], ["PREPARING", "Preparing source"], ["INSTALLING", "Installing dependencies"], ["RUNNING", "Running tests"], ["GRADING", "Grading results"]] as const;
const ACTIVE = ["QUEUED", "RUNNING"];
const POLL_MS = 3000;
const SETUP_LINE = /^\s*(?:Collecting |Downloading |Using cached |Requirement already |Installing collected |Successfully installed |Building wheel|Created wheel|Stored in directory|Preparing metadata|Getting requirements|Installing build|━|\[notice\]|added \d+ packages?|npm (?:warn|notice)|up to date|audited |found \d+ vulnerabilit|run `npm fund`|\d+ packages? (?:are|is) looking for funding|.*(?:Deprecation|Pytest\w*)Warning|warnings\.warn\()/;
const ERROR_REASONS: Array<[RegExp, string]> = [
  [/Patch does not apply/, "Your patch does not apply to this bounty's source."],
  [/Dependency install failed/, "Installing the project's dependencies failed."],
  [/PATCH_TOUCHES_RUNNER/, "The patch changes test-runner files, which is not allowed."],
  [/PATCH_CONTAINS_SECRET/, "The patch adds what looks like a secret. Remove it and try again."],
  [/PATCH_CONTAINS_BINARY/, "The patch contains binary changes. Attach a text patch."],
  [/No test report|Multiple test reports/, "The test process stopped before it reported results."],
];

function formatDuration(ms: number) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function splitFailure(message: string) {
  const match = message.match(/expected (.+?) to (?:deeply equal|strictly equal|equal|be) (.+)$/m) ?? message.match(/^\s*(?:E\s+)?(?:AssertionError: )?assert (.+?) == (.+)$/m);
  return match ? { actual: match[1]!.trim(), expected: match[2]!.trim() } : null;
}

function missingPaths(log: string) {
  const section = log.split("Paths in the patch that are not in the source:\n")[1];
  return section ? section.split("\n").filter((line) => line.startsWith("- ")).map((line) => line.slice(2)) : [];
}

function ResultRow({ title, result }: { title: string; result: CaseResult | undefined }) {
  const failed = result && result.status !== "passed";
  const split = result?.message ? splitFailure(result.message) : null;
  return <li className="flex flex-col gap-1.5 rounded-md border border-[var(--line)] bg-[var(--surface)] px-3 py-2" data-status={result?.status ?? "pending"}>
    <span className="flex items-start gap-2">
      {!result ? <span className="badge b-mut shrink-0">Pending</span> : <span className={`badge shrink-0 ${failed ? "b-bad" : "b-open"}`}>{failed ? "Failed" : "Passed"}</span>}
      <span className="text-[13.5px] leading-5">{title}</span>
    </span>
    {failed && result.message && <div className="flex flex-col gap-1.5 pl-1 text-[13px]">
      {split && <dl className="grid grid-cols-[72px_minmax(0,1fr)] gap-x-3 gap-y-1">
        <dt className="text-[var(--ink-3)]">Expected</dt><dd className="mono break-all text-[var(--ok)]">{split.expected}</dd>
        <dt className="text-[var(--ink-3)]">Got</dt><dd className="mono break-all text-[var(--bad)]">{split.actual}</dd>
      </dl>}
      <details open={!split}>
        <summary className="cursor-pointer text-[12.5px] text-[var(--ink-2)]">{split ? "Full failure output" : "Failure output"}</summary>
        <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap rounded bg-[var(--sunk)] p-2 text-xs">{result.message}</pre>
      </details>
    </div>}
  </li>;
}

export function TestRunPanel({ issueId, submissionId, canRun = false, autoRun = false, onPassed }: { issueId: string; submissionId?: string; canRun?: boolean; autoRun?: boolean; onPassed?: (passed: boolean) => void }) {
  const [runs, setRuns] = useState<Run[]>([]), [cases, setCases] = useState<Case[]>([]);
  const [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false), [poll, setPoll] = useState(0);
  const [now, setNow] = useState(() => Date.now()), [fullLog, setFullLog] = useState(false), [copied, setCopied] = useState(false);
  const autoStarted = useRef(false);

  const load = useCallback(async () => {
    const data = await graphqlRequest<{ testRuns: Run[] }>(`query Runs($issue: ID!, $submission: ID) { testRuns(issueId: $issue, submissionId: $submission) { id kind status phase results flags log createdAt startedAt finishedAt } }`, { issue: issueId, submission: submissionId ?? null })
      .catch((e: unknown) => { setError(e instanceof Error ? e.message : "Could not load the checks."); return null; });
    if (!data) return undefined;
    setRuns(data.testRuns); onPassed?.(data.testRuns[0]?.status === "PASSED");
    return data.testRuns[0]?.status ?? null;
  }, [issueId, submissionId, onPassed]);

  const run = useCallback(async () => {
    setBusy(true); setError(null); onPassed?.(false);
    await graphqlRequest(`mutation RunTests($id: ID!) { runSubmissionTests(submissionId: $id) { id } }`, { id: submissionId })
      .then(() => setPoll((value) => value + 1))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Could not start the checks."));
    setBusy(false);
  }, [submissionId, onPassed]);

  useEffect(() => {
    let active = true, timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      const status = await load();
      if (active && status !== undefined && !(status && ACTIVE.includes(status)) && autoRun && canRun && submissionId && !autoStarted.current) { autoStarted.current = true; void run(); return; }
      if (active && status && ACTIVE.includes(status)) timer = setTimeout(() => void tick(), POLL_MS);
    };
    void tick();
    return () => { active = false; clearTimeout(timer); };
  }, [load, poll, run, autoRun, canRun, submissionId]);

  useEffect(() => {
    void graphqlRequest<{ testCases: Case[] }>(`query TestCaseTitles($issueId: String!) { testCases(issueId: $issueId) { id title isApproved expectBaseFail testCode } }`, { issueId })
      .then((data) => setCases(data.testCases.filter((item) => item.isApproved !== false && item.testCode !== null)))
      .catch(() => undefined);
  }, [issueId]);

  const latest = runs[0], running = ACTIVE.includes(latest?.status ?? "");
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running]);


  const status = latest ? RUN_STATUS[latest.status] ?? { label: latest.status.toLowerCase(), badge: "b-mut" } : null;
  const results: CaseResult[] = latest?.results ? JSON.parse(latest.results) : [];
  const byId = new Map(results.map((result) => [result.testCaseId, result]));
  const known = new Set(cases.map((item) => item.id));
  const rows = [
    ...cases.filter((item) => running || byId.has(item.id)).map((item) => ({ id: item.id, title: item.title, reproduces: item.expectBaseFail !== false, result: byId.get(item.id) })),
    ...results.filter((result) => !known.has(result.testCaseId)).map((result) => ({ id: result.testCaseId, title: "Unnamed check", reproduces: true, result })),
  ].sort((a, b) => Number(a.result?.status === "passed") - Number(b.result?.status === "passed") || a.title.localeCompare(b.title, undefined, { numeric: true }));
  const passed = results.filter((result) => result.status === "passed").length;
  const phaseIndex = latest?.status === "QUEUED" ? 0 : Math.max(1, PHASES.findIndex(([key]) => key === latest?.phase));
  const started = latest ? Date.parse(latest.startedAt ?? latest.createdAt) : now;
  const duration = latest?.finishedAt && latest.startedAt ? Date.parse(latest.finishedAt) - Date.parse(latest.startedAt) : null;
  const failedRun = latest && ["ERROR", "TIMEOUT"].includes(latest.status) ? latest : null;
  const reason = failedRun ? ERROR_REASONS.find(([pattern]) => pattern.test(failedRun.log ?? ""))?.[1] ?? (failedRun.status === "TIMEOUT" ? "The run hit the time limit." : "Something went wrong while running the checks. Try again.") : null;
  const missing = failedRun ? missingPaths(failedRun.log ?? "") : [];
  const logLines = (latest?.log ?? "").split("\n");
  const setupCount = logLines.filter((line) => SETUP_LINE.test(line)).length;
  const shownLog = fullLog ? latest?.log ?? "" : logLines.filter((line) => !SETUP_LINE.test(line)).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const grouped = rows.some((row) => !row.reproduces);
  const groups = grouped ? [[true, "Reproduces the bug"], [false, "Protects working code"]] as const : [[null, null]] as const;

  return <section className="flex flex-col gap-3 text-sm" aria-label="Automated checks">
    <div className="flex flex-wrap items-center gap-2">
      {status ? <span className={`badge ${status.badge}`}>{status.label}</span> : <span className="text-[var(--ink-3)]">No checks have run on this draft yet.</span>}
      {running && <span className="mono text-[13px] text-[var(--ink-2)]" aria-label="Elapsed time">{formatDuration(now - started)}</span>}
      {!running && duration !== null && <span className="mono text-[13px] text-[var(--ink-3)]">took {formatDuration(duration)}</span>}
      {canRun && submissionId && <Button type="button" variant="outline" size="sm" className="ml-auto" disabled={busy || running} onClick={() => void run()}>
        {busy ? <><span className="spin" aria-hidden="true" />Starting…</> : running ? <><span className="spin" aria-hidden="true" />Running…</> : <><Play />{latest ? "Run again" : "Run tests"}</>}
      </Button>}
    </div>
    {error && <p role="alert" className="text-[var(--bad)]">{error}</p>}

    {running && <ol className="stepper" aria-label="Test run progress">
      {PHASES.map(([key, label], index) => <li key={key} className={index < phaseIndex ? "done" : index === phaseIndex ? "on" : ""} aria-current={index === phaseIndex ? "step" : undefined}>
        <span className="n mono">{index < phaseIndex ? <Check size={12} aria-hidden="true" /> : index + 1}</span>{label}
      </li>)}
    </ol>}

    {!running && results.length > 0 && <div className="flex flex-col gap-1.5">
      <p className="flex items-baseline gap-2"><span className={`mono text-2xl font-semibold ${passed === results.length ? "text-[var(--ok)]" : "text-[var(--bad)]"}`}>{passed} / {results.length}</span><span className="text-[var(--ink-2)]">checks passed</span></p>
      <div className="h-1.5 overflow-hidden rounded-full bg-[var(--sunk)]" role="progressbar" aria-valuemin={0} aria-valuemax={results.length} aria-valuenow={passed} aria-label="Checks passed">
        <div className="h-full bg-[var(--ok)]" style={{ width: `${(passed / results.length) * 100}%` }} />
      </div>
    </div>}

    {failedRun && <div className="banner bn-bad" role="alert">
      <AlertTriangle size={16} aria-hidden="true" />
      <div className="flex flex-col gap-1.5">
        <b>{reason}</b>
        {missing.length > 0 && <>
          <span>These paths in your patch are not in the source. Make patch paths relative to the repository root, and check that the patch is for this bounty.</span>
          <ul className="flex flex-col gap-0.5" aria-label="Missing paths">{missing.map((line) => {
            const [file, hint] = line.split(" (did you mean ");
            return <li key={line}><span className="mono">{file}</span>{hint && <> · did you mean <span className="mono">{hint.replace(/\?\)$/, "")}</span>?</>}</li>;
          })}</ul>
        </>}
      </div>
    </div>}

    {rows.length > 0 && groups.map(([group, label]) => {
      const list = rows.filter((row) => group === null || row.reproduces === group);
      return list.length > 0 && <div key={String(group)} className="flex flex-col gap-1.5">
        {label && <h4 className="text-[12.5px] font-medium text-[var(--ink-3)]">{label} <span className="mono">({list.length})</span></h4>}
        <ul className="flex flex-col gap-1.5">{list.map((row) => <ResultRow key={row.id} title={row.title} result={row.result} />)}</ul>
      </div>;
    })}

    {latest && latest.flags.length > 0 && <div className="text-[13px] text-[var(--ink-2)]">
      <p>This work was flagged for risky code. The checks still ran.</p>
      <ul className="mt-1 list-disc pl-4">{latest.flags.map((flag) => <li key={flag}>{PATCH_FLAG_LABELS[flag as keyof typeof PATCH_FLAG_LABELS] ?? flag}</li>)}</ul>
    </div>}

    {latest && !running && <details className="rounded-md border border-[var(--line)]">
      <summary className="cursor-pointer px-3 py-2 text-[13px] text-[var(--ink-2)]">Test log</summary>
      <div className="flex flex-wrap items-center gap-2 border-t border-[var(--line)] px-3 py-1.5">
        {setupCount > 0 && <Button type="button" variant="ghost" size="sm" onClick={() => setFullLog((value) => !value)}>{fullLog ? "Hide setup output" : <span>Show setup output (<span className="mono">{setupCount}</span> lines)</span>}</Button>}
        {latest.log && <Button type="button" variant="ghost" size="sm" className="ml-auto" onClick={() => void navigator.clipboard?.writeText(latest.log ?? "").then(() => setCopied(true))}>{copied ? <Check /> : <Copy />}{copied ? "Copied" : "Copy log"}</Button>}
      </div>
      <pre className="max-h-72 overflow-auto whitespace-pre-wrap border-t border-[var(--line)] px-3 py-2 text-xs">{shownLog || "No log yet."}</pre>
    </details>}
  </section>;
}
