"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, Copy, Play } from "lucide-react";
import { graphqlRequest } from "@/lib/graphql-client";
import { PATCH_FLAG_LABELS } from "@bloody-roar/shared/patch-scan";
import { passedEnough } from "@bloody-roar/shared/test-verdict";
import { Button } from "@/components/ui/button";

type Run = { id: string; kind: string; status: string; results: string | null; flags: string[]; log: string | null; createdAt: string; finishedAt?: string | null; progress?: string | null };
type CaseResult = { testCaseId: string; status: string; message?: string; durationMs?: number };
type Case = { id: string; title: string; isApproved?: boolean; expectBaseFail?: boolean; testCode?: string | null };

const RUN_STATUS: Record<string, { label: string; badge: string }> = {
  QUEUED: { label: "Waiting to start", badge: "b-mut" },
  RUNNING: { label: "Running checks", badge: "b-prog" },
  PASSED: { label: "All checks passed", badge: "b-open" },
  FAILED: { label: "Some checks failed", badge: "b-bad" },
  ERROR: { label: "The checks could not run", badge: "b-bad" },
  TIMEOUT: { label: "The checks took too long", badge: "b-bad" },
};
const ACTIVE = ["QUEUED", "RUNNING"];
const POLL_MS = 5000;
const SETUP_LINE = /^\s*(?:Collecting |Downloading |Using cached |Requirement already |Installing collected |Successfully installed |Building wheel|Created wheel|Stored in directory|Preparing metadata|Getting requirements|Installing build|━|\[notice\]|added \d+ packages?|npm (?:warn|notice)|up to date|audited |found \d+ vulnerabilit|run `npm fund`|\d+ packages? (?:are|is) looking for funding|.*(?:Deprecation|Pytest\w*)Warning|warnings\.warn\()/;
const ERROR_REASONS: Array<[RegExp, string]> = [
  [/Patch does not apply/, "Your patch does not apply to this bounty's source."],
  [/Dependency install failed/, "Installing the project's dependencies failed."],
  [/PATCH_TOUCHES_RUNNER/, "The patch changes test-runner files, which is not allowed."],
  [/PATCH_CONTAINS_SECRET/, "The patch adds what looks like a secret. Remove it and try again."],
  [/PATCH_CONTAINS_BINARY/, "The patch contains binary changes. Attach a text patch."],
  [/No test report|Multiple test reports/, "The test process stopped before it reported results."],
];
const CASE_BADGES: Record<string, [string, string]> = { passed: ["Passed", "b-open"], failed: ["Failed", "b-bad"], running: ["Running", "b-prog"], pending: ["Pending", "b-mut"], skipped: ["Skipped", "b-mut"] };
const parse = (run: Run | undefined): CaseResult[] => run?.results ? JSON.parse(run.results) : [];
const submittable = (run: Run | undefined) => run?.status === "PASSED" || (run?.status === "FAILED" && passedEnough(parse(run).map((r) => r.testCaseId), parse(run)));
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function Elapsed({ run }: { run: Run }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!ACTIVE.includes(run.status)) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [run.status]);
  if (!run.finishedAt && !ACTIVE.includes(run.status)) return null;
  const seconds = Math.max(0, Math.floor(((run.finishedAt ? Date.parse(run.finishedAt) : now) - Date.parse(run.createdAt)) / 1000));
  return <span className="mono text-[13px] text-[var(--ink-2)]" aria-label="Elapsed time">{run.finishedAt ? "took " : ""}{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</span>;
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
  const status = result?.status ?? "pending", failed = status === "failed";
  const [label, badge] = CASE_BADGES[status] ?? [status, "b-mut"];
  const split = failed && result?.message ? splitFailure(result.message) : null;
  return <li className="flex flex-col gap-1.5 rounded-md border border-[var(--line)] bg-[var(--surface)] px-3 py-2" data-status={status}>
    <span className="flex items-start gap-2">
      <span className={`badge shrink-0 ${badge}`}>{label}</span>
      <span className="min-w-0 break-words text-[13.5px] leading-5">{title}</span>
      {result?.durationMs != null && <span className="mono ml-auto whitespace-nowrap text-xs text-[var(--ink-3)]">{result.durationMs} ms</span>}
    </span>
    {failed && result?.message && <div className="flex flex-col gap-1.5 pl-1 text-[13px]">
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

export function TestRunPanel({ issueId, submissionId, canRun = false, autoRun = false, onPassed, onStatus }: { issueId: string; submissionId?: string; canRun?: boolean; autoRun?: boolean; onPassed?: (passed: boolean) => void; onStatus?: (status: string | null) => void }) {
  const [runs, setRuns] = useState<Run[]>([]), [cases, setCases] = useState<Case[]>([]);
  const [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false), [poll, setPoll] = useState(0);
  const [filter, setFilter] = useState("all"), [fullLog, setFullLog] = useState(false), [copied, setCopied] = useState(false);
  const autoStarted = useRef(false);

  const run = useCallback(async () => {
    setBusy(true); setError(null); onPassed?.(false);
    await graphqlRequest<{ runSubmissionTests: Run }>(`mutation RunTests($id: ID!) {
      runSubmissionTests(submissionId: $id) { id kind status progress results flags log createdAt finishedAt }
    }`, { id: submissionId })
      .then((data) => { setRuns([data.runSubmissionTests]); setFilter("all"); setPoll((value) => value + 1); })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Could not start the checks."));
    setBusy(false);
  }, [submissionId, onPassed]);

  useEffect(() => {
    let active = true, loading = false, refresh = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let current: Run | undefined;
    const tick = async () => {
      clearTimeout(timer);
      if (loading) { refresh = true; return; }
      loading = true;
      const data = await graphqlRequest<{ testRuns: Run[] }>(`query Runs($issue: ID!, $submission: ID) {
        testRuns(issueId: $issue, submissionId: $submission, latestOnly: true) {
          id kind status progress results flags log createdAt finishedAt
        }
      }`, { issue: issueId, submission: submissionId ?? null })
        .catch((e: unknown) => { if (active) setError(e instanceof Error ? e.message : "Could not load the checks."); });
      if (!active) return;
      loading = false;
      if (data) {
        current = data.testRuns[0];
        setError(null);
        setRuns(data.testRuns);
        onPassed?.(submittable(current));
        onStatus?.(current?.status ?? null);
        if (!(current && ACTIVE.includes(current.status)) && autoRun && canRun && submissionId && !autoStarted.current) {
          autoStarted.current = true;
          void run();
          return;
        }
      }
      if (!data || (current && ACTIVE.includes(current.status))) {
        timer = setTimeout(tick, refresh ? 0 : data && current?.progress ? 1000 : POLL_MS);
      }
      refresh = false;
    };
    const update = (event: Event) => {
      if (current && current.id === (event as CustomEvent<string>).detail && ACTIVE.includes(current.status)) void tick();
    };
    window.addEventListener("test-run:progress", update);
    void tick();
    return () => { active = false; clearTimeout(timer); window.removeEventListener("test-run:progress", update); };
  }, [issueId, submissionId, onPassed, onStatus, poll, run, autoRun, canRun]);

  useEffect(() => {
    void graphqlRequest<{ testCases: Case[] }>(`query TestCaseTitles($issueId: String!) { testCases(issueId: $issueId) { id title isApproved expectBaseFail testCode } }`, { issueId })
      .then((data) => setCases(data.testCases.filter((item) => item.isApproved !== false && item.testCode !== null)))
      .catch(() => undefined);
  }, [issueId]);

  const latest = runs[0], status = latest ? RUN_STATUS[latest.status] ?? { label: latest.status.toLowerCase(), badge: "b-mut" } : null;
  const active = ACTIVE.includes(latest?.status ?? "");
  const snapshot: { phase: string; cases: CaseResult[] } | null = latest?.progress ? JSON.parse(latest.progress) : null;
  const progress = active ? snapshot : null;
  const results = snapshot?.cases.filter((item) => active || !["running", "pending"].includes(item.status)) ?? parse(latest);
  const completed = results.filter((item) => ["passed", "failed", "skipped"].includes(item.status)).length;
  const failed = results.filter((item) => item.status === "failed").length;
  const passed = results.filter((result) => result.status === "passed").length, failing = results.length - passed;
  const partial = latest?.status === "FAILED" && submittable(latest);
  const byId = new Map(results.map((result) => [result.testCaseId, result]));
  const known = new Set(cases.map((item) => item.id));
  const rows = [
    ...cases.filter((item) => active || byId.has(item.id)).map((item) => ({ id: item.id, title: item.title, reproduces: item.expectBaseFail !== false, result: byId.get(item.id) })),
    ...results.filter((result) => !known.has(result.testCaseId)).map((result) => ({ id: result.testCaseId, title: "Unnamed check", reproduces: true, result })),
  ].filter((row) => active || filter === "all" || row.result?.status === filter)
    .sort((a, b) => (active ? 0 : Number(a.result?.status === "passed") - Number(b.result?.status === "passed")) || a.title.localeCompare(b.title, undefined, { numeric: true }));
  const failedRun = latest && ["ERROR", "TIMEOUT"].includes(latest.status) ? latest : null;
  const reason = failedRun ? ERROR_REASONS.find(([pattern]) => pattern.test(failedRun.log ?? ""))?.[1] ?? (failedRun.status === "TIMEOUT" ? "The run hit the time limit." : "Something went wrong while running the checks. Try again.") : null;
  const missing = failedRun ? missingPaths(failedRun.log ?? "") : [];
  const logLines = (latest?.log ?? "").split("\n");
  const setupCount = logLines.filter((line) => SETUP_LINE.test(line)).length;
  const shownLog = fullLog ? latest?.log ?? "" : logLines.filter((line) => !SETUP_LINE.test(line)).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const groups = rows.some((row) => !row.reproduces) ? [[true, "Reproduces the bug"], [false, "Protects working code"]] as const : [[null, null]] as const;

  return <section className="flex flex-col gap-3 text-sm" aria-label="Automated checks">
    <div className="flex flex-wrap items-center gap-2">
      {status ? <span className={`badge ${status.badge}`}>{!canRun && partial ? `Submitted with ${plural(failing, "failing check")}` : status.label}</span> : <span className="text-[var(--ink-3)]">No checks have run on this draft yet.</span>}
      {latest && <Elapsed key={latest.id} run={latest} />}
      {canRun && submissionId && <Button type="button" variant="outline" size="sm" className="ml-auto" disabled={busy || active} onClick={() => void run()}>
        {busy ? <><span className="spin" aria-hidden="true" />Starting…</> : active ? <><span className="spin" aria-hidden="true" />Running…</> : <><Play />{latest ? "Run again" : "Run tests"}</>}
      </Button>}
    </div>
    {error && <p role="alert" className="text-[var(--bad)]">{error}</p>}

    {progress && <div>
      <div className="flex flex-wrap justify-between gap-2" role="status">
        <span>{progress.phase === status?.label ? "Waiting for a runner" : progress.phase}</span>
        <span className="mono text-xs">{completed} of {results.length} completed · {passed} passed · {failed} failed</span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[var(--sunk)]" role="progressbar" aria-label="Checks completed" aria-valuemin={0} aria-valuemax={results.length} aria-valuenow={completed}>
        <div className="h-full bg-[var(--link)] transition-[width]" style={{ width: `${results.length ? (completed / results.length) * 100 : 0}%` }} />
      </div>
    </div>}
    {!active && snapshot && results.length > 0 && <p className="text-[var(--ink-2)]">Stopped during {snapshot.phase.toLowerCase()}. Results below are provisional.</p>}

    {!active && results.length > 0 && <div className="flex flex-col gap-1.5">
      <p className="flex items-baseline gap-2"><span className={`mono text-2xl font-semibold ${passed === results.length ? "text-[var(--ok)]" : "text-[var(--bad)]"}`}>{passed} / {results.length}</span><span className="text-[var(--ink-2)]">checks passed</span></p>
      <div className="h-1.5 overflow-hidden rounded-full bg-[var(--sunk)]" role="progressbar" aria-valuemin={0} aria-valuemax={results.length} aria-valuenow={passed} aria-label="Checks passed">
        <div className="h-full bg-[var(--ok)]" style={{ width: `${(passed / results.length) * 100}%` }} />
      </div>
    </div>}
    {canRun && partial && <p>{failing === 1 ? "1 check still fails. You can submit; the client will see which one." : `${failing} checks still fail. You can submit; the client will see which ones.`}</p>}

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

    {!active && failed > 0 && passed > 0 && <div className="flex flex-wrap gap-2" role="group" aria-label="Filter checks">
      {["all", "failed", "passed"].map((key) => <button type="button" key={key} aria-pressed={filter === key}
        className="rounded-md border border-[var(--line)] px-2.5 py-1 text-[13px] aria-pressed:border-[var(--ink-2)] aria-pressed:bg-[var(--sunk)] aria-pressed:font-semibold"
        onClick={() => setFilter(key)}>{key[0]!.toUpperCase() + key.slice(1)} <span className="mono">{key === "all" ? results.length : key === "failed" ? failed : passed}</span></button>)}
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

    {latest && !active && <details className="rounded-md border border-[var(--line)]">
      <summary className="cursor-pointer px-3 py-2 text-[13px] text-[var(--ink-2)]">Test log</summary>
      <div className="flex flex-wrap items-center gap-2 border-t border-[var(--line)] px-3 py-1.5">
        {setupCount > 0 && <Button type="button" variant="ghost" size="sm" onClick={() => setFullLog((value) => !value)}>{fullLog ? "Hide setup output" : <span>Show setup output (<span className="mono">{setupCount}</span> lines)</span>}</Button>}
        {latest.log && <Button type="button" variant="ghost" size="sm" className="ml-auto" onClick={() => void navigator.clipboard?.writeText(latest.log ?? "").then(() => setCopied(true))}>{copied ? <Check /> : <Copy />}{copied ? "Copied" : "Copy log"}</Button>}
      </div>
      <pre className="max-h-72 overflow-auto whitespace-pre-wrap border-t border-[var(--line)] px-3 py-2 text-xs">{shownLog || "No log yet."}</pre>
    </details>}
  </section>;
}
