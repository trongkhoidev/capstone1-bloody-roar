"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { BadgeCheck, ExternalLink, MapPin, Pencil } from "lucide-react";
import { graphqlRequest } from "@/lib/graphql-client";
import { useAuthStore } from "@/lib/store/use-auth-store";
import { useUiPreferences } from "@/lib/ui-preferences";
import { CredentialList, credentialFields, type ProfileCredential } from "./profile-credentials";
import { Avatar } from "@/components/ui/avatar";

const QUERY = `query PublicProfile($id: ID!) { user(id: $id) { id name avatar bio skills location role walletAddress reputationScore profileScore credentials { ${credentialFields} } completedTaskCount disputesLost isGithubVerified githubUsername githubUrl linkedinUrl portfolioUrl } }`;
type User = { id: string; name: string | null; avatar: string | null; bio: string | null; skills: string[]; location: string | null; role: string; walletAddress: string; reputationScore: number; profileScore: number; credentials: ProfileCredential[]; completedTaskCount: number; disputesLost: number; isGithubVerified: boolean; githubUsername: string | null; githubUrl: string | null; linkedinUrl: string | null; portfolioUrl: string | null };

export function PublicProfileView({ userId }: { userId: string }) {
  const { t } = useUiPreferences();
  const me = useAuthStore((s) => s.user);
  const { data, isLoading, error } = useQuery({
    queryKey: ["public-profile", userId],
    refetchOnMount: "always",
    queryFn: ({ signal }) => graphqlRequest<{ user: User | null }>(QUERY, { id: userId }, signal),
  });
  const u = data?.user;

  if (isLoading) return <div className="wrap py-10 text-[var(--ink-3)]">{t("Loading profile…")}</div>;
  if (error || !u) return <div className="wrap py-10 text-[var(--ink-3)]">{t("This profile does not exist.")}</div>;

  const links = [
    u.githubUrl && { label: u.githubUsername ? `@${u.githubUsername}` : "GitHub", href: u.githubUrl },
    u.linkedinUrl && { label: "LinkedIn", href: u.linkedinUrl },
    u.portfolioUrl && { label: "Portfolio", href: u.portfolioUrl },
  ].filter((l): l is { label: string; href: string } => Boolean(l));

  return (
    <div className="wrap py-8 max-w-3xl mx-auto">
      <div className="card p-6 flex flex-col gap-5">
        <div className="flex items-start gap-4">
          <Avatar user={u} size={72} />
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-bold flex items-center gap-2">
              {u.name || `${u.walletAddress.slice(0, 6)}…${u.walletAddress.slice(-4)}`}
              {u.isGithubVerified && (u.githubUsername
                ? <a href={`https://github.com/${encodeURIComponent(u.githubUsername)}`} target="_blank" rel="noopener noreferrer" aria-label={t("GitHub verified: @{githubUsername}", { githubUsername: u.githubUsername })}><BadgeCheck className="w-5 h-5 text-[var(--brand)]" aria-hidden /></a>
                : <BadgeCheck className="w-5 h-5 text-[var(--brand)]" aria-label={t("GitHub verified")} />)}
            </h1>
            <p className="text-sm text-[var(--ink-3)] flex flex-wrap items-center gap-x-3 gap-y-1 mt-1">
              <span className="badge b-info">{u.role === "CLIENT" ? t("Client") : u.role === "ADMIN" ? t("Admin") : t("Developer")}</span>
              {u.location && <span className="inline-flex items-center gap-1"><MapPin className="w-3.5 h-3.5" />{u.location}</span>}
            </p>
          </div>
          {me?.id === u.id && <Link href="/profile" className="btn btn-sm"><Pencil aria-hidden="true" />{t("Edit profile")}</Link>}
        </div>

        <div className="tiles">
          <div className="tile"><span className="lab">{t("reviewScore")}</span><span className="mono v">{u.reputationScore.toFixed(2)} / 5</span></div>
          <div className="tile"><span className="lab">{t("profileScore")}</span><span className="mono v">{u.profileScore.toFixed(1)} / 1</span></div>
          <div className="tile"><span className="lab">{t("completedTasks")}</span><span className="mono v">{u.completedTaskCount}</span></div>
          <div className="tile"><span className="lab">{t("disputesLost")}</span><span className="mono v">{u.disputesLost}</span></div>
        </div>

        {u.credentials.length > 0 && <section>
          <h2 className="text-sm font-semibold">{t("credentials")}</h2>
          <CredentialList credentials={u.credentials} />
        </section>}
        {u.bio && <p className="text-sm whitespace-pre-wrap">{u.bio}</p>}
        {u.skills.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {u.skills.map((s) => <Link key={s} href={`/marketplace?skills=${encodeURIComponent(s)}`} className="gs-tag text-xs">{s}</Link>)}
          </div>
        )}
        {links.length > 0 && (
          <div className="flex flex-wrap gap-3 text-sm">
            {links.map((l) => <a key={l.href} href={l.href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[var(--link)]">{l.label}<ExternalLink className="w-3 h-3" /></a>)}
          </div>
        )}
      </div>
    </div>
  );
}
