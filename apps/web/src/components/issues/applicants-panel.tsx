"use client";

import Link from "next/link";
import { MessageSquare, ShieldCheck, UserCheck, UserX, X } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import type { IssueItem } from "@/components/marketplace/issue-card";
import { useUiPreferences } from "@/lib/ui-preferences";

export type Application = { id: string; status: string; message?: string | null; createdAt: string; reuseOfIssueId?: string | null; developer: IssueItem["client"] & { skills?: string[]; disputesLost?: number } };

export function ApplicantsPanel({ notice, applications, issueOpen, canSelect, selectBlocked, isWorking, deliveryDeadline, onDeadlineChange, onCancelReservation, onMessage, onSelect, onReject, bounty, reusePrice, reuseDeposit, symbol }: {
  notice?: React.ReactNode;
  applications: Application[];
  issueOpen: boolean;
  canSelect: boolean;
  selectBlocked?: boolean;
  isWorking: boolean;
  deliveryDeadline: string;
  onDeadlineChange: (value: string) => void;
  onCancelReservation?: (() => void) | null;
  onMessage: (applicationId: string) => void;
  onSelect: (applicationId: string) => void;
  onReject: (applicationId: string) => void;
  bounty: number;
  reusePrice: string;
  reuseDeposit: string;
  symbol: string;
}) {
  const { t, rich } = useUiPreferences();
  return (
    <section id="applicants" tabIndex={-1} className="card scroll-mt-20" aria-label={t("Applicants")}>
      <div className="card-h">
        <h2>{t("Review Applicants")}</h2>
        <span className="badge b-open" style={{ marginLeft: "auto" }}>
          {rich("{count} pending", { count: applications.filter((a) => a.status === "PENDING").length })}</span>
      </div>
      <div className="card-b">
        {notice}
        {issueOpen && (
          <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12, fontWeight: 600, color: "var(--ink-2)", marginBottom: 14 }}>{t("Delivery deadline")}<input
              type="date"
              className="inp"
              style={{ height: 36, fontSize: 13, width: "100%" }}
              value={deliveryDeadline}
              min={new Date().toISOString().slice(0, 10)}
              onChange={(e) => onDeadlineChange(e.target.value)}
            />
          </label>
        )}
        {onCancelReservation && (
          <button type="button" className="btn btn-o btn-sm" style={{ marginBottom: 12 }} disabled={isWorking} onClick={onCancelReservation}><X aria-hidden="true" />{t("Cancel reservation")}</button>
        )}
        {applications.map((app) => {
          const selectable = app.status === "PENDING" && issueOpen && canSelect;
          const wide = { width: "100%", justifyContent: "center" } as const;
          return (
            <div key={app.id} style={{ display: "flex", flexDirection: "column", gap: 12, padding: 14, border: "1px solid var(--line)", borderRadius: 10, background: "var(--surface-2)", marginBottom: 10 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                <Avatar user={app.developer} size={36} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                    <Link href={`/users/${app.developer.id}`} className="hover:underline" style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}><b>{app.developer.name || app.developer.walletAddress.slice(0, 10)}</b></Link>
                    {app.developer.isGithubVerified && <ShieldCheck className="ico" aria-label={t("GitHub verified")} style={{ color: "var(--ok)", width: 15, height: 15, flexShrink: 0 }} />}
                  </div>
                  <span className="mono" style={{ fontSize: 12, color: "var(--ink-3)" }}>
                    {rich("{reputationScore} rep", { reputationScore: app.developer.reputationScore })}{!!app.developer.disputesLost && ` · ${t(app.developer.disputesLost === 1 ? "1 dispute lost" : "{count} disputes lost", { count: app.developer.disputesLost })}`}
                  </span>
                </div>
                {app.status === "REJECTED" && <span className="badge b-closed" style={{ fontSize: 11 }}>{t("Rejected")}</span>}
                {app.status === "WITHDRAWN" && <span className="badge b-closed" style={{ fontSize: 11 }}>{t("Withdrawn")}</span>}
              </div>
              <p style={{ margin: 0, padding: "8px 10px", fontSize: 13, lineHeight: 1.5, color: app.message ? "var(--ink-2)" : "var(--ink-3)", background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 8, overflowWrap: "anywhere" }}>
                {app.message || t("No cover letter provided.")}
              </p>
              {app.reuseOfIssueId && (
                <p data-testid="reuse-price" style={{ margin: 0, fontSize: 12, color: "var(--ink-2)" }}>{t("Reuses their fix of")}{" "}<Link href={`/issues/${app.reuseOfIssueId}`}>{t("a similar issue")}</Link>{t(". Bounty")}{" "}
                  <b className="mono">{bounty} {symbol}</b>{t(", reuse price")}{" "}
                  <b className="mono">{reusePrice} {symbol}</b>{t(", you deposit")}{" "}
                  <b className="mono">{reuseDeposit} {symbol}</b>{" "}{t("with the fee.")}</p>
              )}
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {selectable && !selectBlocked && (
                  <button type="button" className="btn btn-p btn-sm" style={wide} disabled={isWorking} onClick={() => onSelect(app.id)}><UserCheck aria-hidden="true" />{t("Select developer")}</button>
                )}
                <div style={{ display: "grid", gridTemplateColumns: selectable ? "1fr 1fr" : "1fr", gap: 8 }}>
                  <Button type="button" variant="outline" size="sm" className="w-full" onClick={() => onMessage(app.id)}><MessageSquare />{t("Message")}</Button>
                  {selectable && (
                    <button type="button" className="btn btn-o btn-sm" style={{ ...wide, color: "var(--bad)", borderColor: "var(--bad)" }} disabled={isWorking} onClick={() => onReject(app.id)}><UserX aria-hidden="true" />{t("Reject")}</button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
