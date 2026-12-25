"use client";
import { useEffect, useState } from "react";
import { LoaderCircle, Play } from "lucide-react";
import { graphqlRequest } from "@/lib/graphql-client";
import { PATCH_FLAG_LABELS } from "@bloody-roar/shared/patch-scan";
import { passedEnough } from "@bloody-roar/shared/test-verdict";
import { Button } from "@/components/ui/button";
import { useUiPreferences } from "@/lib/ui-preferences";

type Run = { id: string; kind: string; status: string; results: string | null; flags: string[]; log: string | null; createdAt: string; finishedAt?: string; progress?: string };
type CaseResult = { testCaseId: string; status: string; message?: string; durationMs?: number };

const RUN_STATUS: Record<string, { label: string; badge: string }> = {
  QUEUED: { label: "Waiting to start", badge: "b-mut" },
  RUNNING: { label: "Running checks", badge: "b-prog" },
  PASSED: { label: "All checks passed", badge: "b-open" },
  FAILED: { label: "Some checks failed", badge: "b-bad" },
  TIMEOUT: { label: "Checks timed out", badge: "b-bad" },
  ERROR: { label: "The checks could not run", badge: "b-bad" },
};
const ACTIVE = ["QUEUED", "RUNNING"];
const POLL_MS = 5000;
const parse = (run: Run | undefined): CaseResult[] => run?.results ? JSON.parse(run.results) : [];
const submittable = (run: Run | undefined) => run?.status === "PASSED" || (run?.status === "FAILED" && passedEnough(parse(run).map((r) => r.testCaseId), parse(run)));

function Elapsed({ run }: { run: Run }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!ACTIVE.includes(run.status)) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [run.status]);
  if (!run.finishedAt && !ACTIVE.includes(run.status)) return null;
  const seconds = Math.max(0, Math.floor(((run.finishedAt ? Date.parse(run.finishedAt) : now) - Date.parse(run.createdAt)) / 1000));
  return <span className="mono text-xs text-[var(--ink-3)]">{Math.floor(seconds / 60)}m {seconds % 60}s</span>;
}

const caseLabels: Record<string, string> = { passed: "Passed", failed: "Failed", running: "Running", pending: "Pending", skipped: "Skipped" };

export function TestRunPanel({ issueId, submissionId, canRun = false, onPassed }: { issueId: string; submissionId?: string; canRun?: boolean; onPassed?: (passed: boolean) => void }) {
  const { t } = useUiPreferences();
  const [runs, setRuns] = useState<Run[]>([]), [titles, setTitles] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false), [poll, setPoll] = useState(0);

  const [filter, setFilter] = useState("all");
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
  }, [issueId, submissionId, onPassed, poll]);

  useEffect(() => {
    void graphqlRequest<{ testCases: Array<{ id: string; title: string }> }>(`query TestCaseTitles($issueId: String!) { testCases(issueId: $issueId) { id title } }`, { issueId })
      .then((data) => setTitles(Object.fromEntries(data.testCases.map((item) => [item.id, item.title]))))
      .catch(() => undefined);
  }, [issueId]);

  const run = async () => {
    setBusy(true); setError(null); onPassed?.(false);
    await graphqlRequest<{ runSubmissionTests: Run }>(`mutation RunTests($id: ID!) {
      runSubmissionTests(submissionId: $id) { id kind status progress results flags log createdAt finishedAt }
    }`, { id: submissionId })
      .then(data => { setRuns([data.runSubmissionTests]); setFilter("all"); setPoll(value => value + 1); })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Could not start the checks."));
    setBusy(false);
  };

  const latest = runs[0], status = latest ? RUN_STATUS[latest.status] ?? { label: latest.status.toLowerCase(), badge: "b-mut" } : null;
  const active = ACTIVE.includes(latest?.status ?? "");
  const snapshot: { phase: string; cases: CaseResult[] } | null = latest?.progress ? JSON.parse(latest.progress) : null;
  const progress = active ? snapshot : null;
  const results = snapshot?.cases.filter(item => active || !["running", "pending"].includes(item.status)) ?? parse(latest);
  const completed = results.filter(item => ["passed", "failed", "skipped"].includes(item.status)).length;
  const failed = results.filter(item => item.status === "failed").length;
  const passed = results.filter((result) => result.status === "passed").length, failing = results.length - passed;
  const partial = latest?.status === "FAILED" && submittable(latest);

  return <section className="my-3 rounded-lg border border-[var(--line)] p-3 text-sm" aria-label={t("Automated checks")}>
    <div className="flex flex-wrap items-center gap-2">
      {status ? <span className={`badge ${status.badge}`}>{!canRun && partial ? t(failing === 1 ? "Submitted with 1 failing check" : "Submitted with {count} failing checks", { count: failing }) : t(status.label)}</span> : <span className="text-[var(--ink-3)]">{t("No checks have run on this draft yet.")}</span>}
      {latest && <Elapsed key={latest.id} run={latest} />}
      {!active && results.length > 0 && <span className="mono text-xs text-[var(--ink-2)]">{t("{count} of {total} checks passed", { count: passed, total: results.length })}</span>}
      {canRun && submissionId && <Button type="button" variant="outline" size="sm" className="ml-auto" disabled={busy || active} onClick={() => void run()}>{busy || active ? <LoaderCircle className="animate-spin" /> : <Play />}{t("Run tests")}</Button>}
    </div>
    {!active && snapshot && <p className="mt-2 text-[var(--ink-2)]">{t("Stopped at: {phase}. Results below are provisional.", { phase: t(snapshot.phase) })}</p>}
    {progress && <div className="mt-3">
      <div className="flex flex-wrap justify-between gap-2" role="status">
        <span>{t(progress.phase === status?.label ? "Waiting for a runner" : progress.phase)}</span>
        <span className="mono text-xs">{t("{completed} of {total} completed · {passed} passed · {failed} failed", { completed, total: results.length, passed, failed })}</span>
      </div>
      <progress aria-label={t("Checks completed")} className="mt-1 h-2 w-full accent-[var(--link)]" value={completed} max={results.length || 1} />
    </div>}
    {!active && failed > 0 && passed > 0 && <div className="mt-3 flex gap-2">
      {([["all", "All"], ["failed", "Failed"], ["passed", "Passed"]] as const).map(([key, label]) => <button type="button" key={key} aria-pressed={filter === key}
        className="rounded px-2 py-1 text-xs aria-pressed:bg-[var(--sunk)] aria-pressed:font-semibold"
        onClick={() => setFilter(key)}>{t(label)} <span className="mono">{key === "all" ? results.length : key === "failed" ? failed : passed}</span></button>)}
    </div>}
    {canRun && partial && <p className="mt-2">{t(failing === 1 ? "1 check still fails. You can submit; the client will see which one." : "{count} checks still fail. You can submit; the client will see which ones.", { count: failing })}</p>}
    {error && <p role="alert" className="mt-2 text-[var(--bad)]">{t(error)}</p>}
    {results.length > 0 && <ul className="mt-2 flex flex-col gap-1.5">
      {results.filter(item => active || filter === "all" || item.status === filter).map((result) => <li key={result.testCaseId} className="flex flex-col gap-1">
        <span className="flex items-center gap-2">
          <span className={`badge ${result.status === "passed" ? "b-open" : result.status === "failed" ? "b-bad" : result.status === "running" ? "b-prog" : "b-mut"}`}>{t(caseLabels[result.status] ?? result.status)}</span>
          <span className="min-w-0 break-words">{titles[result.testCaseId] ?? t("Unnamed check")}</span>
          {result.durationMs != null && <span className="mono ml-auto whitespace-nowrap text-xs text-[var(--ink-3)]">{result.durationMs} ms</span>}
        </span>
        {result.message && <details><summary className="cursor-pointer text-xs text-[var(--ink-2)]">{t("View failure details")}</summary>
          <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded bg-[var(--surface-2)] p-2 text-xs">{result.message}</pre>
        </details>}
      </li>)}
    </ul>}
    {latest && latest.flags.length > 0 && <div className="mt-2 text-xs text-[var(--ink-2)]">
      <p>{t("This work was flagged for risky code. The checks still ran.")}</p>
      <ul className="mt-1 list-disc pl-4">{latest.flags.map((flag) => <li key={flag}>{t(PATCH_FLAG_LABELS[flag as keyof typeof PATCH_FLAG_LABELS] ?? flag)}</li>)}</ul>
    </div>}
    {latest?.log && <details open={latest.status === "ERROR" || latest.status === "TIMEOUT"} className="mt-2"><summary className="cursor-pointer text-xs text-[var(--ink-2)]">{t("View test log")}</summary><pre className="max-h-60 overflow-auto whitespace-pre-wrap text-xs">{latest.log}</pre></details>}
  </section>;
}
