"use client";

import { ExternalLink, HandCoins, PencilLine } from "lucide-react";
import { TestRunPanel } from "@/components/issues/test-run-panel";
import { FormField } from "@/components/ui/form-field";

export type Submission = { id: string; status: string; deliveryHash?: string | null; description?: string | null; pullRequestUrl?: string | null; submittedAt: string; reviewedAt?: string | null; reviewNotes?: string | null; developer: { name?: string | null; walletAddress: string } };

export function DeliveriesPanel({ issueId, submissions, requiresTests, newVersion, onOpenNewVersion, review }: {
  issueId: string;
  submissions: Submission[];
  requiresTests: boolean;
  newVersion: boolean;
  onOpenNewVersion: () => void;
  review: null | {
    isWorking: boolean;
    releaseReason: string | null;
    notes: string;
    onNotesChange: (value: string) => void;
    onRequestChanges: (submission: Submission) => void;
    onRelease: (submission: Submission) => void;
  };
}) {
  return (
    <section className="card" aria-label="Deliveries">
      <div className="card-h">
        <h2>Work Submissions</h2>
        <span className="badge b-mut" style={{ marginLeft: "auto" }}>{submissions.length} total</span>
      </div>
      <div className="card-b">
        {newVersion && (
          <div className="banner bn-warn" role="alert">
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <b>The developer submitted a new version. Review it before releasing.</b>
              <button type="button" className="btn btn-o btn-sm" onClick={onOpenNewVersion}><ExternalLink aria-hidden="true" />Open the new version</button>
            </div>
          </div>
        )}
        {submissions.length === 0 ? (
          <p style={{ color: "var(--ink-3)", margin: 0 }}>No delivery submitted yet.</p>
        ) : (
          submissions.map((sub, idx) => (
            <div key={sub.id} style={{ border: "1px solid var(--line)", borderRadius: 6, padding: 14, background: "var(--surface)", display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontWeight: 600, fontSize: "13.5px" }}>Delivery v{submissions.length - idx}</span>
                <span className="badge b-open">{sub.status.replaceAll("_", " ")}</span>
              </div>
              {sub.deliveryHash && (
                <p className="mono" style={{ margin: 0, fontSize: 12, color: "var(--ink-3)", wordBreak: "break-all" }}>
                  deliveryHash <span style={{ color: "var(--ink-2)" }}>{sub.deliveryHash}</span>
                </p>
              )}
              {sub.pullRequestUrl && (
                <div className="pr">
                  <span className="mono" style={{ fontSize: 13, color: "var(--link)", wordBreak: "break-all" }}>
                    <ExternalLink className="ico" style={{ width: 14, height: 14, display: "inline" }} /> {sub.pullRequestUrl}
                  </span>
                </div>
              )}
              {sub.description && <p style={{ margin: 0, color: "var(--ink-2)", fontSize: 13, whiteSpace: "pre-wrap" }}>{sub.description}</p>}
              {requiresTests && <>
                <TestRunPanel issueId={issueId} submissionId={sub.id} />
                <p className="mut" style={{ margin: 0, fontSize: 12 }}>Automated checks are a signal, not a guarantee.</p>
              </>}
              {sub.reviewNotes && (
                <div style={{ background: "var(--surface-2)", padding: 10, borderRadius: 6, fontSize: 12.5, color: "var(--ink-2)" }}>
                  <b>Review notes:</b> {sub.reviewNotes}
                </div>
              )}
              {review && (sub.status === "SUBMITTED" || sub.status === "UNDER_REVIEW") && (
                <div style={{ borderTop: "1px solid var(--line)", paddingTop: 10, display: "flex", flexDirection: "column", gap: 8 }}>
                  <FormField label="Review notes" hint="Shown to the developer. Be specific when requesting changes.">
                    <textarea className="inp" rows={3} maxLength={2000} value={review.notes} onChange={(e) => review.onNotesChange(e.target.value)} placeholder="e.g. Looks good, but please add a test for the zero-balance case." />
                  </FormField>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                    <button type="button" className="btn btn-o btn-sm" disabled={review.isWorking} onClick={() => review.onRequestChanges(sub)}><PencilLine aria-hidden="true" />Request changes</button>
                    <button
                      type="button"
                      className="btn btn-ok btn-sm"
                      disabled={review.isWorking || newVersion || Boolean(review.releaseReason) || !sub.deliveryHash}
                      title={review.releaseReason ?? undefined}
                      onClick={() => review.onRelease(sub)}
                    ><HandCoins aria-hidden="true" />
                      Release
                    </button>
                    {review.releaseReason && <p className="mut" style={{ fontSize: 12 }}>{review.releaseReason}</p>}
                  </div>
                  <p className="mut" style={{ margin: 0, fontSize: 12 }}>Change requests are saved on Bloody-Roar only. Nothing is sent on-chain.</p>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </section>
  );
}
