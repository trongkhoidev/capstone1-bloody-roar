"use client";

import { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { AlertTriangle, BookOpen, Download, ExternalLink, FileText, HandCoins, MessageSquareReply, PencilLine, X } from "lucide-react";
import { formatFileSize } from "@bloody-roar/shared/utils";
import { TestRunPanel } from "@/components/issues/test-run-panel";
import { AcceptanceReport } from "@/components/issues/acceptance-report";
import { FormField } from "@/components/ui/form-field";
import { graphqlRequest } from "@/lib/graphql-client";

export const isPatchFile = (name: string) => /\.(patch|diff)$/i.test(name);

export type Submission = { id: string; status: string; onChain: boolean; deliveryHash?: string | null; description?: string | null; pullRequestUrl?: string | null; submittedAt: string; reviewedAt?: string | null; reviewNotes?: string | null; changesRequested?: boolean; files?: Array<{ name: string; size: number; sha256: string; url: string }>; developer: { name?: string | null; walletAddress: string } };

type Criterion = { id: string; title: string; given: string | null; when: string | null; bddThen: string | null; isApproved: boolean };

function ReviewChecklist({ issueId, checked, onToggle }: { issueId: string; checked: Set<string>; onToggle: (id: string) => void }) {
  const [criteria, setCriteria] = useState<Criterion[] | "loading" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    void graphqlRequest<{ testCases: Criterion[] }>(`query ReviewCriteria($issueId: String!) { testCases(issueId: $issueId) { id title given when bddThen isApproved } }`, { issueId })
      .then((result) => { if (active) setCriteria(result.testCases.filter((item) => item.isApproved)); })
      .catch(() => { if (active) setCriteria("failed"); });
    return () => { active = false; };
  }, [issueId, attempt]);
  if (criteria === "loading") return null;
  if (criteria === "failed") return (
    <div className="flex flex-wrap items-center gap-2">
      <p role="alert" className="m-0 text-xs text-[var(--bad)]">Could not load the criteria.</p>
      <button type="button" className="btn btn-o btn-sm" onClick={() => { setCriteria("loading"); setAttempt((current) => current + 1); }}>Retry</button>
    </div>
  );
  if (!criteria.length) return null;
  const count = criteria.filter((item) => checked.has(item.id)).length;
  return (
    <fieldset aria-label="Acceptance criteria checklist" style={{ margin: 0, padding: 10, border: "1px solid var(--line)", borderRadius: 6, display: "flex", flexDirection: "column", gap: 6 }}>
      <legend style={{ fontSize: 12.5, fontWeight: 600, padding: "0 4px" }}>Check each criterion before releasing · <span className="mono">{count}</span> of <span className="mono">{criteria.length}</span> checked</legend>
      {criteria.map((item) => (
        <label key={item.id} style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 13 }}>
          <input type="checkbox" checked={checked.has(item.id)} onChange={() => onToggle(item.id)} style={{ marginTop: 3 }} />
          <span style={{ display: "flex", flexDirection: "column", minWidth: 0, overflowWrap: "anywhere" }}>
            {item.title}
            {item.given && <span className="mut"><strong>Given</strong> {item.given}</span>}
            {item.when && <span className="mut"><strong>When</strong> {item.when}</span>}
            {item.bddThen && <span className="mut"><strong>Then</strong> {item.bddThen}</span>}
          </span>
        </label>
      ))}
      <p className="mut" style={{ margin: 0, fontSize: 12 }}>Your selections carry over to the Release dialog. All approved criteria must be checked before confirming payment.</p>
    </fieldset>
  );
}

const commandStyle = "mono block select-all break-all rounded-lg bg-[var(--sunk)] px-3 py-2 text-[13px]";

function PatchHelp({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Dialog.Root>
      <Dialog.Trigger type="button" className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-[var(--link)] hover:underline">
        <BookOpen size={14} aria-hidden="true" />{title}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[100] bg-black/60" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-[101] max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 space-y-4 overflow-auto rounded-xl bg-[var(--surface)] p-5 text-sm text-[var(--ink)] shadow-xl">
          <div className="flex items-center justify-between gap-3">
            <Dialog.Title className="text-lg font-semibold">{title}</Dialog.Title>
            <Dialog.Close type="button" aria-label="Close" className="rounded-md p-2 hover:bg-[var(--surface-2)]"><X size={18} /></Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function CreatePatchInstructions() {
  return (
    <PatchHelp title="How to create a patch">
      <Dialog.Description className="text-[var(--ink-2)]">
        A patch records the changes between the original source and your fix. A .patch or .diff file lets the client and automated tests apply those changes to the same starting version.
      </Dialog.Description>
      <div className="space-y-2">
        <h3 className="font-semibold">1. Start from the original source</h3>
        <p>Open a terminal in the project root (Git Bash on Windows). In a Git repo, start at the exact commit the client provided.</p>
        <details className="space-y-2">
          <summary className="cursor-pointer font-medium text-[var(--link)]">Starting from a ZIP?</summary>
          <p>Extract a fresh copy and run these commands before editing. If you already edited the source, copy your changes into this folder after the commit and repeat any deletions.</p>
          <code className={commandStyle}>git init</code>
          <code className={commandStyle}>git add .</code>
          <code className={commandStyle}>git commit -m &quot;Original source&quot;</code>
        </details>
      </div>
      <div className="space-y-2">
        <h3 className="font-semibold">2. Export your changes</h3>
        <p>Run git status to see your changes. Replace the example path with the files you changed, added or deleted. Review the diff for secrets and unrelated files. Press q to exit the viewer.</p>
        <code className={commandStyle}>git add -- src/example.py</code>
        <code className={commandStyle}>git diff --cached</code>
        <p>If you already committed your fix, replace HEAD below with the original commit SHA. The command saves fix.patch one folder above the project.</p>
        <code className={commandStyle}>git diff --cached --binary --output=../fix.patch HEAD</code>
      </div>
      <div className="space-y-2">
        <h3 className="font-semibold">3. Check and upload</h3>
        <p>Open a second, clean copy of the original source beside the first one. Run this from its root to check the patch without changing any files.</p>
        <code className={commandStyle}>git apply --check -- ../fix.patch</code>
        <p>If there are no errors, click <strong>Upload files</strong> and select fix.patch. Upload one .patch or .diff file up to 50 MB.</p>
      </div>
    </PatchHelp>
  );
}

function PatchSource({ issueId }: { issueId: string }) {
  const [source, setSource] = useState<{ downloadUrl: string | null } | "loading" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const query = `query PatchSource($id: ID!) { issueSource(issueId: $id) { downloadUrl } }`;
    void graphqlRequest<{ issueSource: { downloadUrl: string | null } | null }>(query, { id: issueId }, controller.signal)
      .then(({ issueSource }) => {
        if (!controller.signal.aborted) setSource(issueSource ?? { downloadUrl: null });
      })
      .catch(() => {
        if (!controller.signal.aborted) setSource("failed");
      });
    return () => controller.abort();
  }, [issueId, attempt]);

  if (source === "loading") return <p role="status">Loading source snapshot…</p>;
  if (source === "failed") return (
    <div className="flex items-center gap-2">
      <p role="alert">Could not load the source snapshot.</p>
      <button type="button" className="btn btn-o btn-sm" onClick={() => {
        setSource("loading");
        setAttempt((current) => current + 1);
      }}>Retry</button>
    </div>
  );
  if (!source.downloadUrl) return <p>Use the original bounty source in a new folder.</p>;
  return <p><a href={source.downloadUrl} className="text-[var(--link)] underline">Download source snapshot</a> and extract it into a new folder.</p>;
}

function PatchInstructions({ name, url, issueId, requiresTests }: { name: string; url: string; issueId: string; requiresTests: boolean }) {
  const filename = /^[a-zA-Z0-9._-]+$/.test(name) ? name : "'" + name.replaceAll("'", "'\\''") + "'";

  return (
    <PatchHelp title="How to apply this patch">
      <Dialog.Description className="text-[var(--ink-2)]">
        Read the patch first. Run code only in a throwaway virtual machine or container without keys or wallets.
        {" "}{requiresTests ? "Automated checks for this bounty run in the platform sandbox." : "This bounty has no automated checks. Review the delivery manually before releasing payment."}
      </Dialog.Description>
      <PatchSource issueId={issueId} />
      <p>Save both files in the root folder of the fresh source copy.</p>
      <div className="flex flex-wrap gap-2">
        <a href={url} download={name} className="inline-flex max-w-full items-center gap-2 rounded-lg bg-[var(--cta)] px-3 py-2 text-[var(--cta-ink)]">
          <Download size={16} className="shrink-0" aria-hidden="true" /><span className="break-all">Download {name}</span>
        </a>
        <a href="/run-patch.sh" download className="inline-flex items-center gap-2 rounded-lg border border-[var(--line)] px-3 py-2 hover:bg-[var(--surface-2)]">
          <Download size={16} aria-hidden="true" />Download run-patch.sh
        </a>
      </div>
      <div className="space-y-2">
        <p>Open a terminal in that folder with Git installed. On Windows, use Git Bash. Run this command once.</p>
        <code className={commandStyle}>bash run-patch.sh {filename}</code>
      </div>
      <details className="space-y-2">
        <summary className="cursor-pointer font-medium text-[var(--link)]">Use Git directly instead</summary>
        <p>Download just the patch. Run the first command to check it. If it prints no errors, run the second command to apply it.</p>
        <code className={commandStyle}>git apply --check -- {filename}</code>
        <code className={commandStyle}>git apply -- {filename}</code>
      </details>
      <p className="border-t border-[var(--line)] pt-3 text-[var(--ink-2)]">Review the changes and run the project tests against your acceptance criteria. Use a fresh copy for each patch.</p>
    </PatchHelp>
  );
}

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
    checked: (submission: Submission) => Set<string>;
    onToggleCheck: (submission: Submission, id: string) => void;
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
  const [editing, setEditing] = useState<string | null>(null);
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
                    <li key={file.url} style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", fontSize: 13 }}>
                      <FileText className="ico" aria-hidden="true" style={{ width: 14, height: 14 }} />
                      <a href={file.url} download={file.name} style={{ color: "var(--link)", wordBreak: "break-all" }}>{file.name}</a>
                      <span className="mut">{formatFileSize(file.size)}</span>
                      <span className="mono mut" style={{ fontSize: 11 }} title={`sha256 ${file.sha256}`}>{file.sha256.slice(0, 12)}…</span>
                      {version !== undefined && isPatchFile(file.name) && <PatchInstructions issueId={issueId} requiresTests={requiresTests} name={file.name} url={file.url} />}
                    </li>
                  ))}
                </ul>
              )}
              {requiresTests && <>
                <TestRunPanel issueId={issueId} submissionId={sub.id} />
                <AcceptanceReport submissionId={sub.id} />
                <p className="mut" style={{ margin: 0, fontSize: 12 }}>Automated checks are a signal, not a guarantee.</p>
              </>}
              {sub.reviewNotes && (
                <div role="status" aria-label="Review sent" style={{ background: "var(--surface-2)", padding: 12, borderRadius: 6, fontSize: 13, color: "var(--ink-2)", display: "flex", flexDirection: "column", gap: 6 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <MessageSquareReply size={16} aria-hidden="true" />
                    <b style={{ color: "var(--ink)" }}>{sub.changesRequested ? "Changes requested" : "Review notes"}</b>
                    {sub.reviewedAt && <span className="mut mono" style={{ fontSize: 12 }}>{new Date(sub.reviewedAt).toLocaleString()}</span>}
                    {review && sub.changesRequested && editing !== sub.id && (sub.status === "SUBMITTED" || sub.status === "UNDER_REVIEW") && <button type="button" className="btn btn-o btn-sm" style={{ marginLeft: "auto" }} onClick={() => { review.onNotesChange(sub.reviewNotes ?? ""); setEditing(sub.id); }}><PencilLine aria-hidden="true" />Edit review</button>}
                  </div>
                  <p style={{ margin: 0, whiteSpace: "pre-wrap", color: "var(--ink)" }}>{sub.reviewNotes}</p>
                  {sub.changesRequested && <p className="mut" style={{ margin: 0, fontSize: 12 }}>Sent to the developer. The form opens again when a new version arrives.</p>}
                </div>
              )}
              {review && (sub.status === "SUBMITTED" || sub.status === "UNDER_REVIEW") && (
                <div style={{ borderTop: "1px solid var(--line)", paddingTop: 10, display: "flex", flexDirection: "column", gap: 8 }}>
                  {!requiresTests && <ReviewChecklist issueId={issueId} checked={review.checked(sub)} onToggle={(id) => review.onToggleCheck(sub, id)} />}
                  {(!sub.changesRequested || editing === sub.id) && <FormField label="Review notes" hint="Shown to the developer. Be specific when requesting changes.">
                    <textarea aria-label="Review notes" className="inp" rows={3} maxLength={2000} value={review.notes} onChange={(e) => review.onNotesChange(e.target.value)} placeholder="e.g. Looks good, but please add a test for the zero-balance case." />
                  </FormField>}
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                    {(!sub.changesRequested || editing === sub.id) && <button type="button" className="btn btn-o btn-sm" disabled={review.isWorking || reviewClosed || Boolean(review.requestChangesClosed)} onClick={() => { review.onRequestChanges(sub); setEditing(null); }}><PencilLine aria-hidden="true" />Request changes</button>}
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
                    : <p role="note" className="banner bn-warn" style={{ margin: 0 }}><AlertTriangle size={16} aria-hidden="true" /><span>Requesting changes does not stop the review timer. To hold payment, open a Dispute before <b className="mono">{review.reviewDeadline ? new Date(review.reviewDeadline).toLocaleString() : "the review deadline"}</b>.</span></p>}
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
