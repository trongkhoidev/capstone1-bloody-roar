// apps/web/src/components/marketplace/issue-card.tsx
// Claude Design System — Bounty Card Component (.sum layout)

"use client";

import React from "react";
import Link from "next/link";
import { CATEGORY_LABELS, issueStatus, type IssueStatusKey } from "../../lib/issue-status";
import { shortenAddress } from "../../lib/utils";
import { useUiPreferences } from "@/lib/ui-preferences";

export interface IssueItem {
  id: string;
  title: string;
  description: string;
  category: string;
  status: IssueStatusKey;
  bountyAmount: number;
  token: {
    symbol: string;
    name?: string;
    logoUrl?: string | null;
  };
  requiredSkills: string[];
  difficulty?: string | null;
  timeEstimate?: string | null;
  expiresAt?: string | null;
  viewCount: number;
  clientId?: string;
  developerId?: string | null;
  applicationCount?: number;
  attachments?: Array<{ id: string; fileName: string; fileUrl: string; fileMime: string }>;
  createdAt: string;
  client: {
    id: string;
    name?: string | null;
    avatar?: string | null;
    walletAddress: string;
    reputationScore: number;
    isGithubVerified: boolean;
  };
}

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

function PostedTime({ createdAt }: { createdAt: string }) {
  const { t } = useUiPreferences();
  const [now, setNow] = React.useState(Date.now);
  const postedAt = Date.parse(createdAt);
  const elapsed = now - postedAt;
  const [unit, suffix]: [number, string] =
    elapsed < hour ? [minute, "m"] : elapsed < day ? [hour, "h"] : [day, "d"];
  const count = Math.max(0, Math.floor(elapsed / unit));
  const nextUpdate = postedAt + (count + 1) * unit;

  React.useEffect(() => {
    if (!Number.isFinite(nextUpdate)) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(day, nextUpdate - Date.now()));
    return () => clearTimeout(timer);
  }, [nextUpdate, now]);

  if (!Number.isFinite(elapsed)) return null;
  return (
    <time dateTime={createdAt} suppressHydrationWarning>
      {count === 0 ? t("just now") : t(`{count}${suffix} ago`, { count })}
    </time>
  );
}

interface IssueCardProps {
  issue: IssueItem;
  onSkillClick?: (skill: string) => void;
}

export function IssueCard({ issue, onSkillClick }: IssueCardProps) {
  const { t } = useUiPreferences();
  const description = issue.description
    .replace(/```[\s\S]*?```/g, "")
    .replace(/!?(?:\[[^\]]*\]\([^)]*\)|\[[^\]]*\])/g, "")
    .replace(/(^|\s)#{1,6}\s/g, "$1")
    .replace(/[*_`]/g, "")
    .replace(/\s+/g, " ")
    .trim();

  const status = issueStatus(issue.status);
  const cover = issue.attachments?.find((att) => att.fileMime.startsWith("image/"));

  const clientInitials = (issue.client.name || issue.client.walletAddress.slice(2, 4)).toUpperCase().slice(0, 2);

  return (
    <article
      className="sum"
      data-testid={`issue-card-${issue.id}`}
    >
      {/* -------------------------------------------------------------
          LEFT METRICS BOX (.stats — StackOverflow / Claude Design style)
          ------------------------------------------------------------- */}
      <div className="stats shrink-0">
        <div className="reward" title={t("Bounty reward")}>
          <span className="mono font-semibold">${issue.bountyAmount.toLocaleString()}</span>
          <small className="mono text-xs uppercase font-medium">{issue.token.symbol}</small>
        </div>

        <span className={`badge ${status.badge}`}>{t(status.label)}</span>

        <div className={`apps ${issue.applicationCount ? "has" : ""}`} title={t("Submitted applications")}>
          <span className="mono font-semibold">{issue.applicationCount || 0}</span>{" "}
          <span className="text-xs">{t("applications")}</span>
        </div>

        <div className="views text-xs text-[var(--ink-3)]">
          <span className="mono">{issue.viewCount}</span>{" "}{t("views")}</div>

        {issue.timeEstimate && (
          <div className="text-xs text-[var(--ink-3)] flex items-center gap-1">
            <span className="mono">{issue.timeEstimate}</span>
          </div>
        )}
      </div>

      {/* -------------------------------------------------------------
          RIGHT CONTENT (.s-title, .s-ex, .s-meta)
          ------------------------------------------------------------- */}
      <div className="flex-1 min-w-0 flex flex-col justify-between">
        <div>
          {/* Top category & tags bar */}
          <div className="s-top">
            <span>{t(CATEGORY_LABELS[issue.category] ?? issue.category)}</span>
            {issue.difficulty && (
              <>
                <span aria-hidden>·</span>
                <span className="capitalize">{t(issue.difficulty.toLowerCase())}</span>
              </>
            )}
            <span className="mono ml-auto">#{issue.id.slice(-6)}</span>
          </div>

          <h2 className="s-title">
            <Link
              href={`/issues/${issue.id}`}
              className="text-[var(--ink)] hover:text-[var(--link)] font-semibold transition-colors"
            >
              {issue.title}
            </Link>
          </h2>

          {cover && (
            // Plain img: uploads are served from this app's own origin, which next/image would reject.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={cover.fileUrl} alt={cover.fileName} loading="lazy" className="mt-2 h-32 w-full max-w-sm rounded-md border border-[var(--line)] object-cover" />
          )}

          {/* Excerpt description */}
          <p className="s-ex">
            {description}
          </p>
        </div>

        {/* Bottom meta & skills */}
        <div className="s-meta">
          {/* Skills tags */}
          <div className="tags flex gap-1.5 flex-wrap">
            {issue.requiredSkills.map((skill) => (
              <button
                key={skill}
                type="button"
                onClick={() => onSkillClick?.(skill)}
                className="tag hover:brightness-95 transition-all cursor-pointer"
              >
                {skill}
              </button>
            ))}
          </div>

          {/* Client Author Info */}
          <div className="uc flex items-center gap-2 text-xs text-[var(--ink-3)] ml-auto">
            <div className="av av1 w-6 h-6 rounded-md font-bold text-xs grid place-items-center">
              {clientInitials}
            </div>
            <span className="font-semibold text-[var(--ink-2)]">
              {issue.client.name || shortenAddress(issue.client.walletAddress)}
            </span>
            <span className="mono text-[var(--ink-2)]">
              {t("{score} rep", { score: issue.client.reputationScore })}</span>
            {issue.client.isGithubVerified && (
              <span
                title={t("Verified GitHub account")}
                className="text-[var(--ok)] text-xs font-bold"
              >
                ✓
              </span>
            )}
            <span className="text-[var(--ink-3)]">·</span>
            <PostedTime key={issue.createdAt} createdAt={issue.createdAt} />
          </div>
        </div>
      </div>
    </article>
  );
}
