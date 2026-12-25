"use client";

import { validateSourceBatch } from "@bloody-roar/shared/source-upload";
import type { SecurityReport } from "@bloody-roar/shared/source-security";
import { Loader2 } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { validSourceRef, validSourceRepo } from "@bloody-roar/shared/source-request";
import { Button } from "@/components/ui/button";
import { graphqlRequest } from "@/lib/graphql-client";
import { useAuthStore, useAuthStoreApi } from "@/lib/store/use-auth-store";
import { useUiPreferences } from "@/lib/ui-preferences";
import { uploadFile } from "@/lib/upload";

export type Source = {
  id?: string;
  attempt?: number;
  requestedAt?: string;
  updatedAt?: string | null;
  affectedTestCount?: number;
  affectedRunCount?: number;
  affectedDraftCount?: number;
  canRetry?: boolean;
  errorCode?: string | null;
  fileTree?: { path: string }[] | null;
  downloadUrl?: string | null;
  archiveName?: string | null;
  securityStatus?: string;
  securityReport?: string | null;
  acknowledgement?: string | null;
  status: string;
  framework: string | null;
  repoUrl: string | null;
  ref: string | null;
  commitSha: string | null;
  error: string | null;
};
type Props = { issueId: string; repository?: string | null; editable: boolean; bare?: boolean; autoPrepare?: boolean; onSourceChange?: (source: Source | null) => void };
const fields = "securityStatus securityReport acknowledgement id attempt requestedAt updatedAt affectedTestCount affectedDraftCount affectedRunCount canRetry errorCode status framework repoUrl ref commitSha error downloadUrl archiveName fileTree { path }";
export const SOURCE_QUERY = `query Source($id: ID!) { issueSource(issueId: $id) { ${fields} } }`;
const prepare = `mutation SetSource($id: ID!, $repo: String, $ref: String, $files: [ID!], $expectedId: ID, $expectedAttempt: Int, $expectNone: Boolean) {
  setIssueSource(issueId: $id, repoUrl: $repo, ref: $ref, attachmentIds: $files, expectedId: $expectedId, expectedAttempt: $expectedAttempt, expectNone: $expectNone) { ${fields} }
}`;
const acknowledge = `mutation AckSource($issueId: ID!, $attempt: Int!, $version: String!) { acknowledgeSourceWarnings(issueId: $issueId, attempt: $attempt, version: $version) { ${fields} } }`;
const retry = `mutation RetrySource($issueId: String!, $id: String!, $attempt: Int!) { retryIssueSource(issueId: $issueId, id: $id, attempt: $attempt) { ${fields} } }`;
const active = (s?: Source | null) => s?.status === "PENDING" || s?.status === "PROCESSING";
const statusKeys = { PENDING: "sourcePending", PROCESSING: "sourceProcessing", READY: "sourceReady", FAILED: "sourceFailed" } as const;
const errorKeys = {
  INVALID_REPO: "sourceRepoInvalid", INVALID_REF: "sourceRefInvalid", REPO_UNAVAILABLE: "sourceBadRepo",
  REF_NOT_FOUND: "sourceMissingRef", AMBIGUOUS_REF: "sourceAmbiguous", ZIP_CHECKSUM: "sourceChecksum",
  ZIP_INVALID: "sourceInvalidZip", ZIP_LIMIT: "sourceLimit", FRAMEWORK: "sourceFramework",
  TIMEOUT: "sourceTemporary", WORKER_LOST: "sourceTemporary", SERVICE: "sourceTemporary",
} as const;
const inputClass = "mt-1 block h-10 w-full rounded-md border border-[var(--line-2)] bg-[var(--surface)] px-3 text-sm";

export function SourcePanel(props: Props) {
  const actor = useAuthStore(s => s.user?.id) ?? "guest";
  return <ScopedSourcePanel key={JSON.stringify([props.issueId, actor])} {...props} actor={actor} />;
}

function ScopedSourcePanel({ issueId, repository, editable, bare, autoPrepare, onSourceChange, actor }: Props & { actor: string }) {
  const { t, locale } = useUiPreferences();
  const auth = useAuthStoreApi();
  const panelId = useId();
  const [source, setSource] = useState<Source | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [readError, setReadError] = useState(false);
  const [formError, setFormError] = useState("");
  const [invalid, setInvalid] = useState<"repo" | "ref" | null>(null);
  const [mode, setMode] = useState<"github" | "zip" | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [custom, setCustom] = useState<boolean | null>(null);
  const [version, setVersion] = useState<string | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [confirmation, setConfirmation] = useState(false);
  const [saving, setSaving] = useState(false);
  const writing = useRef(false);
  const mounted = useRef(false);
  const reading = useRef<AbortController | null>(null);
  const repoInput = useRef<HTMLInputElement>(null);
  const refInput = useRef<HTMLInputElement>(null);
  const current = useCallback(() => mounted.current && (auth.getState().user?.id ?? "guest") === actor, [actor, auth]);

  const load = useCallback(async () => {
    if (reading.current || writing.current || !current()) return;
    const controller = new AbortController();
    reading.current = controller;
    try {
      const result = await graphqlRequest<{ issueSource: Source | null }>(SOURCE_QUERY, { id: issueId }, controller.signal);
      if (current() && !controller.signal.aborted) {
        setSource(result.issueSource);
        setLoaded(true);
        setReadError(false);
      }
    } catch {
      if (current() && !controller.signal.aborted) setReadError(true);
    } finally {
      if (reading.current === controller) reading.current = null;
    }
  }, [issueId, current]);

  useEffect(() => {
    mounted.current = true;
    void load();
    const visible = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", visible);
    return () => {
      mounted.current = false;
      reading.current?.abort();
      reading.current = null;
      document.removeEventListener("visibilitychange", visible);
    };
  }, [load]);

  const waiting = active(source);
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 5000);
    return () => clearInterval(timer);
  }, [load, waiting]);
  useEffect(() => { if (loaded) onSourceChange?.(source); }, [loaded, onSourceChange, source]);
  useEffect(() => {
    setConfirmation(false);
    if (!editable || source?.status !== "FAILED") return;
    if (["INVALID_REPO", "REPO_UNAVAILABLE"].includes(source.errorCode ?? "")) repoInput.current?.focus();
    if (["INVALID_REF", "REF_NOT_FOUND", "AMBIGUOUS_REF"].includes(source.errorCode ?? "")) refInput.current?.focus();
  }, [editable, source?.id, source?.attempt, source?.status, source?.errorCode]);

  const github = (mode ?? (source && !source.repoUrl ? "zip" : "github")) === "github";
  const repo = url ?? source?.repoUrl ?? repository ?? "";
  const useCustom = custom ?? Boolean(source?.ref && source.ref !== "HEAD");
  const ref = useCustom ? (version ?? (source?.ref === "HEAD" ? "" : source?.ref) ?? "").trim() : "HEAD";
  const busy = saving || !loaded;
  const bad = !github ? null : repo.trim() && !validSourceRepo(repo.trim()) ? "repo" : useCustom && ref && (!validSourceRef(ref) || ref === "HEAD") ? "ref" : null;
  const shownInvalid = invalid ?? bad;
  const shownError = formError || (bad === "repo" ? t(repo.includes("/tree/") ? "sourceTree" : "sourceRepoInvalid") : bad === "ref" ? t("sourceRefInvalid") : "");
  const stages: Array<[string, boolean]> = [["Upload", !!source], ["Security check", !!source?.securityStatus && source.securityStatus !== "PENDING"], ["Detect framework", source?.status === "READY"]];
  const stageAt = stages.findIndex(([, done]) => !done);
  const retryable = Boolean(editable && source?.status === "FAILED" && source.canRetry);
  const save = async (isRetry = false) => {
    if (busy || writing.current || !editable || !current()) return;
    setFormError(""); setInvalid(null);
    if (!isRetry && github && !validSourceRepo(repo.trim())) {
      setInvalid("repo"); setFormError(t(repo.includes("/tree/") ? "sourceTree" : "sourceRepoInvalid")); repoInput.current?.focus(); return;
    }
    if (!isRetry && github && (!validSourceRef(ref) || (useCustom && ref === "HEAD"))) {
      setInvalid("ref"); setFormError(t("sourceRefInvalid")); refInput.current?.focus(); return;
    }
    if (!isRetry && !github && !files.length) return;
    if (!isRetry && source && !confirmation) { setConfirmation(true); return; }
    writing.current = true; setSaving(true); reading.current?.abort(); reading.current = null;
    try {
      let next: Source;
      if (isRetry) {
        if (!source?.canRetry) return;
        next = (await graphqlRequest<{ retryIssueSource: Source }>(retry, { issueId, id: source.id, attempt: source.attempt })).retryIssueSource;
      } else {
        const attachments = [];
        if (!github) {
          validateSourceBatch(files.map((f, i) => ({ id: String(i), fileName: f.name, fileSize: f.size })));
          for (const file of files) attachments.push(await uploadFile(file, "SOURCE", issueId));
        }
        if (!current()) return;
        next = (await graphqlRequest<{ setIssueSource: Source }>(prepare, {
          id: issueId, repo: github ? repo.trim() : null, ref: github ? ref : null, files: github ? null : attachments.map(a => a.attachmentId),
          ...(source ? { expectedId: source.id, expectedAttempt: source.attempt } : { expectNone: true }),
        })).setIssueSource;
      }
      if (current()) {
        setSource(next); setReadError(false); setConfirmation(false);
        setMode(null); setUrl(null); setCustom(null); setVersion(null); setFiles([]);
      }
    } catch (e) {
      if (current()) { setFormError(e instanceof Error ? e.message : t("sourceSaveError")); setConfirmation(false); }
    } finally {
      writing.current = false;
      if (current()) setSaving(false);
    }
  };
  const autoSave = useRef(save);
  autoSave.current = save;
  const prepared = useRef(false);
  useEffect(() => {
    if (!autoPrepare || prepared.current || !editable || !loaded || source || !repository || !validSourceRepo(repository.trim())) return;
    prepared.current = true;
    void autoSave.current();
  }, [autoPrepare, editable, loaded, source, repository]);
  if (!editable && !source && !readError) return null;
  const longWait = waiting && source?.updatedAt && Date.now() - Date.parse(source.updatedAt) >= 120_000;
  let report: SecurityReport | null = null;
  try { report = source?.securityReport ? JSON.parse(source.securityReport) as SecurityReport : null; } catch { report = null; }
  const securityLabels: Record<string, string> = { PENDING: "Waiting for security checks", PASSED: "No risks detected by these checks", WARNING: "Security warnings", BLOCKED: "Source blocked — replace the source", INCOMPLETE: "Security checks incomplete" };
  const issueError = source?.errorCode && errorKeys[source.errorCode as keyof typeof errorKeys];
  const fallback = source?.repoUrl ? "sourceUnknownRepo" : "sourceUnknownZip";
  return <section className={bare ? "space-y-3 text-sm" : "mt-4 space-y-3 rounded-lg border border-[var(--line)] bg-[var(--surface)] p-5 text-sm"} aria-labelledby={panelId}>
    <h3 id={panelId} className="font-semibold">{t("sourceTitle")}</h3>
    {!source && loaded && <p className="text-[var(--ink-3)]">{t("sourceEmpty")}</p>}
    <p role="status" aria-atomic="true" className="font-medium">{waiting && <Loader2 aria-hidden="true" className="mr-2 inline h-4 w-4 animate-spin" />}{source && t(statusKeys[source.status as keyof typeof statusKeys])}</p>
    {waiting && <ol aria-label={t("Source preparation")} className="space-y-1.5">{stages.map(([label, done], i) => <li key={label} aria-current={i === stageAt ? "step" : undefined} className={`flex items-center gap-2 ${done || i === stageAt ? "text-[var(--ink)]" : "text-[var(--ink-3)]"}`}>
      <span aria-hidden className="mono w-4">{done ? "✓" : i === stageAt ? "…" : "○"}</span>{t(label)}{done && <span className="sr-only">{" "}{t("(done)")}</span>}
    </li>)}</ol>}
    {source && <div className="space-y-1 break-words text-[var(--ink-2)]">
      <p>{[source.repoUrl ?? source.archiveName ?? t("Uploaded source"), source.repoUrl && (source.ref ?? "HEAD"), source.framework?.toLowerCase()].filter(Boolean).join(" · ")} {source.commitSha && <code className="mono">@ {source.commitSha.slice(0, 12)}</code>}</p>
      {source.commitSha && <details><summary className="cursor-pointer">{t("sourceFullSha")}</summary><code className="mono break-all">{source.commitSha}</code></details>}
      {source.requestedAt && <p>{t("sourceSent")} <time dateTime={source.requestedAt}>{new Date(source.requestedAt).toLocaleString(locale)}</time></p>}
      {longWait && <p className="text-[var(--warn)]">{t("sourceLong")} {t("sourceUpdated")} <time dateTime={source.updatedAt!}>{new Date(source.updatedAt!).toLocaleString(locale)}</time></p>}
      {source.downloadUrl && <a className="text-[var(--link)] underline" href={source.downloadUrl}>{t("sourceDownload")}</a>}
    </div>}
    {source?.securityStatus && (source.status !== "FAILED" || report || source.errorCode?.startsWith("SECURITY_")) && <div className="space-y-2 rounded-md border border-[var(--line)] p-3">
      <p role="status" className={source.securityStatus === "BLOCKED" ? "text-[var(--bad)]" : "text-[var(--ink-2)]"}>{active(source) ? t("Checking source — you can continue editing the bounty") : t(securityLabels[source.securityStatus] ?? "")}</p>
      <p className="text-xs text-[var(--ink-3)]">{t("Checks cover this snapshot, not Git history. They cannot guarantee absence of malware.")}</p>
      {report?.issues.map(issue => <p key={issue} className="text-[var(--warn)]">{t(issue)}</p>)}
      {!!report?.findings.length && <details><summary className="cursor-pointer">{t("Review security findings ({count})", { count: report.findings.length })}</summary><ul className="mt-2 space-y-3">{report.findings.map((finding, i) => <li key={i}>
        <p className="font-medium">{t("{kind} · {severity} · {confidence} confidence", { kind: t(finding.kind.replaceAll("_", " ")), severity: t(finding.severity), confidence: t(finding.confidence) })}</p>
        <p className="mono break-all">{finding.path}{finding.line ? `:${finding.line}` : ""}</p><p>{t(finding.message)}</p><p>{t(finding.action)}</p><p className="text-xs text-[var(--ink-3)]">{finding.engine} / {finding.rule} · {finding.evidence}</p>
      </li>)}</ul></details>}
      {editable && source.securityStatus === "WARNING" && source.status === "FAILED" && report?.complete && <>
        <p className="text-[var(--warn)]">{t("Anyone permitted to download this source can read its credentials. Revoke/rotate real keys. AI context still excludes detected secrets. Suspicious scripts keep dependency preparation and tests disabled.")}</p>
        <Button type="button" variant="outline" disabled={saving} onClick={() => {
          if (!report || writing.current) return;
          writing.current = true; setSaving(true); reading.current?.abort(); reading.current = null;
          void graphqlRequest<{ acknowledgeSourceWarnings: Source }>(acknowledge, { issueId, attempt: source.attempt, version: report.version })
            .then(result => { if (current()) setSource(result.acknowledgeSourceWarnings); })
            .catch(() => { if (current()) setFormError("Report changed. Refresh and review again."); })
            .finally(() => { writing.current = false; if (current()) setSaving(false); });
        }}>{t("I understand — share this source")}</Button>
      </>}
      {source.status === "READY" && !source.framework && <p>{t("This source was scanned. Automated tests require a supported manifest and no suspicious script findings.")}</p>}
    </div>}
    {source?.status === "FAILED" && <p role="alert" className="text-[var(--bad)]">{issueError ? t(issueError) : [source.error && t(source.error), t(fallback)].filter(Boolean).join(" ")} {!issueError && source.id && <span>{t("sourceSupport")} <code className="mono">{source.id}/{source.attempt}</code></span>}</p>}
    {readError && <p role="alert" className="text-[var(--bad)]">{t("sourceReadError")}</p>}
    {(readError || waiting || source?.status === "FAILED") && <Button type="button" variant="outline" size="sm" disabled={saving} onClick={() => void load()}>{t("sourceCheck")}</Button>}
    {retryable && <Button type="button" size="sm" disabled={busy} onClick={() => void save(true)}>{t("sourceRetry")}</Button>}
    {editable && <form className="space-y-3 rounded-md border border-[var(--line)] bg-[var(--surface-2)] p-4" onChange={() => { setFormError(""); setInvalid(null); setConfirmation(false); }} onSubmit={e => { e.preventDefault(); void save(); }} noValidate>
      <fieldset className="flex gap-4" disabled={busy}><legend className="mb-1 font-medium">{t("sourceChoose")}</legend>
        <label className="inline-flex items-center gap-2"><input type="radio" name={panelId + "-source"} checked={github} onChange={() => setMode("github")} /> {t("sourceGitHub")}</label>
        <label className="inline-flex items-center gap-2"><input type="radio" name={panelId + "-source"} checked={!github} onChange={() => setMode("zip")} /> {t("sourceZip")}</label>
      </fieldset>
      {github ? <>
        <label className="block">{t("sourceRepo")}<input ref={repoInput} className={inputClass} type="url" disabled={busy} value={repo} placeholder="https://github.com/owner/repo" aria-invalid={shownInvalid === "repo"} aria-describedby={shownInvalid === "repo" ? panelId + "-error" : undefined} onChange={e => setUrl(e.target.value)} /></label>
        <fieldset className="flex flex-wrap gap-x-4 gap-y-1" disabled={busy}><legend className="mb-1 font-medium">{t("sourceVersion")}</legend>
          <label className="inline-flex items-center gap-2"><input type="radio" name={panelId + "-ref"} checked={!useCustom} onChange={() => setCustom(false)} /> {t("sourceDefault")}</label>
          <label className="inline-flex items-center gap-2"><input type="radio" name={panelId + "-ref"} checked={useCustom} onChange={() => setCustom(true)} /> {t("sourceCustom")}</label>
        </fieldset>
        {useCustom && <label className="block">{t("sourceRefName")}<input ref={refInput} className={inputClass} disabled={busy} value={version ?? (source?.ref === "HEAD" ? "" : source?.ref) ?? ""} placeholder="feature/cart" aria-invalid={shownInvalid === "ref"} aria-describedby={shownInvalid === "ref" ? panelId + "-error" : undefined} onChange={e => setVersion(e.target.value)} /></label>}
      </> : <label className="block">{t("sourceZipFile")}<input key={source?.requestedAt} type="file" multiple className="source-zip-input" disabled={busy} onChange={e => setFiles(Array.from(e.target.files ?? []))} /></label>}
      {shownError && <p id={panelId + "-error"} role="alert" className="text-[var(--bad)]">{t(shownError)}</p>}
      {confirmation && source && <p role="alert" className="text-[var(--warn)]">{t("sourceImpact").replace("{tests}", String(source.affectedTestCount ?? 0)).replace("{drafts}", String(source.affectedDraftCount ?? 0)).replace("{runs}", String(source.affectedRunCount ?? 0))}</p>}
      {!github && !files.length && <p id={panelId + "-zip-hint"} className="text-xs text-[var(--ink-3)]">{t("sourceZipFirst")}</p>}
      <Button type="submit" variant={retryable ? "outline" : "default"} isLoading={saving} disabled={busy || !!bad || (github ? !repo.trim() : !files.length)} aria-describedby={!github && !files.length ? panelId + "-zip-hint" : undefined}>{t(confirmation ? "sourceConfirm" : source ? "sourceReplace" : github ? "sourcePrepareGit" : "sourcePrepareZip")}</Button>
      {confirmation && <Button type="button" variant="ghost" disabled={saving} onClick={() => setConfirmation(false)}>{t("sourceCancel")}</Button>}
    </form>}
  </section>;
}
