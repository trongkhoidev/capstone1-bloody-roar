"use client";

import { splitPayout, formatTokenAmount } from "@bloody-roar/shared/money";
import { PLATFORM_FEE_BPS } from "@bloody-roar/shared/constants";
import { DisputeReport } from "./dispute-report";
import { useToastState } from "@/lib/toast";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { BarChart3, ExternalLink, Search, ShieldAlert, Users, Activity, RotateCcw, Ban, EyeOff, Eye, Sparkles, Gavel, Copy, Download, RefreshCw, Flag } from "lucide-react";
import { graphqlRequest } from "@/lib/graphql-client";
import { useAuthStore } from "@/lib/store/use-auth-store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { AuthRequiredPanel } from "@/components/auth/auth-required-panel";
import { useUiPreferences } from "@/lib/ui-preferences";

const ADMIN_STATS = `query AdminStats { adminStats { users openTasks activeTasks completedTasks openDisputes completedBounties { symbol formatted } } }`;
const ADMIN_USERS = `query AdminUsers($search: String, $first: Int) { adminUsers(search: $search, first: $first) { id name walletAddress role isGithubVerified githubUsername isBanned bannedReason createdAt } }`;
const ADMIN_DISPUTES = `query AdminDisputes($id: ID, $detail: Boolean!) { adminDisputes(id: $id) { id issueId status reason principalRaw tokenSymbol tokenDecimals evidenceResponseDeadline aiReport @include(if: $detail) aiConfidenceScore aiStatus suggestedClientBps proposedClientBps finalClientBps challengeDeadline createdAt escrowPhase rulingOpensAt rulingClosesAt } }`;
const ADMIN_ISSUES = `query AdminIssues { adminIssues(first: 50) { id title status clientId developerId createdAt } }`;
const REPORT_PAGE = 50;
const ADMIN_REPORTS = `query AdminReports($after: ID) { adminReports(first: 50, after: $after) { id reason status createdAt reporterName reporterAddress fileName fileMime fileSize issueId issueTitle } }`;
const OPS_QUERY = `query AdminOps { indexerStatus { chainId contractAddress lastScannedBlock lagSeconds updatedAt } contractConfig { chainId contractAddress paused owner arbiter pendingArbiter feeRecipient pendingFeeRecipient updatedAt } reconciliationFindings(status: "OPEN", first: 20) { id kind blockNumber createdAt } stuckIntents(first: 20) { id method status createdAt } }`;
const BAN_USER = `mutation BanUser($input: BanUserInput!) { banUser(input: $input) { id isBanned } }`;
const UNBAN_USER = `mutation UnbanUser($userId: ID!) { unbanUser(userId: $userId) { id isBanned } }`;
const DRAFT_RULING = `mutation DraftRuling($issue: ID!, $kind: RulingDraftKind!, $bps: Int!, $rationale: String!) { draftRuling(issueId: $issue, kind: $kind, clientBps: $bps, rationale: $rationale) { decisionHash safeTransactionJson } }`;
const ANALYZE_DISPUTE = `mutation AnalyzeDispute($issueId: String!) { analyzeDispute(issueId: $issueId) { id aiStatus } }`;
const HIDE_ISSUE = `mutation HideIssue($issue: ID!, $reason: String!) { adminHideIssue(issueId: $issue, reason: $reason) }`;
const UNHIDE_ISSUE = `mutation UnhideIssue($issue: ID!) { adminUnhideIssue(issueId: $issue) }`;

type AdminStats = { users: number; openTasks: number; activeTasks: number; completedTasks: number; openDisputes: number; completedBounties: Array<{ symbol: string; amount: number }> };
type AdminUser = { id: string; name?: string | null; walletAddress: string; role: string; isGithubVerified: boolean; githubUsername?: string | null; isBanned: boolean; bannedReason?: string | null; createdAt: string };
type AdminDispute = { principalRaw?: string | null; tokenSymbol: string; tokenDecimals: number; evidenceResponseDeadline?: string | null; escrowPhase?: string | null; rulingOpensAt?: string | null; rulingClosesAt?: string | null; id: string; issueId: string; status: string; reason: string; aiReport?: string | null; aiConfidenceScore?: number | null; aiStatus?: string | null; suggestedClientBps?: number | null; proposedClientBps?: number | null; finalClientBps?: number | null; challengeDeadline?: string | null; createdAt: string };
type AdminIssue = { id: string; title: string; status: string; clientId: string; developerId?: string | null; createdAt: string };
type AdminReport = { id: string; reason: string; status: string; createdAt: string; reporterName?: string | null; reporterAddress: string; fileName?: string | null; fileMime?: string | null; fileSize?: number | null; issueId?: string | null; issueTitle?: string | null };
type OpsData = {
  indexerStatus: Array<{ chainId: number; contractAddress: string; lastScannedBlock: string; lagSeconds: number; updatedAt: string }>;
  contractConfig: Array<{ chainId: number; contractAddress: string; paused: boolean; owner: string; arbiter: string; pendingArbiter?: string | null; feeRecipient: string; pendingFeeRecipient?: string | null; updatedAt: string }>;
  reconciliationFindings: Array<{ id: string; kind: string; blockNumber: string; createdAt: string }>;
  stuckIntents: Array<{ id: string; method: string; status: string; createdAt: string }>;
};
type RulingDraft = { decisionHash: string; safeTransactionJson: string };
type DraftForm = { clientPercent: string; rationale: string };
const validShare = (value: string) => /^\d{1,3}(?:\.\d{1,2})?$/.test(value) && Number(value) <= 100;
const rulingKind = (phase: AdminDispute["escrowPhase"]) => phase === "DISPUTED" ? "INITIAL" : phase === "CHALLENGED" ? "FINAL" : null;

export function AdminView({ disputeId }: { disputeId?: string } = {}) {
  const user = useAuthStore((state) => state.user);
  const authStatus = useAuthStore((state) => state.status);
  const { t, theme, locale } = useUiPreferences();
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [disputes, setDisputes] = useState<AdminDispute[]>([]);
  const [issues, setIssues] = useState<AdminIssue[]>([]);
  const [reports, setReports] = useState<AdminReport[]>([]);
  const [moreReports, setMoreReports] = useState(false);
  const [ops, setOps] = useState<OpsData | null>(null);
  const searchParams = useSearchParams();
  const urlTab = !disputeId && searchParams.get("tab") === "ops" ? "ops" : "disputes";
  const [tab, setTab] = useState<"disputes" | "ops">(urlTab);
  useEffect(() => setTab(urlTab), [urlTab]);
  const [search, setSearch] = useState("");
  const [banReasons, setBanReasons] = useState<Record<string, string>>({});
  const [drafts, setDrafts] = useState<Record<string, DraftForm>>({});
  const [rulings, setRulings] = useState<Record<string, RulingDraft>>({});
  const [hideReasons, setHideReasons] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState<string | null>(null);
  const [, setError] = useToastState("error");
  const [, setNotice] = useToastState("success");

  const fetchDisputes = useCallback(() => graphqlRequest<{ adminDisputes: AdminDispute[] }>(ADMIN_DISPUTES, { id: disputeId, detail: Boolean(disputeId) }), [disputeId]);
  useEffect(() => {
    const pending = disputes.some(d => d.aiStatus === "QUEUED" || d.aiStatus === "ANALYZING");
    if (user?.role !== "ADMIN" || (!pending && !(disputeId && disputes.some(d => d.status !== "RESOLVED")))) return;
    let active = true;
    const timer = setTimeout(() => {
      void fetchDisputes().then(data => {
        if (active) setDisputes(data.adminDisputes);
      }).catch(() => { if (active) setError("Refresh to check AI progress."); });
    }, pending ? 5000 : 30000);
    return () => { active = false; clearTimeout(timer); };
  }, [disputes, disputeId, fetchDisputes, setError, user]);

  const load = useCallback(async (term: string, includeUsers = true) => {
    setLoading(true); setError(null);
    try {
      if (disputeId) { setDisputes((await fetchDisputes()).adminDisputes); return; }
      const [statsData, usersData, disputesData, issuesData] = await Promise.all([
        graphqlRequest<{ adminStats: Omit<AdminStats, "completedBounties"> & { completedBounties: Array<{ symbol: string; formatted: string }> } }>(ADMIN_STATS),
        includeUsers ? graphqlRequest<{ adminUsers: AdminUser[] }>(ADMIN_USERS, { search: term || undefined, first: 40 }) : Promise.resolve(null),
        fetchDisputes(),
        graphqlRequest<{ adminIssues: AdminIssue[] }>(ADMIN_ISSUES),
      ]);
      const raw = statsData.adminStats;
      setStats({ ...raw, completedBounties: raw.completedBounties.map((row) => ({ symbol: row.symbol, amount: Number(row.formatted) })) });
      if (usersData) setUsers(usersData.adminUsers);
      setDisputes(disputesData.adminDisputes); setIssues(issuesData.adminIssues);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not load administrator data."); }
    finally { setLoading(false); }
  }, [setError, disputeId, fetchDisputes]);

  const loadReports = useCallback(async (after?: string) => {
    try {
      const page = (await graphqlRequest<{ adminReports: AdminReport[] }>(ADMIN_REPORTS, after ? { after } : {})).adminReports;
      setReports((current) => after ? [...current, ...page] : page);
      setMoreReports(page.length === REPORT_PAGE);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not load file reports."); }
  }, [setError]);

  const loadOps = useCallback(async () => {
    try { setOps(await graphqlRequest<OpsData>(OPS_QUERY)); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not load operations data."); }
  }, [setError]);

  const loadUsers = useCallback(async (term: string, signal: AbortSignal) => {
    try {
      const result = await graphqlRequest<{ adminUsers: AdminUser[] }>(ADMIN_USERS, { search: term || undefined, first: 40 }, signal);
      if (!signal.aborted) setUsers(result.adminUsers);
    } catch (reason) {
      if (!signal.aborted) setError(reason instanceof Error ? reason.message : "Could not load users.");
    }
  }, [setError]);

  useEffect(() => {
    if (!user || user.role !== "ADMIN") { setLoading(false); return; }
    void load("", false);
    if (!disputeId) void loadReports();
  }, [load, loadReports, user, disputeId]);

  useEffect(() => {
    if (disputeId || !user || user.role !== "ADMIN") return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => void loadUsers(search.trim(), controller.signal), search ? 250 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [loadUsers, search, user, disputeId]);

  useEffect(() => {
    if (tab === "ops" && user?.role === "ADMIN") void loadOps();
  }, [loadOps, tab, user]);

  const banUser = async (target: AdminUser) => {
    const reason = banReasons[target.id]?.trim();
    if (!reason) { setError("Enter a reason before suspending an account."); return; }
    setWorking(target.id); setError(null); setNotice(null);
    try {
      await graphqlRequest(BAN_USER, { input: { userId: target.id, reason } });
      setNotice(`Account ${target.walletAddress.slice(0, 8)}… suspended.`); await load(search.trim());
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not suspend user."); }
    finally { setWorking(null); }
  };

  const unbanUser = async (target: AdminUser) => {
    setWorking(target.id); setError(null); setNotice(null);
    try { await graphqlRequest(UNBAN_USER, { userId: target.id }); setNotice("Account restored."); await load(search.trim()); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not restore user."); }
    finally { setWorking(null); }
  };

  // Drafts a ruling for the arbiter Safe. The admin's percentage is never filled from the AI suggestion.
  const draftRuling = async (dispute: AdminDispute) => {
    const kind = rulingKind(dispute.escrowPhase);
    if (!kind) return;
    const form = drafts[dispute.id] ?? { clientPercent: "", rationale: "" };
    if (!validShare(form.clientPercent)) return;
    setWorking(dispute.id); setError(null); setNotice(null);
    try {
      const data = await graphqlRequest<{ draftRuling: RulingDraft }>(DRAFT_RULING, { issue: dispute.issueId, kind, bps: Math.round(Number(form.clientPercent) * 100), rationale: form.rationale.trim() });
      setRulings((current) => ({ ...current, [dispute.issueId]: data.draftRuling }));
      setNotice("Ruling draft saved. Copy or download the Safe transaction and send it from the arbiter Safe.");
      await load(search.trim());
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not draft the ruling."); }
    finally { setWorking(null); }
  };

  const copyRuling = (issueId: string) => {
    const draft = rulings[issueId];
    if (draft) void navigator.clipboard.writeText(draft.safeTransactionJson);
  };

  const downloadRuling = (issueId: string) => {
    const draft = rulings[issueId];
    if (!draft) return;
    const url = URL.createObjectURL(new Blob([draft.safeTransactionJson], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url; link.download = `ruling-${issueId}.json`; link.click();
    URL.revokeObjectURL(url);
  };

  const analyzeDispute = async (dispute: AdminDispute) => {
    setWorking(dispute.id); setError(null); setNotice(null);
    try {
      await graphqlRequest(ANALYZE_DISPUTE, { issueId: dispute.issueId });
      setNotice("Review queued. This screen will refresh when the report is ready.");
      await load(search.trim());
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not analyze dispute evidence."); }
    finally { setWorking(null); }
  };

  const setHidden = async (issue: AdminIssue, hidden: boolean) => {
    const reason = hideReasons[issue.id]?.trim() ?? "";
    if (hidden && reason.length < 3) { setError("Enter at least 3 characters for the hide reason."); return; }
    setWorking(issue.id); setError(null); setNotice(null);
    try {
      if (hidden) await graphqlRequest(HIDE_ISSUE, { issue: issue.id, reason });
      else await graphqlRequest(UNHIDE_ISSUE, { issue: issue.id });
      setNotice(hidden ? "Bounty hidden from the list." : "Bounty visible again."); await load(search.trim());
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not change visibility."); }
    finally { setWorking(null); }
  };

  if (authStatus === "restoring") return <main className="mx-auto max-w-3xl px-4 py-16"><div className="h-48 animate-pulse rounded-xl bg-[hsl(var(--card))]" /></main>;
  if (!user) return <main className="mx-auto max-w-3xl px-4 py-16"><AuthRequiredPanel title={t("Admin access requires wallet sign-in")} description={t("Connect the wallet that has the administrator role to open the operations console.")} actionLabel={t("Connect administrator wallet")} /></main>;
  if (user.role !== "ADMIN") return <main className="mx-auto max-w-3xl px-4 py-16 text-center"><ShieldAlert className="mx-auto h-8 w-8 text-[hsl(var(--warning))]" /><h1 className="mt-3 font-outfit text-3xl font-bold">{t("Admin access required")}</h1><p className="mt-2 text-sm text-[hsl(var(--foreground-muted))]">{t("This page is available to platform administrators only.")}</p></main>;

  return (
    <div className={`br min-h-screen ${theme === "dark" ? "dark" : ""}`}>
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 animate-fade-in">
        {disputeId ? <Link href="/admin" className="text-[var(--link)]">{t("← Disputes")}</Link> : <>
        <div><p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--brand)]">{t("operations")}</p><h1 className="mt-1 font-outfit text-3xl font-bold text-[var(--ink)]">{t("admin")}</h1><p className="mt-1 text-sm text-[var(--ink-3)]">{t("manageAccounts")}</p></div>

      {stats && <section className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6 animate-fade-in">
        <Metric label={t("activeUsers")} value={stats.users} icon={<Users className="h-4 w-4" />} />
        <Metric label={t("openTasks")} value={stats.openTasks} icon={<BarChart3 className="h-4 w-4" />} />
        <Metric label={t("inProgress")} value={stats.activeTasks} icon={<BarChart3 className="h-4 w-4" />} />
        <Metric label={t("completedTasks")} value={stats.completedTasks} icon={<BarChart3 className="h-4 w-4" />} />
        <Metric label={t("openDisputes")} value={stats.openDisputes} icon={<ShieldAlert className="h-4 w-4" />} />
        <div className="glass rounded-xl p-4"><p className="text-xs text-[hsl(var(--foreground-muted))]">{t("paidBounties")}</p>{stats.completedBounties.length ? stats.completedBounties.map((row) => <p key={row.symbol} className="mt-1 font-semibold">{row.amount.toLocaleString()} {row.symbol}</p>) : <p className="mt-2 text-sm">—</p>}</div>
      </section>}

      <nav className="mt-6 flex gap-2" aria-label={t("Admin sections")}>
        <Button size="sm" variant={tab === "disputes" ? "default" : "outline"} onClick={() => setTab("disputes")}><Flag />{t("disputes")}</Button>
        <Button size="sm" variant={!disputeId && tab === "ops" ? "default" : "outline"} onClick={() => setTab("ops")}><Activity />{t("Operations")}</Button>
      </nav></>}

      {!disputeId && tab === "ops" ? <OpsPanel ops={ops} onRefresh={() => void loadOps()} /> : <div className={disputeId ? "mx-auto mt-6 max-w-4xl" : "mt-6 grid gap-5 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]"}>
        {!disputeId && <section className="overflow-hidden glass rounded-xl animate-fade-in">
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[hsl(var(--border))] p-4 sm:p-5"><div><h2 className="font-semibold">{t("accounts")}</h2><p className="text-xs text-[hsl(var(--foreground-muted))]">{users.length} {t("matchingAccounts")}</p></div><div className="relative w-full sm:max-w-xs"><Search className="absolute left-3 top-3 h-4 w-4 text-[hsl(var(--foreground-subtle))]" /><Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t("Wallet or GitHub handle")} className="pl-9" /></div></header>
          {loading ? <RowsSkeleton /> : <div className="divide-y divide-[hsl(var(--border))]">{users.map((account) => <article key={account.id} className="p-4 sm:p-5 hover:bg-[hsl(var(--background-secondary)/0.5)] transition-colors">
            <div className="flex flex-wrap items-center justify-between gap-3"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><p className="font-medium">{account.name || account.walletAddress.slice(0, 12)}</p><Badge variant={account.isBanned ? "danger" : "secondary"}>{account.isBanned ? t("Suspended") : t(account.role)}</Badge>{account.isGithubVerified && <span className="text-xs text-[hsl(var(--success))]">{t("GitHub @{githubUsername}", { githubUsername: account.githubUsername })}</span>}</div><p className="mt-1 break-all font-mono text-xs text-[hsl(var(--foreground-subtle))]">{account.walletAddress}</p>{account.bannedReason && <p className="mt-1 text-xs text-[hsl(var(--destructive))]">{account.bannedReason}</p>}</div>
              {account.isBanned ? <Button size="sm" variant="outline" disabled={working === account.id} onClick={() => void unbanUser(account)}><RotateCcw />{t("restore")}</Button> : <div className="flex w-full gap-2 sm:w-auto"><Input value={banReasons[account.id] ?? ""} maxLength={500} onChange={(event) => setBanReasons((current) => ({ ...current, [account.id]: event.target.value }))} placeholder={t("Reason to suspend")} className="h-8 text-xs" /><Button size="sm" variant="destructive" disabled={working === account.id || account.id === user.id} onClick={() => void banUser(account)}><Ban />{t("suspend")}</Button></div>}
            </div>
          </article>)}{users.length === 0 && <p className="p-8 text-center text-sm text-[hsl(var(--foreground-muted))]">{t("noAccounts")}</p>}</div>}
          <header className="border-t border-b border-[hsl(var(--border))] p-4 sm:p-5"><h2 className="font-semibold">{t("Bounties")}</h2><p className="text-xs text-[hsl(var(--foreground-muted))]">{t("Hide a bounty from the list; the escrow is not touched.")}</p></header>
          <div className="divide-y divide-[hsl(var(--border))]">{issues.map((issue) => <article key={issue.id} className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5"><div className="min-w-0"><p className="font-medium">{issue.title}</p><p className="text-xs text-[hsl(var(--foreground-muted))]">{t(issue.status)}</p></div><div className="flex w-full gap-2 sm:w-auto"><Input value={hideReasons[issue.id] ?? ""} maxLength={500} onChange={(event) => setHideReasons((current) => ({ ...current, [issue.id]: event.target.value }))} placeholder={t("Reason to hide")} className="h-8 text-xs" /><Button size="sm" variant="outline" disabled={working === issue.id} onClick={() => void setHidden(issue, true)}><EyeOff />{t("Hide")}</Button><Button size="sm" variant="ghost" disabled={working === issue.id} onClick={() => void setHidden(issue, false)}><Eye />{t("Unhide")}</Button></div></article>)}{issues.length === 0 && <p className="p-8 text-center text-sm text-[hsl(var(--foreground-muted))]">{t("No bounties yet.")}</p>}</div>
        </section>}

        <section className="overflow-hidden glass rounded-xl animate-fade-in">
          <header className="border-b border-[hsl(var(--border))] p-4 sm:p-5"><h2 className="font-semibold">{t("disputes")}</h2><p className="text-xs text-[hsl(var(--foreground-muted))]">{t("reviewDisputes")}</p></header>
          {loading ? <RowsSkeleton /> : <div className="divide-y divide-[hsl(var(--border))]">{disputes.map((dispute) => {
            const busy = dispute.aiStatus === "QUEUED" || dispute.aiStatus === "ANALYZING";
            if (!disputeId) return <Link key={dispute.id} href={`/admin/disputes/${dispute.id}`} className="block space-y-2 p-5 hover:bg-[var(--surface-2)]">
              <p className="text-xs">{t(dispute.status.replaceAll("_", " "))} · {t(dispute.aiStatus ?? "No review")}</p>
              <p className="line-clamp-2 text-sm">{dispute.reason}</p>
              <span className="text-sm text-[var(--link)]">{t("Review dispute →")}</span>
            </Link>;
            const form = drafts[dispute.id] ?? { clientPercent: "", rationale: "" };
            const payout = dispute.principalRaw && validShare(form.clientPercent)
              ? splitPayout(BigInt(dispute.principalRaw), PLATFORM_FEE_BPS, Math.round(Number(form.clientPercent) * 100)) : null;
            const amount = (raw: bigint) => formatTokenAmount(raw, dispute.tokenDecimals) + " " + dispute.tokenSymbol;
            const draft = rulings[dispute.issueId];
            const kind = rulingKind(dispute.escrowPhase);
            const opensAt = dispute.rulingOpensAt ? new Date(dispute.rulingOpensAt) : null;
            const closesAt = dispute.rulingClosesAt ? new Date(dispute.rulingClosesAt) : null;
            const tooEarly = opensAt && opensAt.getTime() > Date.now();
            const closed = closesAt && closesAt.getTime() <= Date.now();
            return <article key={dispute.id} className="space-y-3 p-4 sm:p-5"><div className="flex items-start justify-between gap-3"><div><p className="font-medium">{t("Dispute · {status}", { status: t(dispute.status.replaceAll("_", " ")) })}</p><p className="mt-1 text-xs text-[hsl(var(--foreground-muted))]">{dispute.reason}</p></div><Link href={`/issues/${dispute.issueId}`} className="inline-flex shrink-0 items-center gap-1 text-xs text-[hsl(var(--ring))]">{t("Task")}{" "}<ExternalLink className="h-3 w-3" /></Link></div>
              {dispute.evidenceResponseDeadline && <p className="text-sm">{t("Evidence deadline · {evidenceResponseDeadline}", { evidenceResponseDeadline: new Date(dispute.evidenceResponseDeadline).toLocaleString(locale) })}</p>}
              {closesAt && <p className="text-sm">{t("Ruling deadline · {closesAt}", { closesAt: closesAt.toLocaleString(locale) })}</p>}
              <DisputeReport key={dispute.aiStatus} issueId={dispute.issueId} status={dispute.aiStatus} raw={dispute.aiReport} />
              {dispute.status !== "RESOLVED" && <Button size="sm" variant="outline" disabled={busy || working === dispute.id} onClick={() => void analyzeDispute(dispute)}><Sparkles />{busy ? t("Review in progress") : dispute.aiReport ? t("Reanalyze evidence") : t("Analyze evidence with AI")}</Button>}
              {dispute.challengeDeadline && <p className="text-xs text-[hsl(var(--foreground-subtle))]">{t("Challenge deadline: {challengeDeadline}", { challengeDeadline: new Date(dispute.challengeDeadline).toLocaleString(locale) })}</p>}
              {kind && <div className="space-y-2">
                <p className="text-xs font-medium">{kind === "INITIAL" ? t("Initial ruling") : t("Final ruling")}</p>
                {tooEarly && <p className="text-xs">{t("Ruling window opens at {opensAt}", { opensAt: opensAt.toLocaleString(locale) })}</p>}
                {closed && <p className="text-xs">{t("Ruling window closed at {closesAt}", { closesAt: closesAt.toLocaleString(locale) })}</p>}
                <label htmlFor={`client-percent-${dispute.id}`} className="block text-xs">{t("Client share (%)")}</label>
                <Input id={`client-percent-${dispute.id}`} type="number" min={0} max={100} step="0.01" value={form.clientPercent} onChange={(event) => setDrafts((current) => ({ ...current, [dispute.id]: { ...form, clientPercent: event.target.value } }))} />
                {validShare(form.clientPercent) && <p className="mono text-sm">{t("Developer share · {value}%", { value: (100 - Number(form.clientPercent)).toFixed(2) })}</p>}
                {payout && <div className="text-sm"><p className="mono">{t("Client {client} · Developer {developer} · Fee {fee}", { client: amount(payout.client), developer: amount(payout.developer), fee: amount(payout.fee) })}</p><p>{t("Client amount includes the unused fee deposit.")}</p></div>}
                <textarea value={form.rationale} onChange={(event) => setDrafts((current) => ({ ...current, [dispute.id]: { ...form, rationale: event.target.value } }))} minLength={20} maxLength={10000} rows={3} placeholder={t("Rationale for the ruling (at least 20 characters)")} className="w-full rounded-lg border border-[hsl(var(--border))] bg-[hsl(var(--background-secondary))] p-3 text-xs outline-none" />
                <Button size="sm" disabled={!validShare(form.clientPercent) || !opensAt || !closesAt || Boolean(tooEarly || closed) || working === dispute.id || form.rationale.trim().length < 20} onClick={() => void draftRuling(dispute)}><Gavel />{t("Draft ruling")}</Button>
              </div>}
              {draft && <div className="space-y-2"><p className="text-xs">{t("Decision hash:")}{" "}<span className="font-mono text-xs break-all">{draft.decisionHash}</span></p><pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all rounded-md bg-[hsl(var(--background-secondary))] p-2 text-xs">{draft.safeTransactionJson}</pre><div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => copyRuling(dispute.issueId)}><Copy />{t("Copy")}</Button><Button size="sm" variant="outline" onClick={() => downloadRuling(dispute.issueId)}><Download />{t("Download ruling-{issueId}.json", { issueId: dispute.issueId })}</Button></div></div>}
            </article>;
          })}{disputes.length === 0 && <p className="p-8 text-center text-sm text-[hsl(var(--foreground-muted))]">{t("noDisputes")}</p>}</div>}
          <p className="border-t border-[hsl(var(--border))] p-4 text-xs leading-4 text-[hsl(var(--warning))]">{t("Rulings are sent from the escrow's arbiter Safe. Initial rulings have a 7-day challenge period; final rulings have a 24-hour notice period. Allocated funds must be claimed separately.")}</p>
          {!disputeId && <><header className="border-t border-b border-[hsl(var(--border))] p-4 sm:p-5"><h2 className="font-semibold">{t("fileReports")}</h2><p className="text-xs text-[hsl(var(--foreground-muted))]">{t("fileReportsDescription")}</p></header>
          <div className="divide-y divide-[hsl(var(--border))]">{reports.map((report) => <article key={report.id} className="space-y-1 p-4 sm:p-5"><div className="flex items-start justify-between gap-3"><div className="flex flex-wrap items-center gap-2"><Badge variant="secondary">{t(report.reason)}</Badge><span className="text-xs text-[hsl(var(--foreground-muted))]">{t(report.status)}</span></div>{report.issueId && <Link href={`/issues/${report.issueId}`} className="inline-flex shrink-0 items-center gap-1 text-xs text-[hsl(var(--ring))]">{report.issueTitle || t("reportTask")} <ExternalLink className="h-3 w-3" /></Link>}</div><p className="text-sm font-medium break-all">{report.fileName ?? t("reportFile")}</p><p className="mono text-xs text-[hsl(var(--foreground-subtle))]">{report.fileMime ?? "—"} · {report.fileSize != null ? `${report.fileSize.toLocaleString()} ${t("bytes")}` : "—"}</p><p className="text-xs text-[hsl(var(--foreground-muted))]">{report.reporterName || t("reportMember")} <span className="mono break-all text-xs">{report.reporterAddress}</span></p><p className="mono text-xs text-[hsl(var(--foreground-subtle))]">{new Date(report.createdAt).toLocaleString(locale)}</p></article>)}{reports.length === 0 && <p className="p-8 text-center text-sm text-[hsl(var(--foreground-muted))]">{t("noFileReports")}</p>}</div>
          {moreReports && <div className="border-t border-[hsl(var(--border))] p-4 text-center"><Button variant="outline" size="sm" onClick={() => void loadReports(reports.at(-1)?.id)}>{t("loadMore")}</Button></div>}
          </>}
        </section>
      </div>}
      </main>
    </div>
  );
}

function OpsPanel({ ops, onRefresh }: { ops: OpsData | null; onRefresh: () => void }) {
  const { t } = useUiPreferences();
  return (
    <section className="mt-6 grid gap-5 xl:grid-cols-3 animate-fade-in">
      <div className="glass rounded-xl p-4"><div className="flex items-center justify-between"><h2 className="font-semibold">{t("Indexer")}</h2><Button size="sm" variant="outline" onClick={onRefresh}><RefreshCw />{t("Refresh")}</Button></div>
        {(ops?.indexerStatus ?? []).map((row) => <p key={row.contractAddress} className="mt-2 text-xs">{t("Block {lastScannedBlock} · lag {lagSeconds}s", { lastScannedBlock: row.lastScannedBlock, lagSeconds: row.lagSeconds })}</p>)}
        {ops && ops.indexerStatus.length === 0 && <p className="mt-2 text-xs">{t("No checkpoints yet.")}</p>}
        {(ops?.contractConfig ?? []).map((cfg) => (
          <div key={cfg.contractAddress} className="mt-3 border-t border-[hsl(var(--border))] pt-2">
            <p className="mt-2 text-xs">{t(cfg.paused ? "Contract Paused" : "Contract Active")}</p>
            <p className="mt-2 text-xs">{t("Arbiter: {address}", { address: cfg.arbiter })}{cfg.pendingArbiter && t(" (pending: {address})", { address: cfg.pendingArbiter })}</p>
            <p className="mt-2 text-xs">{t("Fee recipient: {address}", { address: cfg.feeRecipient })}{cfg.pendingFeeRecipient && t(" (pending: {address})", { address: cfg.pendingFeeRecipient })}</p>
          </div>
        ))}
      </div>
      <div className="glass rounded-xl p-4"><h2 className="font-semibold">{t("Open findings")}</h2>
        {(ops?.reconciliationFindings ?? []).map((finding) => <p key={finding.id} className="mt-2 text-xs break-all">{t("{kind} · block {blockNumber}", { kind: finding.kind, blockNumber: finding.blockNumber })}</p>)}
        {ops && ops.reconciliationFindings.length === 0 && <p className="mt-2 text-xs">{t("No open findings.")}</p>}
      </div>
      <div className="glass rounded-xl p-4"><h2 className="font-semibold">{t("Stuck transactions")}</h2>
        {(ops?.stuckIntents ?? []).map((intent) => <p key={intent.id} className="mt-2 text-xs">{intent.method} · {intent.status}</p>)}
        {ops && ops.stuckIntents.length === 0 && <p className="mt-2 text-xs">{t("None older than 30 minutes.")}</p>}
      </div>
    </section>
  );
}

function Metric({ label, value, icon }: { label: string; value: number; icon: React.ReactNode }) {
  const { t } = useUiPreferences();
  return <div className="glass rounded-xl p-4 transition-all hover:border-[hsl(var(--primary)/0.3)]"><div className="flex items-center gap-2 text-xs text-[hsl(var(--foreground-muted))]">{icon}{t(label)}</div><p className="mt-2 font-outfit text-2xl font-bold">{value.toLocaleString()}</p></div>;
}

function RowsSkeleton() {
  return <div className="space-y-3 p-5">{[0, 1, 2].map((row) => <div key={row} className="h-16 animate-pulse rounded-lg bg-[hsl(var(--muted))]" />)}</div>;
}
