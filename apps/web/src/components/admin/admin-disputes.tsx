"use client";

import { DisputeReport } from "./dispute-report";
import type { runDisputeAnalysis } from "@bloody-roar/shared/dispute/analyze";
import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, Copy, Download, ExternalLink, FileText, Gavel, Sparkles } from "lucide-react";
import { graphqlRequest } from "@/lib/graphql-client";
import { useToastState } from "@/lib/toast";
import { walletSigner } from "@/lib/web3/send-prepared";
import { useUiPreferences } from "@/lib/ui-preferences";

export type AdminDispute = {
  id: string; issueId: string; status: string; reason: string; createdAt?: string;
  escrowPhase?: string | null; evidenceResponseDeadline?: string | null; arbiterTimeoutAt?: string | null; challengeDeadline?: string | null;
  rulingOpensAt?: string | null; rulingClosesAt?: string | null; arbiter?: string | null; adminIsParty?: boolean; pullRequestUrl?: string | null;
  latestDraft?: { kind: string; clientBps: number; decisionHash: string } | null; latestRuling?: { kind: string; clientBps: number; decisionHash: string } | null;
  aiReport?: string | null; aiConfidenceScore?: number | null; aiStatus?: string | null; suggestedClientBps?: number | null;
  proposedClientBps?: number | null; finalClientBps?: number | null;
};
type Report = Awaited<ReturnType<typeof runDisputeAnalysis>>;
type EvidenceView = { id: string; side: string; manifestHash: string; files: Array<{ name: string; downloadUrl: string; sha256: string; size: number }> };
type RulingDraft = { decisionHash: string; safeTransactionJson: string; to: string; data: string };

const EVIDENCE_QUERY = `query AdminEvidence($issueId: ID!) { evidenceFiles(issueId: $issueId) { id side manifestHash files { name downloadUrl sha256 size } } }`;
const DRAFT_RULING = `mutation DraftRuling($issue: ID!, $kind: RulingDraftKind!, $bps: Int!, $rationale: String!) { draftRuling(issueId: $issue, kind: $kind, clientBps: $bps, rationale: $rationale) { decisionHash safeTransactionJson to data } }`;
const ANALYZE_DISPUTE = `mutation AnalyzeDispute($issueId: String!) { analyzeDispute(issueId: $issueId) { id aiStatus } }`;
const SOON_MS = 3 * 86_400_000;

export const pendingAnalysis = (dispute: AdminDispute) => dispute.aiStatus === "QUEUED" || dispute.aiStatus === "ANALYZING";
export const rulingKind = (phase: AdminDispute["escrowPhase"]) => phase === "DISPUTED" ? "INITIAL" : phase === "CHALLENGED" ? "FINAL" : null;
export const formatDate = (value: string | Date, locale?: string) => new Date(value).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
const percent = (bps: number) => `${(bps / 100).toFixed(2)}%`;

export function relative(at: Date) {
  const ms = at.getTime() - Date.now();
  if (ms <= 0) return "passed";
  const hours = Math.round(ms / 3_600_000);
  return hours < 48 ? `in ${hours} h` : `in ${Math.round(hours / 24)} d`;
}

export function milestones(dispute: AdminDispute) {
  return ([
    ["Evidence deadline", dispute.evidenceResponseDeadline], ["Ruling window opens", dispute.rulingOpensAt], ["Ruling window closes", dispute.rulingClosesAt],
    ["Challenge deadline", dispute.challengeDeadline], ["Auto 50/50 split", dispute.arbiterTimeoutAt],
  ] as const).flatMap(([label, value]) => value ? [{ label, at: new Date(value) }] : []);
}

export function nextDeadline(dispute: AdminDispute) {
  if (dispute.status === "RESOLVED") return null;
  return milestones(dispute).filter(({ at }) => at.getTime() > Date.now()).sort((a, b) => a.at.getTime() - b.at.getTime())[0] ?? null;
}

export const byDeadline = (a: AdminDispute, b: AdminDispute) => (nextDeadline(a)?.at.getTime() ?? Infinity) - (nextDeadline(b)?.at.getTime() ?? Infinity);

export function phaseBadge(dispute: AdminDispute) {
  if (dispute.status === "RESOLVED" || dispute.escrowPhase === "RESOLVED") return { label: "Resolved", cls: "b-open" };
  if (dispute.escrowPhase === "DISPUTED") {
    const evidenceOpen = dispute.evidenceResponseDeadline && new Date(dispute.evidenceResponseDeadline).getTime() > Date.now();
    return evidenceOpen ? { label: "Evidence window", cls: "b-attn" } : { label: "Awaiting ruling", cls: "b-prog" };
  }
  if (dispute.escrowPhase === "INITIAL_RULING") return { label: "Initial ruling", cls: "b-attn" };
  if (dispute.escrowPhase === "CHALLENGED") return { label: "Challenged", cls: "b-bad" };
  if (dispute.escrowPhase === "FINAL_RULING") return { label: "Final ruling", cls: "b-attn" };
  return { label: dispute.status.replaceAll("_", " ").toLowerCase(), cls: "b-mut" };
}

function aiBadge(dispute: AdminDispute) {
  if (pendingAnalysis(dispute)) return { label: "AI running", cls: "b-prog" };
  if (dispute.aiStatus === "UNAVAILABLE") return { label: "AI off", cls: "b-mut" };
  if (dispute.aiStatus === "FAILED") return { label: "AI failed", cls: "b-bad" };
  if (dispute.suggestedClientBps != null) return { label: `AI ${percent(dispute.suggestedClientBps)} client`, cls: "b-info" };
  return { label: "No report", cls: "b-mut" };
}

export function rulingState(dispute: AdminDispute, kind: string | null) {
  const draft = dispute.latestDraft && (!kind || dispute.latestDraft.kind === kind) ? dispute.latestDraft : null;
  if (!draft) return "No draft";
  return dispute.latestRuling?.decisionHash.toLowerCase() === draft.decisionHash.toLowerCase() ? "Posted on-chain (hash matches)" : "Drafted, not on-chain";
}

export function DeadlineCell({ dispute }: { dispute: AdminDispute }) {
  const { t, locale } = useUiPreferences();
  const next = nextDeadline(dispute);
  if (!next) return <span className="hint">—</span>;
  const soon = next.at.getTime() - Date.now() < SOON_MS;
  return <div>
    <div className={`mono ${soon ? "dl hot" : ""}`}>{t(relative(next.at))}</div>
    <div className="hint">{t(next.label)} · {formatDate(next.at, locale)}</div>
    {soon && <span className="badge b-bad mt-1">{t("Due within 3 days")}</span>}
  </div>;
}

const FILTERS = [["active", "Active"], ["resolved", "Resolved"], ["all", "All"]] as const;

export function DisputeQueue({ disputes, loading }: { disputes: AdminDispute[]; loading: boolean }) {
  const { t } = useUiPreferences();
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>("active");
  const isResolved = (dispute: AdminDispute) => dispute.status === "RESOLVED";
  const count = { active: disputes.filter((d) => !isResolved(d)).length, resolved: disputes.filter(isResolved).length, all: disputes.length };
  const rows = [...disputes].filter((d) => filter === "all" || (filter === "resolved") === isResolved(d)).sort(byDeadline);
  return <>
    <div className="ph">
      <div><h1 className="h1">{t("Disputes")}</h1><p className="sub">{t("Sorted by the next deadline in the contract. A phase changes only when the indexer sees the on-chain event.")}</p></div>
      <div className="seg" role="group" aria-label={t("Filter disputes")}>{FILTERS.map(([key, label]) =>
        <button key={key} type="button" className={filter === key ? "on" : ""} onClick={() => setFilter(key)}>{t(label)} <span className="mono">{count[key]}</span></button>)}</div>
    </div>
    <div className="panel tscroll">
      {loading ? <RowsSkeleton /> : <table className="t">
        <thead><tr><th>{t("Dispute")}</th><th>{t("Phase")}</th><th>{t("Next deadline")}</th><th>{t("AI")}</th><th>{t("Ruling")}</th><th className="r"></th></tr></thead>
        <tbody>{rows.map((dispute) => {
          const phase = phaseBadge(dispute), ai = aiBadge(dispute);
          return <tr key={dispute.id}>
            <td className="max-w-[360px]"><p className="line-clamp-2 font-medium text-[var(--ink)]">{dispute.reason}</p><span className="mono hint">{dispute.issueId}</span></td>
            <td><span className={`badge ${phase.cls}`}>{t(phase.label)}</span></td>
            <td><DeadlineCell dispute={dispute} /></td>
            <td><span className={`badge ${ai.cls}`}>{t(ai.label)}</span></td>
            <td className="text-xs text-[var(--ink-2)]">{dispute.adminIsParty ? t("You are a party") : t(rulingState(dispute, rulingKind(dispute.escrowPhase)))}</td>
            <td className="r"><Link className="btn btn-o btn-sm" href={`/admin?tab=disputes&dispute=${dispute.id}`}>{t("View")}</Link></td>
          </tr>;
        })}</tbody>
      </table>}
      {!loading && rows.length === 0 && <p className="p-8 text-center text-sm text-[var(--ink-3)]">{t("No disputes in this view.")}</p>}
    </div>
    <section className="flex flex-col gap-2.5">
      <h2 className="text-base font-semibold">{t("What the arbiter can do in each phase")}</h2>
      <div className="g4">
        <div className="ph-card"><span className="badge b-attn self-start">{t("Evidence window · 72 h")}</span>{t("The other party adds evidence once. No ruling can be posted until it closes.")}</div>
        <div className="ph-card"><span className="badge b-prog self-start">{t("Awaiting ruling · 30 d")}</span>{t("The arbiter wallet posts the initial ruling. After 30 days anyone can split 50/50.")}</div>
        <div className="ph-card"><span className="badge b-attn self-start">{t("Initial ruling · 7 d")}</span>{t("The party that loses principal may challenge once. Otherwise anyone finalizes.")}</div>
        <div className="ph-card"><span className="badge b-bad self-start">{t("Challenged · 30 d")}</span>{t("The arbiter posts a final ruling, executable after a 24 h notice.")}</div>
      </div>
    </section>
  </>;
}

function parseReport(raw: string): (Partial<Omit<Report, "version">> & { version?: number }) | null {
  try {
    const report = JSON.parse(raw);
    return typeof report?.summary === "string" ? report : null;
  } catch {
    return null;
  }
}

function SplitBar({ bps }: { bps: number }) {
  const { rich } = useUiPreferences();
  return <div className="flex flex-col gap-1.5">
    <div className="flex h-2 overflow-hidden rounded-full bg-[var(--sunk)]" aria-hidden="true"><div className="bg-[var(--brand)]" style={{ width: `${bps / 100}%` }} /></div>
    <div className="flex justify-between text-xs"><span className="mono">{rich("{bps} client", { bps: percent(bps) })}</span><span className="mono">{rich("{bps} developer", { bps: percent(10000 - bps) })}</span></div>
  </div>;
}

function AiReport({ dispute, onQueue, busy }: { dispute: AdminDispute; onQueue: () => void; busy: boolean }) {
  const { t, rich } = useUiPreferences();
  const report = dispute.aiReport ? parseReport(dispute.aiReport) : null;
  const current = report?.version === 3;
  const bps = report?.suggestedClientBps ?? dispute.suggestedClientBps;
  const confidence = report?.confidenceScore ?? dispute.aiConfidenceScore;
  const reviews = report?.version === 2 ? report.reviews ?? [] : [];
  const labels = ["A", "B"] as const;
  const columns = labels.map((label) => reviews.find((r) => r.label === label)?.report?.criteria ?? []);
  const ids = [...new Set(columns.flat().map((item) => item.id))];
  const lists = [["Questions for admin", report?.questionsForAdmin], ["Missing evidence", report?.missingEvidence], ["Agreement", report?.agreement]] as const;
  return <section className="panel" aria-label={t("AI dispute analysis")}>
    <div className="panel-h"><h2>{t("AI analysis")}{" "}<span className="hint font-normal">{t("advisory only")}</span></h2>
      {dispute.status !== "RESOLVED" && <button type="button" className="btn btn-o btn-sm" disabled={busy || dispute.aiStatus === "QUEUED"} onClick={onQueue}><Sparkles />{dispute.aiReport ? t("Re-run AI analysis") : t("Queue AI analysis")}</button>}</div>
    <div className="panel-b break-words text-[var(--ink-2)]">
      {current ? <DisputeReport raw={dispute.aiReport} issueId={dispute.issueId} status={dispute.aiStatus} /> : <>
      {dispute.aiStatus && dispute.aiStatus !== "COMPLETED" && <p role="status" className="text-xs font-medium">
        {dispute.aiStatus === "UNAVAILABLE" ? t("AI is not configured on this server") : `${t("AI analysis")} · ${t(dispute.aiStatus)}`}{report && ` · ${t("Showing previous report")}`}
      </p>}
      {!report && !dispute.aiStatus && bps == null && <p className="hint">{t("No AI report yet.")}</p>}
      {bps != null && <div className="flex flex-col gap-2 rounded-md border border-[var(--line)] bg-[var(--surface-2)] p-3">
        <div className="flex flex-wrap items-center gap-2"><strong className="text-[var(--ink)]">{t("Suggested split")}</strong>
          {confidence != null && <span className="badge b-mut mono">{rich("{confidence}% confidence", { confidence: Math.round(confidence * 100) })}</span>}
          {report?.degraded && <span className="badge b-prog">{t("One reviewer missing")}</span>}
          {report?.splitDecision && <span className="badge b-prog">{t("Reviewers disagree")}</span>}</div>
        <SplitBar bps={bps} />
      </div>}
      {report && <>
        <p className="text-[var(--ink)]">{report.summary}</p>
        {lists.some(([, items]) => items?.length) && <div className="g2">{lists.map(([title, items]) => items?.length
          ? <div key={title}><h3 className="lab mb-1.5">{t(title)}</h3><ul className="list-disc space-y-1 pl-5">{items.map((item, index) => <li key={index}>{item}</li>)}</ul></div> : null)}</div>}
        {ids.length > 0 && <div className="tscroll rounded-md border border-[var(--line)]"><table className="t table-fixed text-xs">
          <thead><tr><th className="w-24">{t("Criterion")}</th>{labels.map((label) => <th key={label}>{rich("Reviewer {label}", { label })}</th>)}</tr></thead>
          <tbody>{ids.map((id) => <tr key={id} className="align-top">
            <th scope="row" className="mono px-3.5 py-3 text-left font-medium">{id}</th>
            {columns.map((column, index) => {
              const criterion = column.find((item) => item.id === id);
              return <td key={labels[index]}>{criterion
                ? <><span className={`badge ${criterion.verdict === "met" ? "b-open" : criterion.verdict === "not_met" ? "b-bad" : "b-mut"}`}>{t(criterion.verdict.replace("_", " "))}</span><p className="mt-1">{criterion.note}</p></>
                : <span className="hint">{t("Unavailable")}</span>}</td>;
            })}
          </tr>)}</tbody>
        </table></div>}
        {!!report.disagreements?.length && <div className="flex flex-col gap-2"><h3 className="lab">{t("Disagreements")}</h3>
          {report.disagreements.map((item, index) => <div key={index} className="ph-card">
            <strong className="text-[var(--ink)]">{item.topic}</strong>
            <p>{rich("Reviewer A · {reviewerA}", { reviewerA: item.reviewerA })}</p><p>{rich("Reviewer B · {reviewerB}", { reviewerB: item.reviewerB })}</p>
            <p className="text-[var(--ink)]">{t("Judge’s resolution ·")}{" "}<span>{item.resolution}</span></p>
          </div>)}</div>}
        {report.reasoning && <details><summary className="cursor-pointer text-xs font-medium">{t("Full reasoning")}</summary><p className="mt-2">{report.reasoning}</p></details>}
        {!!report.findings?.length && <details open={reviews.length === 0}><summary className="cursor-pointer text-xs font-medium">{rich("Findings ({count})", { count: report.findings.length })}</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5">{report.findings.map((item, index) =>
            <li key={index}><span>{item.finding}</span> <span className="mono hint">{item.evidenceType} {item.evidenceId}</span></li>)}</ul></details>}
        {reviews.map((review) => <details key={review.label}>
          <summary className="cursor-pointer text-xs font-medium">{rich("Reviewer {label} · Raw review", { label: review.label })}</summary>
          <pre className="mono mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-words text-xs">{JSON.stringify(review, null, 2)}</pre>
        </details>)}
      </>}
      </>}
    </div>
  </section>;
}

export function DisputeConsole({ dispute, wallet, onChanged }: { dispute: AdminDispute; wallet: string; onChanged: () => Promise<void> }) {
  const { t, rich, locale } = useUiPreferences();
  const [form, setForm] = useState({ clientPercent: "50", rationale: "" });
  const [draft, setDraft] = useState<RulingDraft | null>(null);
  const [evidence, setEvidence] = useState<EvidenceView[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [, setError] = useToastState("error");
  const [, setNotice] = useToastState("success");
  const kind = dispute.adminIsParty ? null : rulingKind(dispute.escrowPhase);
  const opensAt = dispute.rulingOpensAt ? new Date(dispute.rulingOpensAt) : null;
  const closesAt = dispute.rulingClosesAt ? new Date(dispute.rulingClosesAt) : null;
  const tooEarly = !!opensAt && opensAt.getTime() > Date.now();
  const closed = !!closesAt && closesAt.getTime() <= Date.now();
  const isArbiter = !!dispute.arbiter && wallet.toLowerCase() === dispute.arbiter.toLowerCase();
  const clientBps = Math.round(Number(form.clientPercent) * 100);
  const phase = phaseBadge(dispute);

  const run = async (action: () => Promise<void>, failure: string) => {
    setBusy(true); setError(null); setNotice(null);
    try { await action(); } catch (cause) { setError(cause instanceof Error ? cause.message : failure); } finally { setBusy(false); }
  };
  const queueAnalysis = () => run(async () => { await graphqlRequest(ANALYZE_DISPUTE, { issueId: dispute.issueId }); setNotice("AI analysis queued."); await onChanged(); }, "Could not queue the AI analysis.");
  const loadEvidence = () => run(async () => setEvidence((await graphqlRequest<{ evidenceFiles: EvidenceView[] }>(EVIDENCE_QUERY, { issueId: dispute.issueId })).evidenceFiles), "Could not load evidence files.");
  // The admin's percentage is never filled from the AI suggestion.
  const draftRuling = () => kind && run(async () => {
    const data = await graphqlRequest<{ draftRuling: RulingDraft }>(DRAFT_RULING, { issue: dispute.issueId, kind, bps: clientBps, rationale: form.rationale.trim() });
    setDraft(data.draftRuling);
    setNotice(isArbiter ? "Ruling drafted. Send it from this wallet." : "Ruling drafted. Send the Safe transaction from the arbiter wallet.");
    await onChanged();
  }, "Could not draft the ruling.");
  const sendRuling = () => draft && run(async () => {
    const signer = await walletSigner(wallet);
    const tx = await signer.sendTransaction({ to: draft.to, data: draft.data });
    const receipt = await tx.wait(1);
    if (receipt.status !== 1) throw new Error("The transaction failed on-chain.");
    setNotice("Ruling sent. It appears once the indexer confirms it.");
    await onChanged();
  }, "Could not send the ruling.");
  const downloadRuling = () => {
    if (!draft) return;
    const url = URL.createObjectURL(new Blob([draft.safeTransactionJson], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url; link.download = `ruling-${dispute.issueId}.json`; link.click();
    URL.revokeObjectURL(url);
  };

  return <>
    <Link href="/admin?tab=disputes" className="inline-flex items-center gap-1.5 self-start text-sm text-[var(--ink-2)] hover:text-[var(--ink)]"><ArrowLeft className="h-4 w-4" />{t("All disputes")}</Link>
    <div className="ph">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2"><h1 className="h1">{t("Dispute")}</h1><span className={`badge ${phase.cls}`}>{t(phase.label)}</span></div>
        <p className="sub max-w-3xl break-words">{dispute.reason}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Link className="btn btn-o btn-sm" href={`/issues/${dispute.issueId}`}>{t("Task")}{" "}<ExternalLink /></Link>
        {dispute.pullRequestUrl && <a className="btn btn-o btn-sm" href={dispute.pullRequestUrl} target="_blank" rel="noreferrer" aria-label={t("Open the delivered pull request {pullRequestUrl}", { pullRequestUrl: dispute.pullRequestUrl })}>{t("Pull request")}{" "}<ExternalLink /></a>}
      </div>
    </div>
    <div className="cols">
      <div className="flex min-w-0 flex-col gap-5">
        <AiReport dispute={dispute} onQueue={() => void queueAnalysis()} busy={busy} />
        {(!dispute.aiReport || parseReport(dispute.aiReport)?.version !== 3) && <section className="panel">
          <div className="panel-h"><h2>{t("Evidence")}</h2><button type="button" className="btn btn-o btn-sm" disabled={busy} onClick={() => void loadEvidence()}><FileText />{evidence ? t("Reload files") : t("Evidence files")}</button></div>
          <div className="panel-b">
            {!evidence && <p className="hint">{t("Load the files each side attached to its evidence manifest.")}</p>}
            {evidence?.length === 0 && <p className="hint">{t("No evidence manifests yet.")}</p>}
            {evidence?.map((view) => <div key={view.id}>
              <p className="flex items-center gap-2 font-medium text-[var(--ink)]"><span className="badge b-mut">{view.side}</span><span className="mono hint">{view.manifestHash.slice(0, 14)}…</span></p>
              <ul className="mt-1.5 space-y-1" aria-label={t("Evidence files ({side})", { side: view.side })}>{view.files.map((file) => <li key={file.downloadUrl} className="flex justify-between gap-3">
                <a className="truncate text-[var(--link)] underline" href={file.downloadUrl}>{file.name}</a><span className="mono hint">{file.sha256.slice(0, 12)}…</span></li>)}
                {view.files.length === 0 && <li className="hint">{t("No files")}</li>}</ul>
            </div>)}
          </div>
        </section>}
      </div>
      <aside className="flex flex-col gap-5 lg:sticky lg:top-20">
        <section className="panel">
          <div className="panel-h"><h2>{t("Timeline")}</h2></div>
          <dl className="kv panel-b !grid">{milestones(dispute).map(({ label, at }) => <div key={label} className="contents">
            <dt>{t(label)}</dt><dd className={`mono ${at.getTime() > Date.now() && at.getTime() - Date.now() < SOON_MS ? "font-semibold !text-[var(--warn)]" : ""}`}>{formatDate(at, locale)}</dd></div>)}</dl>
        </section>
        <section className="panel">
          <div className="panel-h"><h2>{kind === "FINAL" ? t("Final ruling") : t("Initial ruling")}</h2></div>
          <div className="panel-b">
            {dispute.adminIsParty && <p className="text-[var(--warn)]">{t("You are the client or developer on this task, so another administrator must rule on it.")}</p>}
            {!dispute.adminIsParty && dispute.escrowPhase && <p>{t("Ruling status:")}{" "}<strong>{rulingState(dispute, kind)}</strong></p>}
            {!kind && !dispute.adminIsParty && <p className="hint">{t("No ruling can be drafted in this phase.")}</p>}
            {kind && <>
              {tooEarly && opensAt && <p className="hint">{rich("Ruling window opens at {opensAt}", { opensAt: formatDate(opensAt, locale) })}</p>}
              {closed && closesAt && <p className="text-[var(--bad)]">{rich("Ruling window closed at {closesAt}", { closesAt: formatDate(closesAt, locale) })}</p>}
              <div className="field"><label htmlFor={`client-percent-${dispute.id}`}>{t("Client share (%)")}</label>
                <input id={`client-percent-${dispute.id}`} className="inp mono" type="number" min={0} max={100} step="0.01" value={form.clientPercent} onChange={(event) => setForm({ ...form, clientPercent: event.target.value })} /></div>
              {clientBps >= 0 && clientBps <= 10000 && <SplitBar bps={clientBps} />}
              <div className="field"><label htmlFor={`rationale-${dispute.id}`}>{t("Rationale")}</label>
                <textarea id={`rationale-${dispute.id}`} className="inp h-auto py-2 text-sm" value={form.rationale} onChange={(event) => setForm({ ...form, rationale: event.target.value })} minLength={20} maxLength={10000} rows={5} placeholder={t("Rationale for the ruling (at least 20 characters)")} />
                <span className="hint">{t("Hashed into the decision; at least 20 characters.")}</span></div>
              <button type="button" className="btn btn-p" disabled={!opensAt || !closesAt || tooEarly || closed || busy || form.rationale.trim().length < 20} onClick={() => void draftRuling()}><Gavel />{t("Draft ruling")}</button>
            </>}
            {draft && <div className="flex flex-col gap-2 border-t border-[var(--line)] pt-3">
              <p className="hint">{t("Decision hash")}</p><p className="mono break-all text-xs">{draft.decisionHash}</p>
              {isArbiter
                ? <button type="button" className="btn btn-p" disabled={busy} onClick={() => void sendRuling()}><Gavel />{t("Send ruling from this wallet")}</button>
                : dispute.arbiter && <p className="text-xs">{rich("Arbiter is {arbiter}; connect that wallet or use the Safe JSON", { arbiter: dispute.arbiter })}</p>}
              <div className="flex gap-2"><button type="button" className="btn btn-o btn-sm" onClick={() => void navigator.clipboard.writeText(draft.safeTransactionJson)}><Copy />{t("Copy JSON")}</button>
                <button type="button" className="btn btn-o btn-sm" onClick={downloadRuling}><Download />{t("Download")}</button></div>
              <details><summary className="cursor-pointer text-xs font-medium">{t("Safe transaction")}</summary><pre className="mono mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-all text-[10px]">{draft.safeTransactionJson}</pre></details>
            </div>}
            {!isArbiter && dispute.arbiter && !draft && kind && <p className="hint break-all">{rich("Only the arbiter wallet {arbiter} can post this ruling.", { arbiter: dispute.arbiter })}</p>}
          </div>
        </section>
        <p className="hint">{t("Initial rulings have a 7-day challenge period; final rulings have a 24-hour notice period. Allocated funds must be claimed separately.")}</p>
      </aside>
    </div>
  </>;
}

export function RowsSkeleton() {
  return <div className="space-y-3 p-5">{[0, 1, 2].map((row) => <div key={row} className="h-12 animate-pulse rounded-lg bg-[var(--sunk)]" />)}</div>;
}
