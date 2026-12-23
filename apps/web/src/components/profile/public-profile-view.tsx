"use client";

import Link from "next/link";
import { useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Award, BadgeCheck, BriefcaseBusiness, Check, CodeXml, Copy, Globe, MapPin, MessageSquare, Pencil, Share2 } from "lucide-react";
import { graphqlRequest } from "@/lib/graphql-client";
import { useAuthStore } from "@/lib/store/use-auth-store";
import { useUiPreferences } from "@/lib/ui-preferences";
import { APPLICATION_STATUS, issueStatus } from "@/lib/issue-status";
import { CredentialList, credentialFields, type ProfileCredential } from "./profile-credentials";
import { Avatar } from "@/components/ui/avatar";

const QUERY = `query PublicProfile($id: ID!) { user(id: $id) { id name avatar bio skills location role walletAddress createdAt reputationScore profileScore reviewCount attestationCount viewerConversationId credentials { ${credentialFields} } completedTaskCount disputesLost isGithubVerified githubUsername githubUrl linkedinUrl portfolioUrl bountyCounts { posted delivered applied completedAsClient } } }`;
const HISTORY = `query ProfileHistory($id: ID!, $tab: ProfileHistoryTab!, $after: String) { profileHistory(userId: $id, tab: $tab, first: 10, after: $after) { nextCursor rows { id date applicationStatus issue { id title status bountyAmount { formatted symbol } } } } }`;
const REVIEWS = `query ProfileReviews($id: ID!) { reviews(userId: $id, first: 5) { id rating comment createdAt client { id name walletAddress } issue { id title } } }`;

type Tab = "POSTED" | "DELIVERED" | "APPLIED";
type Counts = { posted: number; delivered: number; applied: number; completedAsClient: number };
type User = { id: string; name: string | null; avatar: string | null; bio: string | null; skills: string[]; location: string | null; role: string; walletAddress: string; createdAt: string; reputationScore: number; profileScore: number; reviewCount: number; attestationCount: number; viewerConversationId: string | null; credentials: ProfileCredential[]; completedTaskCount: number; disputesLost: number; isGithubVerified: boolean; githubUsername: string | null; githubUrl: string | null; linkedinUrl: string | null; portfolioUrl: string | null; bountyCounts: Counts };
type HistoryRow = { id: string; date: string | null; applicationStatus: string | null; issue: { id: string; title: string; status: string; bountyAmount: { formatted: string; symbol: string } } };
type Review = { id: string; rating: number; comment: string | null; createdAt: string; client: { id: string; name: string | null; walletAddress: string } | null; issue: { id: string; title: string } | null };

const short = (address: string) => `${address.slice(0, 6)}…${address.slice(-4)}`;
const monthYear = (iso: string, locale: string) => new Date(iso).toLocaleDateString(locale, { month: "short", year: "numeric" });
const day = (iso: string, locale: string) => new Date(iso).toLocaleDateString(locale, { month: "short", day: "numeric", year: "numeric" });
const linkText = (url: string) => url.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "");
const TABS: Array<{ key: Tab; label: string; count: keyof Counts; date: string; empty: string }> = [
  { key: "POSTED", label: "Posted", count: "posted", date: "Posted", empty: "Bounties this person posts will appear here." },
  { key: "DELIVERED", label: "Delivered", count: "delivered", date: "Completed", empty: "Bounties this person completes will appear here." },
  { key: "APPLIED", label: "Applied", count: "applied", date: "Applied", empty: "Bounties this person applies to will appear here." },
];

function useFlash() {
  const [on, setOn] = useState(false);
  return [on, () => { setOn(true); setTimeout(() => setOn(false), 1500); }] as const;
}

export function PublicProfileView({ userId }: { userId: string }) {
  const { t, locale = "en-US" } = useUiPreferences();
  const me = useAuthStore((s) => s.user);
  const [copied, flashCopied] = useFlash();
  const [shared, flashShared] = useFlash();
  const { data, isLoading, error } = useQuery({
    queryKey: ["public-profile", userId, me?.id ?? null],
    refetchOnMount: "always",
    queryFn: ({ signal }) => graphqlRequest<{ user: User | null }>(QUERY, { id: userId }, signal),
  });
  const u = data?.user;

  if (isLoading) return <div className="wrap py-10 text-[var(--ink-3)]">{t("Loading profile…")}</div>;
  if (error || !u) return <div className="wrap py-10 text-[var(--ink-3)]">{t("This profile does not exist.")}</div>;

  const displayName = u.name || short(u.walletAddress);
  const isClient = u.role === "CLIENT";
  const links = [
    u.githubUrl && { icon: CodeXml, label: "GitHub", href: u.githubUrl },
    u.linkedinUrl && { icon: BriefcaseBusiness, label: "LinkedIn", href: u.linkedinUrl },
    u.portfolioUrl && { icon: Globe, label: "Portfolio", href: u.portfolioUrl },
  ].filter((l): l is { icon: typeof Globe; label: string; href: string } => Boolean(l));
  const copyWallet = async () => { await navigator.clipboard.writeText(u.walletAddress); flashCopied(); };
  const share = async () => {
    const url = window.location.href;
    if (navigator.share) return navigator.share({ title: t("{name} on Bloody-Roar", { name: displayName }), url }).catch(() => undefined);
    await navigator.clipboard.writeText(url);
    flashShared();
  };

  return (
    <div className="mx-auto w-full max-w-[1320px] px-4 sm:px-6 py-6 flex flex-col gap-5">
      <nav aria-label={t("Breadcrumb")} className="text-sm text-[var(--ink-3)]">
        <Link href="/marketplace">{t("Bounties")}</Link> / <span>{t("People")}</span> / <span className="text-[var(--ink)]">{displayName}</span>
      </nav>

      <section className="card profile-hero">
        <div className="profile-cover" aria-hidden />
        <div className="flex flex-wrap items-end gap-x-6 gap-y-4 px-6 pb-6">
          <div className="-mt-14 rounded-full border-4 border-[var(--surface)] bg-[var(--surface)]"><Avatar user={u} size={112} /></div>
          <div className="min-w-0 flex-1 pt-3">
            <h1 className="flex flex-wrap items-center gap-2 text-2xl font-bold">
              <span className="break-all">{displayName}</span>
              {u.isGithubVerified && <span className="badge b-open"><BadgeCheck className="h-3.5 w-3.5" aria-hidden />{t("GitHub verified")}</span>}
              <span className="badge b-info">{isClient ? t("Client") : u.role === "ADMIN" ? t("Admin") : t("Developer")}</span>
            </h1>
            <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-[var(--ink-3)]">
              {u.location && <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" aria-hidden />{u.location}</span>}
              <span>{t("Member since {date}", { date: monthYear(u.createdAt, locale) })}</span>
              <span className="inline-flex items-center gap-1.5">
                <span className="mono text-[var(--ink)]">{short(u.walletAddress)}</span>
                <button type="button" className="ibtn !h-7 !w-7" onClick={copyWallet} aria-label={copied ? t("Wallet address copied") : t("Copy wallet address")}>
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                </button>
              </span>
            </p>
          </div>
          <div className="flex gap-2">
            <button type="button" className="btn btn-o" onClick={share}><Share2 aria-hidden />{shared ? t("Link copied") : t("Share profile")}</button>
            {me?.id === u.id
              ? <Link href="/profile" className="btn btn-p"><Pencil aria-hidden />{t("Edit profile")}</Link>
              : u.viewerConversationId && <Link href={`/messages?c=${encodeURIComponent(u.viewerConversationId)}`} className="btn btn-p"><MessageSquare aria-hidden />{t("Message")}</Link>}
          </div>
        </div>
      </section>

      <section className="tiles" aria-label={t("Reputation")}>
        <div className="tile">
          <span className="lab">{t("reviewScore")}</span>
          <span className="mono v">{u.reputationScore.toFixed(2)} <small className="text-sm text-[var(--ink-3)]">/ 5</small></span>
          <span className="text-sm text-[var(--ink-3)]">{u.reviewCount ? t(u.reviewCount === 1 ? "From 1 review" : "From {count} reviews", { count: u.reviewCount }) : t("No reviews yet")}</span>
        </div>
        <div className="tile">
          <span className="lab">{t("profileScore")}</span>
          <span className="mono v">{u.profileScore.toFixed(1)} <small className="text-sm text-[var(--ink-3)]">/ 1</small></span>
          <div className="mt-2 h-1.5 rounded-full bg-[var(--sunk)]" role="progressbar" aria-label={t("profileScore")} aria-valuemin={0} aria-valuemax={1} aria-valuenow={u.profileScore}>
            <div className="h-full rounded-full bg-[var(--brand)]" style={{ width: `${Math.max(2, Math.min(100, u.profileScore * 100))}%` }} />
          </div>
        </div>
        <div className="tile">
          <span className="lab">{t("completedTasks")}</span>
          <span className="mono v">{isClient ? u.bountyCounts.completedAsClient : u.completedTaskCount}</span>
          <span className="text-sm text-[var(--ink-3)]">{isClient ? t("As client") : t("As developer")}</span>
        </div>
        <div className="tile">
          <span className="lab">{t("disputesLost")}</span>
          <span className={`mono v ${u.disputesLost ? "!text-[var(--bad)]" : ""}`}>{u.disputesLost}</span>
          <span className="text-sm text-[var(--ink-3)]">{u.disputesLost ? t("Raised and lost") : t("Clean record")}</span>
        </div>
      </section>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-5">
          <section className="card">
            <div className="card-b !gap-4 !p-6">
              <h2 className="text-lg font-semibold">{t("About")}</h2>
              <p className={`whitespace-pre-wrap ${u.bio ? "" : "text-[var(--ink-3)]"}`}>{u.bio || t("No bio yet.")}</p>
              {u.skills.length > 0 && (
                <div className="flex flex-col gap-2">
                  <span className="lab">{t("Skills")}</span>
                  <div className="flex flex-wrap gap-2">
                    {u.skills.map((s) => <Link key={s} href={`/marketplace?skills=${encodeURIComponent(s)}`} className="rounded-full border border-[var(--line-2)] px-3 py-1 text-sm !text-[var(--ink)]">{s}</Link>)}
                  </div>
                </div>
              )}
            </div>
          </section>
          <BountyHistory userId={u.id} counts={u.bountyCounts} defaultTab={isClient ? "POSTED" : "DELIVERED"} />
          {!isClient && <Reviews userId={u.id} count={u.reviewCount} />}
        </div>

        <aside className="flex flex-col gap-5">
          <section className="card">
            <div className="card-b !p-6">
              <h2 className="text-lg font-semibold">{t("Identity & trust")}</h2>
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-3">
                <dt className="text-[var(--ink-2)]">{t("Identity")}</dt>
                <dd className="text-right font-semibold">
                  {u.isGithubVerified
                    ? u.githubUsername
                      ? <a href={`https://github.com/${encodeURIComponent(u.githubUsername)}`} target="_blank" rel="noopener noreferrer" className="!text-[var(--ok)]" aria-label={t("GitHub verified: @{name}", { name: u.githubUsername })}>{t("GitHub verified")}</a>
                      : <span className="text-[var(--ok)]">{t("GitHub verified")}</span>
                    : <span className="font-normal text-[var(--ink-3)]">{t("Not verified")}</span>}
                </dd>
                <dt className="text-[var(--ink-2)]">{t("On-chain attestations")}</dt>
                <dd className="mono text-right">{u.attestationCount}</dd>
                <dt className="text-[var(--ink-2)]">{t("Wallet")}</dt>
                <dd className="mono text-right">{short(u.walletAddress)}</dd>
                <dt className="text-[var(--ink-2)]">{t("Member since")}</dt>
                <dd className="text-right">{monthYear(u.createdAt, locale)}</dd>
              </dl>
              <p className="rounded-md bg-[var(--surface-2)] p-3 text-xs text-[var(--ink-2)]">{t("Identity is checked through GitHub sign-in. Only the result is public, never the account token.")}</p>
            </div>
          </section>

          {links.length > 0 && (
            <section className="card">
              <div className="card-b !p-6">
                <h2 className="text-lg font-semibold">{t("Links")}</h2>
                {links.map(({ icon: Icon, label, href }) => (
                  <a key={href} href={href} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 break-all" aria-label={`${label}: ${linkText(href)}`}>
                    <Icon className="h-5 w-5 shrink-0 text-[var(--ink-2)]" aria-hidden />{linkText(href)}
                  </a>
                ))}
              </div>
            </section>
          )}

          {u.credentials.length > 0 && (
            <section className="card">
              <div className="card-b !p-6">
                <h2 className="flex items-center justify-between text-lg font-semibold"><span className="inline-flex items-center gap-2"><Award className="h-5 w-5" aria-hidden />{t("credentials")}</span><span className="mono text-sm font-normal text-[var(--ink-3)]">{u.credentials.length}</span></h2>
                <CredentialList credentials={u.credentials} />
                <p className="text-xs text-[var(--ink-2)]">{t("Evidence is shown only when its owner makes it public. Title, type, issuer and status are always public.")}</p>
              </div>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}

function BountyHistory({ userId, counts, defaultTab }: { userId: string; counts: Counts; defaultTab: Tab }) {
  const { t, locale = "en-US" } = useUiPreferences();
  const [tab, setTab] = useState<Tab>(defaultTab);
  const current = TABS.find((x) => x.key === tab)!;
  const { data, isLoading, fetchNextPage, hasNextPage, isFetchingNextPage } = useInfiniteQuery({
    queryKey: ["profile-history", userId, tab],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) => graphqlRequest<{ profileHistory: { nextCursor: string | null; rows: HistoryRow[] } }>(HISTORY, { id: userId, tab, after: pageParam }, signal).then((r) => r.profileHistory),
    getNextPageParam: (last) => last.nextCursor,
  });
  const rows = data?.pages.flatMap((p) => p.rows) ?? [];

  return (
    <section className="card">
      <div className="card-b !gap-4 !p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">{t("Bounty history")}</h2>
          <div className="seg" role="tablist" aria-label={t("Bounty history")}>
            {TABS.map((x) => (
              <button key={x.key} type="button" role="tab" aria-selected={tab === x.key} className={tab === x.key ? "on" : ""} onClick={() => setTab(x.key)}>
                {t(x.label)} <span className="mono text-[var(--ink-3)]">{counts[x.count]}</span>
              </button>
            ))}
          </div>
        </div>
        {isLoading ? <p className="text-[var(--ink-3)]">{t("Loading…")}</p> : rows.length === 0 ? (
          <div className="profile-empty">
            <p className="font-semibold text-[var(--ink)]">{t("No public bounties yet")}</p>
            <p className="mt-1 text-sm">{t(current.empty)}</p>
          </div>
        ) : (
          <ul className="divide-y divide-[var(--line)] rounded-lg border border-[var(--line)]">
            {rows.map((row) => {
              const pill = row.applicationStatus ? APPLICATION_STATUS[row.applicationStatus] ?? issueStatus(row.applicationStatus) : issueStatus(row.issue.status);
              return (
                <li key={row.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <Link href={`/issues/${row.issue.id}`} className="block truncate font-semibold !text-[var(--ink)] hover:!text-[var(--link)]">{row.issue.title}</Link>
                    {row.date && <span className="text-xs text-[var(--ink-3)]">{t(current.date)} {day(row.date, locale)}</span>}
                  </div>
                  <span className="mono font-semibold text-[var(--gold)]">{row.issue.bountyAmount.formatted} <small>{row.issue.bountyAmount.symbol}</small></span>
                  <span className={`badge ${pill.badge}`}>{t(pill.label)}</span>
                </li>
              );
            })}
          </ul>
        )}
        {hasNextPage && <button type="button" className="btn btn-o self-start" disabled={isFetchingNextPage} onClick={() => fetchNextPage()}>{isFetchingNextPage ? t("Loading…") : t("Show more")}</button>}
      </div>
    </section>
  );
}

function Reviews({ userId, count }: { userId: string; count: number }) {
  const { t, locale = "en-US" } = useUiPreferences();
  const { data, isLoading } = useQuery({
    queryKey: ["profile-reviews", userId],
    queryFn: ({ signal }) => graphqlRequest<{ reviews: Review[] }>(REVIEWS, { id: userId }, signal),
  });
  const reviews = data?.reviews ?? [];

  return (
    <section className="card">
      <div className="card-b !gap-4 !p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">{t("Reviews")}</h2>
          <span className="mono text-sm text-[var(--ink-3)]">{t(count === 1 ? "1 review" : "{count} reviews", { count })}</span>
        </div>
        {isLoading ? <p className="text-[var(--ink-3)]">{t("Loading…")}</p> : reviews.length === 0 ? (
          <div className="profile-empty">
            <p className="font-semibold text-[var(--ink)]">{t("No reviews yet")}</p>
            <p className="mt-1 text-sm">{t("Reviews appear after a bounty is completed.")}</p>
          </div>
        ) : (
          <ul className="divide-y divide-[var(--line)] rounded-lg border border-[var(--line)]">
            {reviews.map((r) => (
              <li key={r.id} className="flex flex-col gap-1 px-4 py-3">
                <span className="tracking-widest text-[var(--gold)]" aria-label={t("{rating} out of 5", { rating: r.rating })}>{"★".repeat(r.rating)}<span className="text-[var(--line-2)]">{"★".repeat(5 - r.rating)}</span></span>
                {r.comment && <p className="whitespace-pre-wrap">{r.comment}</p>}
                <span className="text-xs text-[var(--ink-3)]">
                  {r.client && <Link href={`/users/${r.client.id}`}>{r.client.name || short(r.client.walletAddress)}</Link>}
                  {r.issue && <> · <Link href={`/issues/${r.issue.id}`}>{r.issue.title}</Link></>}
                  {" · "}{day(r.createdAt, locale)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
