"use client";

import { useToastState } from "@/lib/toast";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Ban, Eye, EyeOff, RefreshCw, RotateCcw, Search, ShieldAlert } from "lucide-react";
import { graphqlRequest } from "@/lib/graphql-client";
import { useAuthStore } from "@/lib/store/use-auth-store";
import { AuthRequiredPanel } from "@/components/auth/auth-required-panel";
import { ADMIN_LINKS } from "@/components/layout/nav-items";
import { useUiPreferences } from "@/lib/ui-preferences";
import { type AdminDispute, byDeadline, DeadlineCell, DisputeConsole, DisputeQueue, formatDate, pendingAnalysis, phaseBadge, RowsSkeleton } from "./admin-disputes";

const ADMIN_STATS = `query AdminStats { adminStats { users openTasks activeTasks completedTasks openDisputes completedBounties { symbol formatted } } }`;
const ADMIN_USERS = `query AdminUsers($search: String, $first: Int) { adminUsers(search: $search, first: $first) { id name walletAddress role isGithubVerified githubUsername isBanned bannedReason createdAt } }`;
const ADMIN_DISPUTES = `query AdminDisputes { adminDisputes { id issueId status reason aiReport aiConfidenceScore aiStatus suggestedClientBps proposedClientBps finalClientBps challengeDeadline createdAt escrowPhase evidenceResponseDeadline arbiterTimeoutAt arbiter adminIsParty pullRequestUrl latestDraft { kind clientBps decisionHash } latestRuling { kind clientBps decisionHash } rulingOpensAt rulingClosesAt } }`;
const ADMIN_ISSUES = `query AdminIssues { adminIssues(first: 50) { id title status clientId developerId hidden createdAt } }`;
const REPORT_PAGE = 50;
const ADMIN_REPORTS = `query AdminReports($after: ID) { adminReports(first: 50, after: $after) { id reason status createdAt reporterName reporterAddress fileName fileMime fileSize issueId issueTitle } }`;
const OPS_QUERY = `query AdminOps { indexerStatus { chainId contractAddress lastScannedBlock lagSeconds updatedAt } contractConfig { chainId contractAddress paused owner arbiter pendingArbiter feeRecipient pendingFeeRecipient updatedAt } reconciliationFindings(status: "OPEN", first: 20) { id kind blockNumber createdAt } stuckIntents(first: 20) { id method status createdAt } }`;
const BAN_USER = `mutation BanUser($input: BanUserInput!) { banUser(input: $input) { id isBanned } }`;
const UNBAN_USER = `mutation UnbanUser($userId: ID!) { unbanUser(userId: $userId) { id isBanned } }`;
const HIDE_ISSUE = `mutation HideIssue($issue: ID!, $reason: String!) { adminHideIssue(issueId: $issue, reason: $reason) }`;
const UNHIDE_ISSUE = `mutation UnhideIssue($issue: ID!) { adminUnhideIssue(issueId: $issue) }`;

type AdminStats = { users: number; openTasks: number; activeTasks: number; completedTasks: number; openDisputes: number; completedBounties: Array<{ symbol: string; amount: number }> };
type AdminUser = { id: string; name?: string | null; walletAddress: string; role: string; isGithubVerified: boolean; githubUsername?: string | null; isBanned: boolean; bannedReason?: string | null; createdAt: string };
type AdminIssue = { id: string; title: string; status: string; clientId: string; developerId?: string | null; hidden: boolean; createdAt: string };
type AdminReport = { id: string; reason: string; status: string; createdAt: string; reporterName?: string | null; reporterAddress: string; fileName?: string | null; fileMime?: string | null; fileSize?: number | null; issueId?: string | null; issueTitle?: string | null };
type OpsData = {
  indexerStatus: Array<{ chainId: number; contractAddress: string; lastScannedBlock: string; lagSeconds: number; updatedAt: string }>;
  contractConfig: Array<{ chainId: number; contractAddress: string; paused: boolean; owner: string; arbiter: string; pendingArbiter?: string | null; feeRecipient: string; pendingFeeRecipient?: string | null; updatedAt: string }>;
  reconciliationFindings: Array<{ id: string; kind: string; blockNumber: string; createdAt: string }>;
  stuckIntents: Array<{ id: string; method: string; status: string; createdAt: string }>;
};
const TABS = ["overview", "disputes", "users", "bounties", "reports", "ops"] as const;
type Tab = (typeof TABS)[number];
const short = (address: string) => `${address.slice(0, 6)}…${address.slice(-4)}`;
const LAG_WARN_SECONDS = 300;

export function AdminView() {
  const user = useAuthStore((state) => state.user);
  const authStatus = useAuthStore((state) => state.status);
  const { t, theme, locale } = useUiPreferences();
  const params = useSearchParams();
  const tab: Tab = TABS.find((value) => value === params.get("tab")) ?? "overview";
  const openId = params.get("dispute");
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [disputes, setDisputes] = useState<AdminDispute[]>([]);
  const [issues, setIssues] = useState<AdminIssue[]>([]);
  const [reports, setReports] = useState<AdminReport[]>([]);
  const [moreReports, setMoreReports] = useState(false);
  const [ops, setOps] = useState<OpsData | null>(null);
  const [search, setSearch] = useState("");
  const [banReasons, setBanReasons] = useState<Record<string, string>>({});
  const [hideReasons, setHideReasons] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [usersReady, setUsersReady] = useState(false);
  const [working, setWorking] = useState<string | null>(null);
  const [, setError] = useToastState("error");
  const [, setNotice] = useToastState("success");

  const load = useCallback(async () => {
    setError(null);
    try {
      const [statsData, disputesData, issuesData] = await Promise.all([
        graphqlRequest<{ adminStats: Omit<AdminStats, "completedBounties"> & { completedBounties: Array<{ symbol: string; formatted: string }> } }>(ADMIN_STATS),
        graphqlRequest<{ adminDisputes: AdminDispute[] }>(ADMIN_DISPUTES),
        graphqlRequest<{ adminIssues: AdminIssue[] }>(ADMIN_ISSUES),
      ]);
      const raw = statsData.adminStats;
      setStats({ ...raw, completedBounties: raw.completedBounties.map((row) => ({ symbol: row.symbol, amount: Number(row.formatted) })) });
      setDisputes(disputesData.adminDisputes); setIssues(issuesData.adminIssues);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not load administrator data."); }
    finally { setLoading(false); }
  }, [setError]);

  useEffect(() => {
    if (user?.role !== "ADMIN" || !disputes.some(pendingAnalysis)) return;
    const controller = new AbortController();
    let fetching = false;
    const timer = window.setInterval(async () => {
      if (fetching) return;
      fetching = true;
      try {
        const result = await graphqlRequest<{ adminDisputes: AdminDispute[] }>(ADMIN_DISPUTES, {}, controller.signal);
        if (!controller.signal.aborted) setDisputes(result.adminDisputes);
      } catch {
        if (!controller.signal.aborted) setError("Could not refresh dispute analysis.");
      } finally {
        fetching = false;
      }
    }, 5000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [disputes, user, setError]);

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

  const loadUsers = useCallback(async (term: string, signal?: AbortSignal) => {
    try {
      const result = await graphqlRequest<{ adminUsers: AdminUser[] }>(ADMIN_USERS, { search: term || undefined, first: 40 }, signal);
      if (!signal?.aborted) { setUsers(result.adminUsers); setUsersReady(true); }
    } catch (reason) {
      if (!signal?.aborted) setError(reason instanceof Error ? reason.message : "Could not load users.");
    }
  }, [setError]);

  useEffect(() => {
    if (user?.role !== "ADMIN") { setLoading(false); return; }
    void load();
    void loadReports();
  }, [load, loadReports, user]);

  useEffect(() => {
    if (user?.role !== "ADMIN" || tab !== "users") return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => void loadUsers(search.trim(), controller.signal), search ? 250 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [loadUsers, search, tab, user]);

  useEffect(() => {
    if ((tab === "ops" || tab === "overview") && user?.role === "ADMIN") void loadOps();
  }, [loadOps, tab, user]);

  const act = async (id: string, action: () => Promise<void>, failure: string) => {
    setWorking(id); setError(null); setNotice(null);
    try { await action(); } catch (cause) { setError(cause instanceof Error ? cause.message : failure); } finally { setWorking(null); }
  };

  const banUser = (target: AdminUser) => {
    const reason = banReasons[target.id]?.trim();
    if (!reason) { setError("Enter a reason before suspending an account."); return; }
    void act(target.id, async () => {
      await graphqlRequest(BAN_USER, { input: { userId: target.id, reason } });
      setNotice(t("Account {wallet} suspended.", { wallet: short(target.walletAddress) })); await loadUsers(search.trim());
    }, "Could not suspend user.");
  };

  const unbanUser = (target: AdminUser) => void act(target.id, async () => {
    await graphqlRequest(UNBAN_USER, { userId: target.id }); setNotice("Account restored."); await loadUsers(search.trim());
  }, "Could not restore user.");

  const setHidden = (issue: AdminIssue, hidden: boolean) => {
    const reason = hideReasons[issue.id]?.trim() ?? "";
    if (hidden && reason.length < 3) { setError("Enter at least 3 characters for the hide reason."); return; }
    void act(issue.id, async () => {
      if (hidden) await graphqlRequest(HIDE_ISSUE, { issue: issue.id, reason });
      else await graphqlRequest(UNHIDE_ISSUE, { issue: issue.id });
      setNotice(hidden ? "Task hidden from the marketplace." : "Task visible again."); await load();
    }, "Could not change visibility.");
  };

  if (authStatus === "restoring") return <main className="mx-auto max-w-3xl px-4 py-16"><div className="h-48 animate-pulse rounded-xl bg-[hsl(var(--card))]" /></main>;
  if (!user) return <main className="mx-auto max-w-3xl px-4 py-16"><AuthRequiredPanel title={t("Admin access requires wallet sign-in")} description={t("Connect the wallet that has the administrator role to open the operations console.")} actionLabel="Connect administrator wallet" /></main>;
  if (user.role !== "ADMIN") return <main className="mx-auto max-w-3xl px-4 py-16 text-center"><ShieldAlert className="mx-auto h-8 w-8 text-[hsl(var(--warning))]" /><h1 className="mt-3 font-outfit text-3xl font-bold">{t("Admin access required")}</h1><p className="mt-2 text-sm text-[hsl(var(--foreground-muted))]">{t("This page is available to platform administrators only.")}</p></main>;

  const opened = openId ? disputes.find((dispute) => dispute.id === openId) : null;
  const active = disputes.filter((dispute) => dispute.status !== "RESOLVED").sort(byDeadline);
  const contract = ops?.contractConfig[0];
  const indexer = ops?.indexerStatus[0];

  const sections: Record<Tab, React.ReactNode> = {
    overview: <>
      <div className="ph"><div><h1 className="h1">{t("operations")}</h1><p className="sub">{t("This console cannot move funds or change an escrow phase. Rulings are posted by the arbiter wallet.")}</p></div></div>
      <div className="tiles">
        <Tile label={t("activeUsers")} value={stats?.users} />
        <Tile label={t("openTasks")} value={stats?.openTasks} note="accepting applications" />
        <Tile label={t("inProgress")} value={stats?.activeTasks} note="funded, in progress" />
        <Tile label={t("completedTasks")} value={stats?.completedTasks} />
        <Tile label={t("openDisputes")} value={stats?.openDisputes} tone={stats?.openDisputes ? "var(--bad)" : undefined} />
        <div className="tile"><div className="lab">{t("paidBounties")}</div>{stats?.completedBounties.length
          ? stats.completedBounties.map((row) => <span key={row.symbol} className="v mono text-[var(--gold)]">{row.amount.toLocaleString()} <span className="text-xs">{row.symbol}</span></span>)
          : <span className="v mono">—</span>}</div>
      </div>
      <div className="g2">
        <section className="panel">
          <div className="panel-h"><h2>{t("Disputes by next deadline")}</h2><Link href="/admin?tab=disputes" className="text-xs font-medium text-[var(--link)]">{t("Open queue")}</Link></div>
          {loading ? <RowsSkeleton /> : active.length === 0 ? <p className="p-6 text-center text-sm text-[var(--ink-3)]">{t("noDisputes")}</p> : <table className="t">
            <tbody>{active.slice(0, 5).map((dispute) => {
              const phase = phaseBadge(dispute);
              return <tr key={dispute.id}>
                <td className="max-w-[260px]"><Link href={`/admin?tab=disputes&dispute=${dispute.id}`} className="line-clamp-2 font-medium text-[var(--ink)] hover:underline">{dispute.reason}</Link><span className={`badge ${phase.cls} mt-1`}>{t(phase.label)}</span></td>
                <td><DeadlineCell dispute={dispute} /></td>
              </tr>;
            })}</tbody>
          </table>}
        </section>
        <section className="panel">
          <div className="panel-h"><h2>{t("System health")}</h2><button type="button" className="btn btn-o btn-sm" onClick={() => void loadOps()}><RefreshCw />{t("Refresh")}</button></div>
          <div className="panel-b">{!ops ? <p className="hint">{t("Loading…")}</p> : <>
            <Health ok={!!indexer && indexer.lagSeconds < LAG_WARN_SECONDS} label={t("Indexer")} value={indexer ? t("block {block} · lag {seconds}s", { block: indexer.lastScannedBlock, seconds: indexer.lagSeconds }) : t("no checkpoint")} />
            <Health ok={!!contract && !contract.paused} label={t("Escrow contract")} value={contract ? `${contract.paused ? t("paused") : t("active")} · chain ${contract.chainId}` : t("not indexed")} />
            <Health ok={ops.reconciliationFindings.length === 0} label={t("Reconciliation findings")} value={t("{count} open", { count: ops.reconciliationFindings.length })} />
            <Health ok={ops.stuckIntents.length === 0} label={t("Stuck transactions")} value={t("{count} older than 30 min", { count: ops.stuckIntents.length })} />
            {contract && <Health ok label={t("Arbiter wallet")} value={`${short(contract.arbiter)}${contract.arbiter.toLowerCase() === user.walletAddress.toLowerCase() ? ` · ${t("you")}` : ""}`} />}
          </>}</div>
        </section>
      </div>
    </>,
    disputes: openId
      ? opened ? <DisputeConsole key={opened.id} dispute={opened} wallet={user.walletAddress} onChanged={load} />
        : loading ? <RowsSkeleton /> : <p className="text-sm text-[var(--ink-3)]">{t("This dispute was not found.")}{" "}<Link href="/admin?tab=disputes" className="text-[var(--link)]">{t("Back to all disputes")}</Link></p>
      : <DisputeQueue disputes={disputes} loading={loading} />,
    users: <>
      <div className="ph"><div><h1 className="h1">{t("accounts")}</h1><p className="sub">{usersReady ? `${users.length} ${t("matchingAccounts")}` : t("Loading accounts…")}</p></div>
        <div className="relative w-full sm:max-w-xs"><Search className="absolute left-3 top-3 h-4 w-4 text-[var(--ink-3)]" /><input className="inp pl-9" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t("Wallet or GitHub handle")} aria-label={t("Search accounts")} /></div></div>
      <div className="panel tscroll">{!usersReady ? <RowsSkeleton /> : <table className="t">
        <thead><tr><th>{t("Account")}</th><th>{t("Role")}</th><th>{t("GitHub")}</th><th className="r">{t("Action")}</th></tr></thead>
        <tbody>{users.map((account) => <tr key={account.id}>
          <td><p className="font-medium text-[var(--ink)]">{account.name || short(account.walletAddress)}</p><p className="mono hint break-all">{account.walletAddress}</p>{account.bannedReason && <p className="text-xs text-[var(--bad)]">{account.bannedReason}</p>}</td>
          <td><span className={`badge ${account.isBanned ? "b-bad" : account.role === "ADMIN" ? "b-attn" : "b-mut"}`}>{account.isBanned ? t("Suspended") : account.role}</span></td>
          <td className="text-xs">{account.isGithubVerified ? `@${account.githubUsername}` : <span className="hint">—</span>}</td>
          <td className="r">{account.isBanned
            ? <button type="button" className="btn btn-o btn-sm" disabled={working === account.id} onClick={() => unbanUser(account)}><RotateCcw />{t("restore")}</button>
            : <div className="flex justify-end gap-2"><input className="inp h-[30px] w-44 text-xs" value={banReasons[account.id] ?? ""} maxLength={500} onChange={(event) => setBanReasons((current) => ({ ...current, [account.id]: event.target.value }))} placeholder={t("Reason to suspend")} aria-label={t("Reason to suspend {walletAddress}", { walletAddress: account.walletAddress })} />
              <button type="button" className="btn btn-bad btn-sm" disabled={working === account.id || account.id === user.id} onClick={() => banUser(account)}><Ban />{t("suspend")}</button></div>}</td>
        </tr>)}</tbody>
      </table>}
        {usersReady && users.length === 0 && <p className="p-8 text-center text-sm text-[var(--ink-3)]">{t("noAccounts")}</p>}</div>
    </>,
    bounties: <>
      <div className="ph"><div><h1 className="h1">{t("Bounties")}</h1><p className="sub">{t("Hide a bounty from the marketplace. The escrow is not touched.")}</p></div></div>
      <div className="panel tscroll">{loading ? <RowsSkeleton /> : <table className="t">
        <thead><tr><th>{t("Bounty")}</th><th>{t("Status")}</th><th>{t("Visibility")}</th><th className="r">{t("Action")}</th></tr></thead>
        <tbody>{issues.map((issue) => <tr key={issue.id}>
          <td><Link href={`/issues/${issue.id}`} className="font-medium text-[var(--ink)] hover:underline">{issue.title}</Link><p className="hint">{formatDate(issue.createdAt, locale)}</p></td>
          <td><span className="badge b-mut">{issue.status.replaceAll("_", " ").toLowerCase()}</span></td>
          <td>{issue.hidden ? <span className="badge b-prog">{t("Hidden")}</span> : <span className="hint">{t("Visible")}</span>}</td>
          <td className="r"><div className="flex justify-end gap-2">{issue.hidden
            ? <button type="button" className="btn btn-o btn-sm" disabled={working === issue.id} onClick={() => setHidden(issue, false)}><Eye />{t("Unhide")}</button>
            : <><input className="inp h-[30px] w-44 text-xs" value={hideReasons[issue.id] ?? ""} maxLength={500} onChange={(event) => setHideReasons((current) => ({ ...current, [issue.id]: event.target.value }))} placeholder={t("Reason to hide")} aria-label={t("Reason to hide {title}", { title: issue.title })} />
              <button type="button" className="btn btn-o btn-sm" disabled={working === issue.id} onClick={() => setHidden(issue, true)}><EyeOff />{t("Hide")}</button></>}</div></td>
        </tr>)}</tbody>
      </table>}
        {!loading && issues.length === 0 && <p className="p-8 text-center text-sm text-[var(--ink-3)]">{t("No tasks yet.")}</p>}</div>
    </>,
    reports: <>
      <div className="ph"><div><h1 className="h1">{t("fileReports")}</h1><p className="sub">{t("fileReportsDescription")}</p></div></div>
      <div className="panel tscroll">{reports.length === 0 ? <p className="p-8 text-center text-sm text-[var(--ink-3)]">{t("noFileReports")}</p> : <table className="t">
        <thead><tr><th>{t("File")}</th><th>{t("Reason")}</th><th>{t("Bounty")}</th><th>{t("Reporter")}</th><th>{t("Reported")}</th></tr></thead>
        <tbody>{reports.map((report) => <tr key={report.id}>
          <td><p className="break-all font-medium text-[var(--ink)]">{report.fileName ?? t("reportFile")}</p><p className="mono hint">{report.fileMime ?? "—"} · {report.fileSize != null ? `${report.fileSize.toLocaleString()} ${t("bytes")}` : "—"}</p></td>
          <td><span className="badge b-bad">{t(report.reason)}</span> <span className="hint">{t(report.status)}</span></td>
          <td>{report.issueId ? <Link href={`/issues/${report.issueId}`} className="text-[var(--link)]">{report.issueTitle || t("reportTask")}</Link> : <span className="hint">—</span>}</td>
          <td className="text-xs">{report.reporterName || t("reportMember")}<p className="mono hint">{short(report.reporterAddress)}</p></td>
          <td className="mono text-xs">{formatDate(report.createdAt, locale)}</td>
        </tr>)}</tbody>
      </table>}
        {moreReports && <div className="border-t border-[var(--line)] p-4 text-center"><button type="button" className="btn btn-o btn-sm" onClick={() => void loadReports(reports.at(-1)?.id)}>{t("loadMore")}</button></div>}</div>
    </>,
    ops: <OpsPanel ops={ops} onRefresh={() => void loadOps()} />,
  };

  return (
    <div className={`br min-h-screen ${theme === "dark" ? "dark" : ""}`}>
      <div className="wrap">
        <main className="content flex flex-col gap-5">
          <nav className="flex gap-2 overflow-x-auto md:hidden" aria-label={t("Admin sections")}>{ADMIN_LINKS.map(([key, label]) =>
            <Link key={key} href={key === "overview" ? "/admin" : `/admin?tab=${key}`} className={`btn btn-sm ${tab === key ? "btn-p" : "btn-o"}`}>{t(label)}</Link>)}</nav>
          {sections[tab]}
        </main>
      </div>
    </div>
  );
}

function Tile({ label, value, note, tone }: { label: string; value?: number | undefined; note?: string; tone?: string | undefined }) {
  const { t } = useUiPreferences();
  return <div className="tile"><div className="lab">{t(label)}</div><span className="v mono" style={tone ? { color: tone } : undefined}>{value?.toLocaleString() ?? "—"}</span>{note && <div className="d">{t(note)}</div>}</div>;
}

function Health({ ok, label, value }: { ok: boolean; label: string; value: string }) {
  const { t } = useUiPreferences();
  return <div className="hrow"><span className="flex items-center gap-2"><span className={`hdot ${ok ? "" : "warn"}`} />{t(label)}</span><span className="mono text-right text-[var(--ink-3)]">{value}</span></div>;
}

function OpsPanel({ ops, onRefresh }: { ops: OpsData | null; onRefresh: () => void }) {
  const { t, rich, locale } = useUiPreferences();
  return <>
    <div className="ph"><div><h1 className="h1">{t("Operations")}</h1><p className="sub">{t("Indexer, contract roles and on-chain mismatches for the configured escrow contract.")}</p></div>
      <button type="button" className="btn btn-o btn-sm" onClick={onRefresh}><RefreshCw />{t("Refresh")}</button></div>
    <div className="g2">
      <section className="panel"><div className="panel-h"><h2>{t("Indexer")}</h2></div><div className="panel-b">
        {(ops?.indexerStatus ?? []).map((row) => <dl key={row.contractAddress} className="kv">
          <dt>{t("Chain")}</dt><dd className="mono">{row.chainId}</dd><dt>{t("Contract")}</dt><dd className="mono">{row.contractAddress}</dd>
          <dt>{t("Last block")}</dt><dd className="mono">{row.lastScannedBlock}</dd><dt>{t("Lag")}</dt><dd className={`mono ${row.lagSeconds >= LAG_WARN_SECONDS ? "!text-[var(--warn)]" : ""}`}>{row.lagSeconds}s</dd></dl>)}
        {ops && ops.indexerStatus.length === 0 && <p className="hint">{t("No checkpoints yet.")}</p>}
      </div></section>
      <section className="panel"><div className="panel-h"><h2>{t("Contract roles")}</h2></div><div className="panel-b">
        {(ops?.contractConfig ?? []).map((cfg) => <dl key={cfg.contractAddress} className="kv">
          <dt>{t("Status")}</dt><dd>{cfg.paused ? <span className="badge b-bad">{t("Paused")}</span> : <span className="badge b-open">{t("Active")}</span>}</dd>
          <dt>{t("Owner")}</dt><dd className="mono">{cfg.owner}</dd>
          <dt>{t("Arbiter")}</dt><dd className="mono">{cfg.arbiter}{cfg.pendingArbiter ? ` (${t("pending")}: ${cfg.pendingArbiter})` : ""}</dd>
          <dt>{t("Fee recipient")}</dt><dd className="mono">{cfg.feeRecipient}{cfg.pendingFeeRecipient ? ` (${t("pending")}: ${cfg.pendingFeeRecipient})` : ""}</dd></dl>)}
        {ops && ops.contractConfig.length === 0 && <p className="hint">{t("No contract config indexed.")}</p>}
      </div></section>
      <section className="panel"><div className="panel-h"><h2>{t("Open findings")}</h2><span className="mono hint">{ops?.reconciliationFindings.length ?? 0}</span></div><div className="panel-b">
        {(ops?.reconciliationFindings ?? []).map((finding) => <div key={finding.id} className="hrow"><span className="break-all">{finding.kind}</span><span className="mono hint">{rich("block {blockNumber}", { blockNumber: finding.blockNumber })}</span></div>)}
        {ops && ops.reconciliationFindings.length === 0 && <p className="hint">{t("No open findings.")}</p>}
      </div></section>
      <section className="panel"><div className="panel-h"><h2>{t("Stuck transactions")}</h2><span className="mono hint">{ops?.stuckIntents.length ?? 0}</span></div><div className="panel-b">
        {(ops?.stuckIntents ?? []).map((intent) => <div key={intent.id} className="hrow"><span>{intent.method}</span><span className="mono hint">{intent.status} · {formatDate(intent.createdAt, locale)}</span></div>)}
        {ops && ops.stuckIntents.length === 0 && <p className="hint">{t("None older than 30 minutes.")}</p>}
      </div></section>
    </div>
  </>;
}
