"use client";

import type { CredentialKind, CredentialStatus } from "@bloody-roar/database";
import { BadgeCheck, BriefcaseBusiness, FileText, GraduationCap, Link2, Pencil, Trash2, Trophy, Save, Plus, Upload, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { graphqlRequest } from "@/lib/graphql-client";
import { uploadFile } from "@/lib/upload";
import { useToastState } from "@/lib/toast";
import { useUiPreferences } from "@/lib/ui-preferences";

export const credentialFields = "id kind title issuer status evidenceUrl rejectReason evidenceFile { id fileName fileUrl fileSize sha256 }";
const args = "$kind: CredentialKind!, $title: String!, $issuer: String!, $evidenceUrl: String, $attachmentId: ID";
const content = "kind: $kind, title: $title, issuer: $issuer, evidenceUrl: $evidenceUrl, attachmentId: $attachmentId";
const SUBMIT = `mutation SubmitCredential(${args}) {
  submitCredential(${content}) { credential { ${credentialFields} } profileScore }
}`;
const UPDATE = `mutation UpdateCredential($id: ID!, ${args}) {
  updateCredential(id: $id, ${content}) { ${credentialFields} }
}`;
const DELETE = `mutation DeleteCredential($id: ID!) { deleteCredential(id: $id) { id profileScore } }`;

const kinds = {
  CERTIFICATE: "credentialCertificate",
  CERTIFICATION: "credentialCertification",
  EXPERIENCE: "credentialExperience",
  AWARD: "credentialAward",
} as const satisfies Record<CredentialKind, string>;

const kindIcons = {
  CERTIFICATE: GraduationCap,
  CERTIFICATION: BadgeCheck,
  EXPERIENCE: BriefcaseBusiness,
  AWARD: Trophy,
} as const satisfies Record<CredentialKind, unknown>;

const statuses = {
  SELF_REPORTED: "credentialSelfReported",
  PENDING: "credentialPending",
  VERIFIED: "credentialVerified",
  REJECTED: "credentialRejected",
  REVOKED: "credentialRevoked",
} as const satisfies Record<CredentialStatus, string>;

const badges = {
  SELF_REPORTED: "b-mut",
  PENDING: "b-mut",
  VERIFIED: "b-open",
  REJECTED: "b-bad",
  REVOKED: "b-mut",
} as const satisfies Record<CredentialStatus, string>;

const hints = {
  CERTIFICATE: ["e.g. Blockchain Basics course", "Course provider or school", "Certificate file or course link."],
  CERTIFICATION: ["e.g. AWS Certified Developer – Associate", "Certifying body (AWS, Google, Microsoft…)", "Credly, Microsoft Learn or vendor verify link."],
  EXPERIENCE: ["e.g. Frontend Developer Intern", "Employer", "Reference letter or contract (hide salary)."],
  AWARD: ["e.g. Hackathon 2nd prize", "Organizer", "Award certificate or announcement link."],
} as const satisfies Record<CredentialKind, readonly [string, string, string]>;

const counted: CredentialStatus[] = ["SELF_REPORTED", "VERIFIED"];

export type ProfileCredential = {
  id: string;
  kind: CredentialKind;
  title: string;
  issuer: string;
  status: CredentialStatus;
  evidenceUrl?: string | null;
  evidenceFile?: EvidenceFile | null;
  rejectReason?: string | null;
};

type EvidenceFile = { id: string; fileName: string; fileUrl: string; fileSize: number; sha256: string };

const fileSize = (bytes: number) => bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

export function CredentialList({ credentials, actions }: {
  credentials: ProfileCredential[];
  actions?: (row: ProfileCredential) => ReactNode;
}) {
  const { t } = useUiPreferences();
  return <ul className="space-y-3">
    {credentials.map((row) => { const Icon = kindIcons[row.kind]; return <li key={row.id} className="flex gap-3 rounded-xl border border-[var(--line)] p-4 text-sm">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-[var(--surface-2)] text-[var(--ink-2)]"><Icon className="h-5 w-5" aria-hidden="true" /></span>
      <div className="min-w-0 flex-1 break-words">
        <p className="flex flex-wrap items-center gap-2"><span className="font-semibold text-[var(--ink)]">{row.title}</span><span className={`badge ${badges[row.status]}`}>{t(statuses[row.status])}</span></p>
        <p className="mt-1 text-[var(--ink-2)]">{t(kinds[row.kind])} · {row.issuer}</p>
        {row.evidenceUrl && <a className="mt-1 flex items-center gap-1 text-xs text-[var(--link)] hover:underline" href={row.evidenceUrl} target="_blank" rel="noopener noreferrer"><Link2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />{t("credentialEvidence")}</a>}
        {row.evidenceFile && <a className="mt-1 flex items-center gap-1 text-xs text-[var(--link)] hover:underline" href={row.evidenceFile.fileUrl}>
          <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />{row.evidenceFile.fileName} · {fileSize(row.evidenceFile.fileSize)} · <span className="mono" title={row.evidenceFile.sha256}>SHA-256 {row.evidenceFile.sha256.slice(0, 8)}…</span>
        </a>}
        {row.status === "REJECTED" && row.rejectReason && <p className="mt-1 text-xs text-[var(--bad)]">{t("credentialRejectReason")}: {row.rejectReason}</p>}
        {!row.evidenceUrl && !row.evidenceFile && actions && <p className="mt-1 text-xs text-[var(--ink-3)]">No evidence attached</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-col items-end gap-2">{actions(row)}</div>}
    </li>; })}
  </ul>;
}

export function ProfileCredentials({ initialCredentials, score, onScoreChange }: {
  initialCredentials: ProfileCredential[];
  score: number;
  onScoreChange: (score: number) => void;
}) {
  const { t } = useUiPreferences();
  const [credentials, setCredentials] = useState(initialCredentials);
  const [editing, setEditing] = useState<ProfileCredential | null>(null);
  const [kind, setKind] = useState<CredentialKind>("CERTIFICATE");
  const [saving, setSaving] = useState(false);
  const [file, setFile] = useState<EvidenceFile | null>(null);
  const [uploading, setUploading] = useState(false);
  const titleInput = useRef<HTMLInputElement>(null);
  const formId = useRef<string>("new");
  const [, setError] = useToastState("error");
  const [, setNotice] = useToastState("success");

  useEffect(() => {
    formId.current = editing?.id ?? "new";
    setFile(editing?.evidenceFile ?? null);
    setUploading(false);
    if (editing) titleInput.current?.focus();
  }, [editing]);

  const pickFile = async (picked: File | undefined) => {
    if (!picked) return;
    const startedIn = formId.current;
    setUploading(true);
    try {
      const uploaded = await uploadFile(picked, "CREDENTIAL");
      if (formId.current !== startedIn) return;
      setFile({ id: uploaded.attachmentId, fileName: picked.name, fileUrl: uploaded.fileUrl, fileSize: picked.size, sha256: uploaded.sha256 });
    } catch (error) {
      if (formId.current === startedIn) setError(error instanceof Error ? error.message : "Could not upload the file.");
    } finally {
      if (formId.current === startedIn) setUploading(false);
    }
  };

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    const variables = { ...values, evidenceUrl: String(values.evidenceUrl).trim() || null, attachmentId: file?.id ?? null };
    setSaving(true);
    try {
      if (editing) {
        const { updateCredential } = await graphqlRequest<{ updateCredential: ProfileCredential }>(UPDATE, { ...variables, id: editing.id });
        setCredentials((rows) => rows.map((row) => row.id === updateCredential.id ? updateCredential : row));
        setEditing(null);
        setKind("CERTIFICATE");
      } else {
        const { submitCredential } = await graphqlRequest<{
          submitCredential: { credential: ProfileCredential; profileScore: number };
        }>(SUBMIT, variables);
        setCredentials((rows) => [submitCredential.credential, ...rows]);
        onScoreChange(submitCredential.profileScore);
        form.reset();
        setFile(null);
      }
      setNotice(t("credentialSaved"));
    } catch (error) {
      setError(error instanceof Error ? error.message : t("credentialSaveError"));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id: string) => {
    setSaving(true);
    try {
      const { deleteCredential } = await graphqlRequest<{ deleteCredential: { id: string; profileScore: number } }>(DELETE, { id });
      setCredentials((rows) => rows.filter((row) => row.id !== deleteCredential.id));
      if (editing?.id === deleteCredential.id) setEditing(null);
      onScoreChange(deleteCredential.profileScore);
      setNotice(t("credentialDeleted"));
    } catch (error) {
      setError(error instanceof Error ? error.message : t("credentialDeleteError"));
    } finally {
      setSaving(false);
    }
  };

  const points = new Set(credentials.filter((row) => counted.includes(row.status)).slice(0, 10).map((row) => row.id));
  const [titleHint, issuerHint, evidenceHint] = hints[kind];
  const card = "rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-6";
  const cancel = () => { setEditing(null); setKind("CERTIFICATE"); };

  return (
    <div className="space-y-4" id="credentials">
      <section className={card}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-[var(--ink)]">How your profile score is built</h2>
            <p className="mt-1 text-sm text-[var(--ink-3)]">Each self-reported or verified credential adds 0.10, up to 1.00. Review score comes only from completed bounties.</p>
          </div>
          <p className="mono text-[var(--ink)]"><span className="text-3xl font-bold">{score.toFixed(2)}</span> <span className="text-sm text-[var(--ink-3)]">/ 1.00</span></p>
        </div>
        <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-[var(--sunk)]"><div className="h-full rounded-full bg-[var(--brand)]" style={{ width: `${Math.min(score, 1) * 100}%` }} /></div>
      </section>

      <div className="grid gap-4 min-[900px]:grid-cols-[minmax(0,1fr)_380px] min-[900px]:items-start">
        <section className={card}>
          <div className="mb-4 flex items-baseline justify-between gap-2">
            <h2 className="text-base font-semibold text-[var(--ink)]">Your credentials</h2>
            <span className="text-sm text-[var(--ink-3)]">{points.size} counted of {credentials.length}</span>
          </div>
          {credentials.length > 0
            ? <CredentialList credentials={credentials} actions={(row) => <>
              <span className={`mono text-sm ${points.has(row.id) ? "text-[var(--ok)]" : "text-[var(--ink-3)]"}`}>{points.has(row.id) ? "+0.10" : "0.00"}</span>
              <div className="flex gap-1">
                <Button type="button" size="sm" variant="outline" className="min-h-11 min-w-11" aria-label={t("credentialEdit")} title={t("credentialEdit")} disabled={saving} onClick={() => { setEditing(row); setKind(row.kind); }}><Pencil /></Button>
                <Button type="button" size="sm" variant="ghost" className="min-h-11 min-w-11" aria-label={t("credentialDelete")} title={t("credentialDelete")} disabled={saving} onClick={() => void remove(row.id)}><Trash2 /></Button>
              </div>
            </>} />
            : <p className="text-sm text-[var(--ink-3)]">No credentials yet. Add one to raise your profile score.</p>}
          <dl className="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-xs text-[var(--ink-3)]">
            <div><dt className="inline font-semibold text-[var(--ok)]">{t("credentialVerified")}</dt> <dd className="inline">counts toward score</dd></div>
            <div><dt className="inline font-semibold text-[var(--ink-2)]">{t("credentialSelfReported")}</dt> <dd className="inline">counts toward score</dd></div>
            <div><dt className="inline font-semibold text-[var(--bad)]">{t("credentialRejected")}</dt> <dd className="inline">does not count</dd></div>
            <div><dt className="inline font-semibold text-[var(--ink-2)]">{t("credentialRevoked")}</dt> <dd className="inline">does not count</dd></div>
          </dl>
        </section>

        <section className={card}>
          <form key={editing?.id ?? "new"} onSubmit={save}>
            <fieldset disabled={saving} className="space-y-4">
              <div>
                <h2 className="text-base font-semibold text-[var(--ink)]">{editing ? "Edit credential" : "Add a credential"}</h2>
                <p className="mt-1 text-sm text-[var(--ink-3)]">Each credential is saved on its own. No need to save your profile.</p>
              </div>
              <fieldset>
                <legend className="sr-only">{t("credentialType")}</legend>
                <div className="grid grid-cols-2 gap-2">
                  {(Object.entries(kinds) as Array<[CredentialKind, (typeof kinds)[CredentialKind]]>).map(([value, label]) => { const Icon = kindIcons[value]; return <label key={value}
                    className={`flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg border px-3 py-2 text-center text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[var(--brand)] ${kind === value ? "border-2 border-[var(--ink)] font-semibold" : "border-[var(--line-2)] hover:border-[var(--ink-3)]"}`}>
                    <input type="radio" name="kind" value={value} checked={kind === value} onChange={() => setKind(value)} className="sr-only" /><Icon className="h-4 w-4 shrink-0" aria-hidden="true" />{t(label)}
                  </label>; })}
                </div>
              </fieldset>
              <label className="grid gap-1 text-sm font-medium">{t("credentialTitle")}<input ref={titleInput} name="title" className="inp" required placeholder={titleHint} maxLength={120} defaultValue={editing?.title} /></label>
              <label className="grid gap-1 text-sm font-medium">{t("credentialIssuer")}<input name="issuer" className="inp" required placeholder={issuerHint} maxLength={120} defaultValue={editing?.issuer} /></label>
              <label className="grid gap-1 text-sm font-medium">{t("credentialPrivateEvidence")}<input name="evidenceUrl" className="inp" type="url" maxLength={1000} defaultValue={editing?.evidenceUrl ?? ""} placeholder="https://" /></label>
              <p className="-mt-2 text-xs text-[var(--ink-3)]">{evidenceHint}</p>
              <div className="grid gap-1 text-sm font-medium">
                <span>Evidence file (optional)</span>
                {file
                  ? <div className="flex items-center gap-2 rounded-lg border border-[var(--line-2)] px-3 py-2 text-xs font-normal">
                    <FileText className="h-4 w-4 shrink-0 text-[var(--ink-3)]" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">{file.fileName} · {fileSize(file.fileSize)} · <span className="mono">SHA-256 {file.sha256.slice(0, 8)}…</span></span>
                    <Button type="button" size="sm" variant="ghost" aria-label="Remove file" onClick={() => setFile(null)}><X /></Button>
                  </div>
                  : <label className="flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-[var(--line-2)] px-3 py-3 text-xs font-normal text-[var(--ink-2)] hover:border-[var(--ink-3)] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[var(--brand)]">
                    <Upload className="h-4 w-4" aria-hidden="true" />{uploading ? "Uploading…" : "PDF, PNG or JPG up to 5 MB"}
                    <input type="file" accept="application/pdf,image/png,image/jpeg" className="sr-only" disabled={uploading} onChange={(event) => void pickFile(event.currentTarget.files?.[0])} />
                  </label>}
              </div>
              <p className="-mt-2 text-xs text-[var(--ink-3)]">Links and files are public on your profile. A SHA-256 fingerprint of each file is recorded, so it cannot be swapped later.</p>
              <div className="flex gap-2">
                <Button type="submit" isLoading={saving} disabled={uploading} className="min-h-11 flex-1">{editing ? <Save /> : <Plus />}{t(editing ? "credentialSave" : "credentialAdd")}</Button>
                {editing && <Button type="button" variant="outline" className="min-h-11" onClick={cancel}><X />{t("credentialCancel")}</Button>}
              </div>
            </fieldset>
          </form>
        </section>
      </div>
    </div>
  );
}
