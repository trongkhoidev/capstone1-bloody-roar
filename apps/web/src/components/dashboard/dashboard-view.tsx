"use client";

import { useToastState } from "@/lib/toast";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ChevronRight, Wallet, Layers, ClipboardList, UserCheck, Inbox, RotateCw, Compass } from "lucide-react";
import { formatTokenAmount } from "@bloody-roar/shared/money";
import { useAuthStore } from "@/lib/store/use-auth-store";
import { CATEGORY_LABELS, issueStatus } from "@/lib/issue-status";
import { AuthRequiredPanel } from "@/components/auth/auth-required-panel";
import { FirstSteps } from "@/components/guide/first-steps";
import { useUiPreferences } from "@/lib/ui-preferences";
import { claimableQueryOptions, dashboardQueryOptions, disputeRightsQueryOptions, type DisputeRights, type WorkItem } from "./dashboard-query";

type Tab = "all" | "posted" | "working" | "applications";
type Group = "you" | "waiting" | "done";
type Translate = ReturnType<typeof useUiPreferences>["t"];

const APPLICATION_STATUS: Record<string, { label: string; badge: string }> = {
  PENDING: { label: "Pending", badge: "b-prog" },
  ACCEPTED: { label: "Accepted", badge: "b-open" },
  REJECTED: { label: "Not selected", badge: "b-mut" },
  WITHDRAWN: { label: "Withdrawn", badge: "b-mut" },
};
const TABS = [["all", "All work", Layers], ["posted", "Posted", ClipboardList], ["working", "Assigned to me", UserCheck], ["applications", "Applications", Inbox]] as const;
const GROUPS = [["you", "Needs you"], ["waiting", "Waiting for others"], ["done", "Finished"]] as const;

export function workState(task: WorkItem, user: { id: string; walletAddress: string }, t: Translate, locale?: string, rights?: DisputeRights, now = Date.now()): { group: Group; text: string } {
  const client = task.clientId === user.id;
  const { escrow, reservation } = task;
  const past = (iso?: string | null) => Boolean(iso && Date.parse(iso) <= now);
  const on = (iso?: string | null) => iso ? new Date(iso).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" }) : "";
  const you = (text: string) => ({ group: "you" as const, text });
  const waiting = (text: string) => ({ group: "waiting" as const, text });

  if (task.status === "COMPLETED" || task.status === "CANCELLED") return { group: "done", text: "" };
  if (escrow?.settlementProposer && escrow.settlementProposer.toLowerCase() !== user.walletAddress.toLowerCase()) return you(t("The other side proposes to end the bounty now. Accept it or carry on."));
  if (task.status === "OPEN") {
    const pending = task.ownerApplications?.filter((application) => application.status === "PENDING").length ?? 0;
    if (past(task.expiresAt)) return you(t("The application deadline has passed. Cancel this bounty and post a new one."));
    return pending ? you(t(pending === 1 ? "{count} applicant is waiting for your choice." : "{count} applicants are waiting for your choice.", { count: pending })) : waiting(t("Waiting for applicants."));
  }
  if (task.status === "AWAITING_FUNDING") {
    if (past(reservation?.expiresAt)) return waiting(t("The deposit was not made in time. The bounty reopens shortly."));
    if (!client) return waiting(t("Waiting for the client to deposit. Do not start working yet."));
    return reservation?.status === "AWAITING_FUNDING" ? you(t("Deposit the money before {date}.", { date: on(reservation.expiresAt) })) : waiting(t("Your deposit is waiting for blockchain confirmation."));
  }
  if (task.status === "DISPUTED") {
    if (!rights) return you(t("This bounty is in dispute. Open it to see what you can do."));
    if (rights.canSubmitEvidence) return you(t("A dispute is open. Send your side."));
    if (rights.canFinalizeRuling || rights.canFinalizeArbiterTimeoutSplit) return you(t("The dispute is over. You can pay out the money now."));
    return rights.canChallengeRuling ? you(t("The arbiter has ruled. Challenge it if you disagree.")) : waiting(t("The money is frozen while the arbiter decides."));
  }
  if (!escrow) return waiting(t("The blockchain is confirming your transaction. This page updates by itself."));
  const changes = Boolean(task.viewerSubmissions?.find((submission) => submission.status === "SUBMITTED")?.reviewNotes);
  if (client) {
    if (!escrow.deliveryHash) return past(escrow.deliveryDeadline) ? you(t("Nothing was delivered by the deadline. You can take your money back.")) : waiting(t("The developer is working. Delivery is due {date}.", { date: on(escrow.deliveryDeadline) }));
    if (past(escrow.reviewDeadline)) return you(t("Your review time is over. The developer can collect the payment."));
    return you(changes ? t("You asked for changes. Release or open a dispute before {date}, or the developer can collect.", { date: on(escrow.reviewDeadline) }) : t("Review the delivery before {date}.", { date: on(escrow.reviewDeadline) }));
  }
  if (!escrow.deliveryHash) return past(escrow.deliveryDeadline) ? waiting(t("The delivery deadline has passed. The client can now take the money back.")) : you(t("Submit your work before {date}.", { date: on(escrow.deliveryDeadline) }));
  if (past(escrow.reviewDeadline)) return you(t("The client did not review in time. You can collect the payment."));
  return changes && !past(escrow.deliveryDeadline) ? you(t("The client asked for changes. Submit a new version before {due}.", { due: on(escrow.deliveryDeadline) })) : waiting(t("Waiting for the client to review until {date}.", { date: on(escrow.reviewDeadline) }));
}

export function DashboardView() {
  const user = useAuthStore((state) => state.user);
  const authStatus = useAuthStore((state) => state.status);
  const { t, locale } = useUiPreferences();
  const queryTab = useSearchParams().get("tab");
  const [tab, setTab] = useState<Tab>(queryTab === "bounties" ? "posted" : "all");
  useEffect(() => { setTab(queryTab === "bounties" ? "posted" : "all"); }, [queryTab]);
  const [, setError] = useToastState("error");

  const { data, error, isPending, refetch } = useQuery(dashboardQueryOptions(user?.id));
  const { data: claimable } = useQuery(claimableQueryOptions(user?.id));
  const inDispute = Boolean(data?.myIssues.some((task) => task.status === "DISPUTED"));
  const { data: rights, isLoading: rightsLoading } = useQuery(disputeRightsQueryOptions(user?.id, inDispute));
  const loading = isPending || rightsLoading;

  useEffect(() => {
    if (error) setError(error.message);
  }, [error, setError]);

  if (authStatus === "restoring") return <main className="wrap"><div className="content"><div className="h-32 animate-pulse rounded-lg bg-[var(--sunk)]" /></div></main>;
  if (!user) return <main className="mx-auto max-w-4xl px-4 py-16"><AuthRequiredPanel title={t("Your workspace is ready after wallet sign-in")} description={t("Connect your wallet to see the bounties you posted, the ones you work on and your applications in one place.")} actionLabel={t("Connect wallet to open My work")} /></main>;

  const stats = data ? [
    ["Posted", data.userStats.postedTasks],
    ["In progress", data.userStats.workingTasks],
    ["Completed", data.userStats.completedTasks],
    ["Applications", data.userStats.applications],
    ["Paid escrows", data.userStats.completedPayouts],
  ] as const : [];

  const tasks = (data?.myIssues ?? []).filter((task) => tab === "posted" ? task.clientId === user.id : tab === "working" ? task.developerId === user.id : tab === "all").map((task) => ({
    ...workState(task, user, t, locale, rights?.[task.id]),
    key: task.id, href: `/issues/${task.id}`, title: task.title, amount: task.bountyAmount, symbol: task.token.symbol, status: issueStatus(task.status),
    meta: `${task.clientId === user.id ? t("Posted") : t("Assigned")} · ${t(CATEGORY_LABELS[task.category] ?? task.category)} · ${t("Updated {date}", { date: new Date(task.updatedAt).toLocaleDateString(locale) })}`,
  }));
  const assigned = new Set(data?.myIssues.map((task) => task.id));
  const applications = (data?.myApplications ?? []).filter((application) => tab === "applications" || (tab === "all" && !assigned.has(application.issue.id))).map((application) => {
    const { issue } = application;
    const alive = application.status === "PENDING" && (issue.status === "OPEN" || issue.status === "AWAITING_FUNDING");
    return {
      group: alive ? "waiting" as const : "done" as const,
      text: !alive ? "" : issue.reservation ? t("The client chose you but has not deposited yet. Do not start working.") : t("Waiting for the client to choose."),
      key: application.id, href: `/issues/${issue.id}`, title: issue.title, amount: issue.bountyAmount, symbol: issue.token.symbol, status: APPLICATION_STATUS[application.status] ?? issueStatus(application.status),
      meta: t("Application · Client {name} · Applied {createdAt}", { name: issue.client.name || t("Wallet user"), createdAt: new Date(application.createdAt).toLocaleDateString(locale) }),
    };
  });
  const rows = [...tasks, ...applications];
  const newcomer = Boolean(data && !data.myIssues.length && !data.myApplications.length);
  const raw = claimable?.raw ?? 0n;

  return (
    <div className="wrap">
      <main className="content" style={{ flexBasis: "100%", display: "flex", flexDirection: "column", gap: 20 }}>
        <div className="ph">
          <div>
            <h1 className="h1">{t("dashboard")}</h1>
            <p className="sub">{t("What needs you now, what you are waiting for, and what is finished.")}</p>
          </div>
        </div>

        {raw > 0n && (
          <section className="claim">
            <div>
              <span className="lab">{t("Available to withdraw")}</span>
              <p className="mono claim-v">{formatTokenAmount(raw, 6)} <small>USDC</small></p>
              {claimable?.pending && <p className="claim-note">{t("Sending to your wallet automatically…")}</p>}
            </div>
            <Link href="/wallet" className="btn btn-p"><Wallet aria-hidden="true" />{t("Open wallet")}</Link>
          </section>
        )}

        {newcomer && <FirstSteps />}

        {!newcomer && <section className="list">
          <div className="dl-head">
            <h2>{t("Work and applications")}</h2>
            <div className="seg" role="group" aria-label={t("Filter work")}>
              {TABS.map(([key, label, Icon]) => (
                <button key={key} type="button" className={tab === key ? "on" : ""} aria-pressed={tab === key} onClick={() => setTab(key)}><Icon aria-hidden="true" />{t(label)}</button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="space-y-3 p-4">{[0, 1, 2].map((key) => <div key={key} className="h-14 animate-pulse rounded-md bg-[var(--sunk)]" />)}</div>
          ) : !data ? (
            <div role="alert" className="px-6 py-12 text-center">
              <p className="font-semibold text-[var(--ink)]">{t("Your work could not be loaded")}</p>
              <button type="button" className="btn btn-o btn-sm mt-4" onClick={() => void refetch()}><RotateCw aria-hidden="true" />{t("Try again")}</button>
            </div>
          ) : !rows.length ? (
            <div className="px-6 py-12 text-center">
              <p className="font-semibold text-[var(--ink)]">{tab === "applications" ? t("No applications yet") : t("Nothing here yet")}</p>
              <p className="mt-1 text-sm text-[var(--ink-3)]">{tab === "posted" ? t("Bounties you post show up here.") : t("Browse open bounties and send your first application.")}</p>
              <Link href={tab === "posted" ? "/issues/create" : "/marketplace"} className="btn btn-o btn-sm mt-4"><Compass aria-hidden="true" />{tab === "posted" ? t("Post a bounty") : t("Browse open bounties")}</Link>
            </div>
          ) : GROUPS.map(([group, label]) => {
            const items = rows.filter((row) => row.group === group);
            if (!items.length && group !== "you") return null;
            return (
              <details key={`${tab}:${group}`} open={group !== "done" || items.length === rows.length} data-testid={`work-${group}`}>
                <summary className="wg-h">{t(label)} <span className="mono">{items.length}</span></summary>
                {!items.length && <p className="px-[18px] pb-4 text-sm text-[var(--ink-3)]">{t("Nothing needs you right now.")}</p>}
                {items.map((row) => (
                  <Link key={row.key} href={row.href} className="drow">
                    <div className="min-w-0" style={{ flex: "1 1 260px" }}>
                      <p className="drow-t">{row.title}</p>
                      {row.text && <p className={`text-[13px] ${group === "you" ? "font-medium text-[var(--ink)]" : "text-[var(--ink-2)]"}`}>{row.text}</p>}
                      <p className="drow-m">{row.meta}</p>
                    </div>
                    <div className="drow-r">
                      <span className={`badge ${row.status.badge}`}>{t(row.status.label)}</span>
                      <span className="mono drow-a">{row.amount.toLocaleString()} <small>{row.symbol}</small></span>
                      <ChevronRight className="drow-i" aria-hidden />
                    </div>
                  </Link>
                ))}
              </details>
            );
          })}
        </section>}

        {data && !newcomer && (
          <section className="tiles" aria-label={t("Your numbers")}>
            {stats.map(([label, value]) => (
              <div key={label} className="tile">
                <span className="lab">{t(label)}</span>
                <span className="mono v">{value}</span>
              </div>
            ))}
          </section>
        )}
      </main>
    </div>
  );
}
