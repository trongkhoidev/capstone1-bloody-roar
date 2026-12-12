"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, ExternalLink, FileText, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { graphqlRequest } from "@/lib/graphql-client";
import { useToastState } from "@/lib/toast";
import { useUiPreferences } from "@/lib/ui-preferences";

const QUEUE = `query AdminCredentials { adminCredentials(first: 50) { id kind status title issuer evidenceUrl createdAt developerId developerName developerAddress fileName fileMime fileSha256 fileUrl } }`;
const REVIEW = `mutation ReviewCredential($id: ID!, $decision: CredentialReviewDecision!, $reason: String) { reviewCredential(id: $id, decision: $decision, reason: $reason) { id status } }`;

type PendingCredential = {
  id: string;
  kind: string;
  title: string;
  issuer: string;
  evidenceUrl?: string | null;
  createdAt: string;
  developerId: string;
  developerName?: string | null;
  developerAddress: string;
  fileName?: string | null;
  fileMime?: string | null;
  fileSha256?: string | null;
  fileUrl?: string | null;
};

export function AdminCredentials() {
  const { t } = useUiPreferences();
  const [rows, setRows] = useState<PendingCredential[] | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [working, setWorking] = useState<string | null>(null);
  const [, setError] = useToastState("error");

  useEffect(() => {
    graphqlRequest<{ adminCredentials: PendingCredential[] }>(QUEUE).then(
      ({ adminCredentials }) => setRows(adminCredentials),
      (reason) => setError(reason instanceof Error ? reason.message : "Could not load credentials."),
    );
  }, [setError]);

  const review = async (id: string, decision: "VERIFIED" | "REJECTED") => {
    setWorking(id);
    try {
      await graphqlRequest(REVIEW, { id, decision, reason: decision === "REJECTED" ? reasons[id]?.trim() ?? "" : null });
      setRows((current) => current?.filter((row) => row.id !== id) ?? null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("credentialReviewError"));
    } finally {
      setWorking(null);
    }
  };

  return (
    <section className="mt-6 overflow-hidden glass rounded-xl animate-fade-in">
      <header className="border-b border-[hsl(var(--border))] p-4 sm:p-5">
        <h2 className="font-semibold">{t("credentialReviewQueue")}</h2>
        <p className="text-xs text-[hsl(var(--foreground-muted))]">{t("credentialReviewQueueDescription")}</p>
      </header>
      <div className="divide-y divide-[hsl(var(--border))]">
        {rows?.map((row) => {
          const reason = reasons[row.id] ?? "";
          return <article key={row.id} className="space-y-2 p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-medium break-words">{row.title}</p>
                <p className="text-xs text-[hsl(var(--foreground-muted))]">{row.issuer} · <Badge variant="secondary">{row.kind}</Badge></p>
              </div>
              <Link href={`/users/${row.developerId}`} className="inline-flex shrink-0 items-center gap-1 text-xs text-[hsl(var(--ring))]">{row.developerName || row.developerAddress.slice(0, 12)} <ExternalLink className="h-3 w-3" /></Link>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
              {row.fileUrl && <a href={row.fileUrl} className="inline-flex items-center gap-1 text-[hsl(var(--ring))]"><FileText className="h-3.5 w-3.5" />{row.fileName ?? t("credentialViewFile")}</a>}
              {row.evidenceUrl && <a href={row.evidenceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[hsl(var(--ring))]">{t("credentialEvidence")} <ExternalLink className="h-3 w-3" /></a>}
            </div>
            {row.fileSha256 && <p className="mono break-all text-[10px] text-[hsl(var(--foreground-subtle))]">SHA-256 {row.fileSha256}</p>}
            <p className="mono text-[10px] text-[hsl(var(--foreground-subtle))]">{new Date(row.createdAt).toLocaleString()}</p>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" disabled={working === row.id} onClick={() => void review(row.id, "VERIFIED")}><Check />{t("credentialVerify")}</Button>
              <Input aria-label={t("credentialRejectReasonLabel")} placeholder={t("credentialRejectReasonLabel")} value={reason} maxLength={500} className="h-8 max-w-xs text-xs" onChange={(event) => setReasons((current) => ({ ...current, [row.id]: event.target.value }))} />
              <Button size="sm" variant="destructive" disabled={working === row.id || reason.trim().length < 3} onClick={() => void review(row.id, "REJECTED")}><X />{t("credentialReject")}</Button>
            </div>
          </article>;
        })}
        {rows?.length === 0 && <p className="p-8 text-center text-sm text-[hsl(var(--foreground-muted))]">{t("noPendingCredentials")}</p>}
      </div>
    </section>
  );
}
