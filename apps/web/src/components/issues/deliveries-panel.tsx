"use client";

import { useEffect, useState } from "react";
import { ExternalLink, FileText, HandCoins, PencilLine } from "lucide-react";
import { formatFileSize } from "@bloody-roar/shared/utils";
import { TestRunPanel } from "@/components/issues/test-run-panel";
import { AcceptanceReport } from "@/components/issues/acceptance-report";
import { FormField } from "@/components/ui/form-field";
import { graphqlRequest } from "@/lib/graphql-client";

export type Submission = { id: string; status: string; onChain: boolean; deliveryHash?: string | null; description?: string | null; pullRequestUrl?: string | null; submittedAt: string; reviewedAt?: string | null; reviewNotes?: string | null; files?: Array<{ name: string; size: number; sha256: string; url: string }>; developer: { name?: string | null; walletAddress: string } };

type Criterion = { id: string; title: string; bddThen: string | null; isApproved: boolean };

function ReviewChecklist({ issueId }: { issueId: string }) {
  const [criteria, setCriteria] = useState<Criterion[]>([]);
  const [checked, setChecked] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    let active = true;
    void graphqlRequest<{ testCases: Criterion[] }>(`query ReviewCriteria($issueId: String!) { testCases(issueId: $issueId) { id title bddThen isApproved } }`, { issueId })
      .then((result) => { if (active) setCriteria(result.testCases.filter((item) => item.isApproved)); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [issueId]);
  if (!criteria.length) return null;
  const toggle = (id: string) => setChecked((current) => {
    const next = new Set(current);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  return (
    <fieldset aria-label="Acceptance criteria checklist" style={{ margin: 0, padding: 10, border: "1px solid var(--line)", borderRadius: 6, display: "flex", flexDirection: "column", gap: 6 }}>
      <legend style={{ fontSize: 12.5, fontWeight: 600, padding: "0 4px" }}>Check each criterion before releasing · <span className="mono">{checked.size}</span> of <span className="mono">{criteria.length}</span> checked</legend>
      {criteria.map((item) => (
        <label key={item.id} style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 13 }}>
          <input type="checkbox" checked={checked.has(item.id)} onChange={() => toggle(item.id)} style={{ marginTop: 3 }} />
          <span>{item.title}{item.bddThen && <span className="mut"> · {item.bddThen}</span>}</span>
        </label>
      ))}
      <p className="mut" style={{ margin: 0, fontSize: 12 }}>For your own review only. It does not block Release.</p>
    </fieldset>
  );
}

const RUN_COMMANDS: Record<string, string[]> = {
  VITEST: ["npm install", "npx vitest run"],
  PYTEST: ["pip install -r requirements.txt pytest", "python -m pytest"],
};

function PatchHelp({ issueId, fileName }: { issueId: string; fileName: string }) {
  const [source, setSource] = useState<{ framework: string | null; downloadUrl: string | null } | null>(null);
  useEffect(() => {
    let active = true;
    void graphqlRequest<{ issueSource: typeof source }>(`query PatchSource($id: ID!) { issueSource(issueId: $id) { framework downloadUrl } }`, { id: issueId })
      .then((result) => { if (active) setSource(result.issueSource); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [issueId]);
  const commands = ["git init", "git add -A", "git commit -m base", `git apply --check ${fileName}`, `git apply ${fileName}`, ...(source?.framework ? RUN_COMMANDS[source.framework] ?? [] : [])];
  return (
    <details aria-label="How to try this patch" style={{ fontSize: 12.5 }}>
      <summary className="cursor-pointer" style={{ color: "var(--ink-2)" }}>How to try this patch</summary>
      <ol style={{ margin: "8px 0 0", paddingLeft: 18, display: "flex", flexDirection: "column", gap: 6 }}>
        <li>{source?.downloadUrl ? <a href={source.downloadUrl} style={{ color: "var(--link)" }}>Download source snapshot</a> : "Take the bounty's source code"} and unzip it into a new folder. Put <span className="mono">{fileName}</span> in that folder.</li>
        <li>Open a terminal in that folder and run:
          <pre className="mono" style={{ margin: "6px 0 0", padding: 8, background: "var(--surface-2)", borderRadius: 6, whiteSpace: "pre-wrap" }}>{commands.join("\n")}</pre>
        </li>
        <li>No output from <span className="mono">git apply --check</span> means the patch fits. Run <span className="mono">git checkout .</span> to return to the original code.</li>
      </ol>
    </details>
  );
}

const isPatch = (name: string) => /\.(patch|diff)$/i.test(name);

export function DeliveriesPanel({ issueId, submissions, requiresTests, newVersion, onOpenNewVersion, review }: {
  issueId: string;
  submissions: Submission[];
  requiresTests: boolean;
  newVersion: boolean;
  onOpenNewVersion: () => void;
  review: null | {
    isWorking: boolean;
    reviewDeadline: string | null;
    reviewClosesAt?: number | null;
    reviewClosedReason?: string | null;
    requestChangesClosed?: boolean;
    releaseReason: string | null;
    notes: string;
    onNotesChange: (value: string) => void;
    onRequestChanges: (submission: Submission) => void;
    onRelease: (submission: Submission) => void;
  };
}) {
  const isTestDraft = (sub: Submission) => !sub.onChain && (sub.status === "DRAFT" || sub.status === "SUPERSEDED");
  const deliveries = submissions.filter((sub) => !isTestDraft(sub));
  const testDrafts = submissions.filter(isTestDraft);
  const deadline = review?.reviewDeadline ? review.reviewClosesAt ?? Date.parse(review.reviewDeadline) : null;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (deadline === null || deadline <= Date.now()) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(deadline - Date.now() + 1, 2 ** 31 - 1));
    return () => clearTimeout(timer);
  }, [deadline, now]);
  const reviewClosed = deadline !== null && deadline <= now;
  const renderSubmission = (sub: Submission, version?: number) => (
            <div key={sub.id} style={{ border: "1px solid var(--line)", borderRadius: 6, padding: 14, background: "var(--surface)", display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontWeight: 600, fontSize: "13.5px" }}>{version === undefined ? "Test draft" : <>Delivery v<span className="mono">{version}</span></>}</span>
                <span className={version === undefined ? "badge b-mut" : "badge b-open"}>{sub.status.replaceAll("_", " ")}</span>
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
              {sub.files && sub.files.length > 0 && (
                <ul aria-label="Delivered files" style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 6 }}>
                  {sub.files.map((file) => (
                    <li key={file.url} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13 }}>
                      <FileText className="ico" aria-hidden="true" style={{ width: 14, height: 14 }} />
                      <a href={file.url} download={file.name} style={{ color: "var(--link)", wordBreak: "break-all" }}>{file.name}</a>
                      <span className="mut">{formatFileSize(file.size)}</span>
                      <span className="mono mut" style={{ fontSize: 11 }} title={`sha256 ${file.sha256}`}>{file.sha256.slice(0, 12)}…</span>
                    </li>
                  ))}
                </ul>
              )}
              {sub.files?.filter((file) => isPatch(file.name)).slice(0, 1).map((file) => <PatchHelp key={file.url} issueId={issueId} fileName={file.name} />)}
              {requiresTests && <>
                <TestRunPanel issueId={issueId} submissionId={sub.id} />
                <AcceptanceReport submissionId={sub.id} />
                <p className="mut" style={{ margin: 0, fontSize: 12 }}>Automated checks are a signal, not a guarantee.</p>
              </>}
              {sub.reviewNotes && (
                <div style={{ background: "var(--surface-2)", padding: 10, borderRadius: 6, fontSize: 12.5, color: "var(--ink-2)" }}>
                  <b>Review notes:</b> {sub.reviewNotes}
                </div>
              )}
              {review && (sub.status === "SUBMITTED" || sub.status === "UNDER_REVIEW") && (
                <div style={{ borderTop: "1px solid var(--line)", paddingTop: 10, display: "flex", flexDirection: "column", gap: 8 }}>
                  {!requiresTests && <ReviewChecklist issueId={issueId} />}
                  <FormField label="Review notes" hint="Shown to the developer. Be specific when requesting changes.">
                    <textarea className="inp" rows={3} maxLength={2000} value={review.notes} onChange={(e) => review.onNotesChange(e.target.value)} placeholder="e.g. Looks good, but please add a test for the zero-balance case." />
                  </FormField>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                    <button type="button" className="btn btn-o btn-sm" disabled={review.isWorking || reviewClosed || Boolean(review.requestChangesClosed)} onClick={() => review.onRequestChanges(sub)}><PencilLine aria-hidden="true" />Request changes</button>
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
                  {reviewClosed
                    ? <p className="mut" style={{ margin: 0, fontSize: 12 }}>{review.reviewClosedReason ?? "The review window has closed. Request changes no longer applies."}</p>
                    : <p role="note" style={{ margin: 0, fontSize: 12, color: "var(--warn)" }}>Requesting changes does not stop the review timer. To hold payment, open a Dispute before {review.reviewDeadline ? new Date(review.reviewDeadline).toLocaleString() : "the review deadline"}.</p>}
                </div>
              )}
            </div>
  );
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
          <>
            {deliveries.map((sub, idx) => renderSubmission(sub, deliveries.length - idx))}
            {testDrafts.length > 0 && <details>
              <summary className="cursor-pointer text-sm text-[var(--ink-2)]">Earlier test drafts (<span className="mono">{testDrafts.length}</span>)</summary>
              <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 10 }}>{testDrafts.map((sub) => renderSubmission(sub))}</div>
            </details>}
          </>
        )}
      </div>
    </section>
  );
}
