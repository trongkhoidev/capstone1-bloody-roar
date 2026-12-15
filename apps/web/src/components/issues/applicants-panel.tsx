"use client";

import Link from "next/link";
import { MessageSquare, ShieldCheck, UserCheck, UserX, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { IssueItem } from "@/components/marketplace/issue-card";

export type Application = { id: string; status: string; message?: string | null; createdAt: string; reuseOfIssueId?: string | null; developer: IssueItem["client"] & { skills?: string[]; disputesLost?: number } };

export function ApplicantsPanel({ notice, applications, issueOpen, canSelect, isWorking, deliveryDeadline, onDeadlineChange, onCancelReservation, onMessage, onSelect, onReject, bounty, reusePrice, reuseDeposit, symbol }: {
  notice?: React.ReactNode;
  applications: Application[];
  issueOpen: boolean;
  canSelect: boolean;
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
  return (
    <section className="card" aria-label="Applicants">
      <div className="card-h">
        <h2>Review Applicants</h2>
        <span className="badge b-open" style={{ marginLeft: "auto" }}>
          {applications.filter((a) => a.status === "PENDING").length} pending
        </span>
      </div>
      <div className="card-b">
        {notice}
        {issueOpen && (
          <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 12, marginBottom: 12, flexWrap: "wrap" }}>
            Delivery deadline
            <input
              type="date"
              className="inp"
              style={{ height: 32, fontSize: 12 }}
              value={deliveryDeadline}
              min={new Date().toISOString().slice(0, 10)}
              onChange={(e) => onDeadlineChange(e.target.value)}
            />
          </label>
        )}
        {onCancelReservation && (
          <button type="button" className="btn btn-o btn-sm" style={{ marginBottom: 12 }} disabled={isWorking} onClick={onCancelReservation}><X aria-hidden="true" />
            Cancel reservation
          </button>
        )}
        {applications.map((app) => (
          <div
            key={app.id}
            style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "12px 14px", border: "1px solid var(--line)", borderRadius: 6, background: "var(--surface-2)", alignItems: "center", flexWrap: "wrap" }}
          >
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                <Link href={`/users/${app.developer.id}`} className="hover:underline"><b>{app.developer.name || app.developer.walletAddress.slice(0, 10)}</b></Link>
                {app.developer.isGithubVerified && <ShieldCheck className="ico" style={{ color: "var(--ok)", width: 15, height: 15 }} />}
                <span className="mono" style={{ fontSize: 12, color: "var(--ink-3)" }}>
                  {app.developer.reputationScore} rep
                  {!!app.developer.disputesLost && ` · ${app.developer.disputesLost} dispute${app.developer.disputesLost === 1 ? "" : "s"} lost`}
                </span>
                {app.status === "REJECTED" && <span className="badge b-closed" style={{ fontSize: 11 }}>Rejected</span>}
                {app.status === "WITHDRAWN" && <span className="badge b-closed" style={{ fontSize: 11 }}>Withdrawn</span>}
              </div>
              <p style={{ margin: "4px 0 0 0", fontSize: 13, color: "var(--ink-2)" }}>
                {app.message || "No cover letter provided."}
              </p>
              {app.reuseOfIssueId && (
                <p data-testid="reuse-price" style={{ margin: "4px 0 0 0", fontSize: 12, color: "var(--ink-2)" }}>
                  Reuses their fix of <Link href={`/issues/${app.reuseOfIssueId}`}>a similar issue</Link>. Bounty{" "}
                  <b className="mono">{bounty} {symbol}</b>, reuse price{" "}
                  <b className="mono">{reusePrice} {symbol}</b>, you deposit{" "}
                  <b className="mono">{reuseDeposit} {symbol}</b> with the fee.
                </p>
              )}
            </div>
            <Button type="button" variant="outline" size="sm" onClick={() => onMessage(app.id)}><MessageSquare />Message</Button>
            {app.status === "PENDING" && issueOpen && canSelect && (
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <button type="button" className="btn btn-p btn-sm" disabled={isWorking} onClick={() => onSelect(app.id)}><UserCheck aria-hidden="true" />
                  Select developer
                </button>
                <button
                  type="button"
                  className="btn btn-o btn-sm"
                  style={{ color: "var(--bad)", borderColor: "var(--bad)" }}
                  disabled={isWorking}
                  onClick={() => onReject(app.id)}
                ><UserX aria-hidden="true" />
                  Reject
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
