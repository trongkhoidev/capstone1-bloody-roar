"use client";

import type { CredentialKind, CredentialStatus } from "@bloody-roar/database";
import { FileText, Pencil, Trash2, Save, Plus, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { graphqlRequest } from "@/lib/graphql-client";
import { uploadFile } from "@/lib/upload";
import { useToastState } from "@/lib/toast";
import { useUiPreferences } from "@/lib/ui-preferences";

export const credentialFields = "id kind title issuer status";
export const ownCredentialFields = `${credentialFields} evidenceUrl rejectReason fileName fileUrl`;
const args = "$kind: CredentialKind!, $title: String!, $issuer: String!, $evidenceUrl: String, $fileId: ID";
const content = "kind: $kind, title: $title, issuer: $issuer, evidenceUrl: $evidenceUrl, fileId: $fileId";
const SUBMIT = `mutation SubmitCredential(${args}) {
  submitCredential(${content}) { credential { ${ownCredentialFields} } profileScore }
}`;
const UPDATE = `mutation UpdateCredential($id: ID!, ${args}) {
  updateCredential(id: $id, ${content}) { ${ownCredentialFields} }
}`;
const SCORE = `query ProfileScore { me { profileScore } }`;
const DELETE = `mutation DeleteCredential($id: ID!) { deleteCredential(id: $id) { id profileScore } }`;

const kinds = {
  CERTIFICATE: "credentialCertificate",
  CERTIFICATION: "credentialCertification",
  EXPERIENCE: "credentialExperience",
  AWARD: "credentialAward",
} as const satisfies Record<CredentialKind, string>;

const CERTIFICATE_TYPES = ["application/pdf", "image/png", "image/jpeg", "image/webp"];
const CERTIFICATE_MAX_BYTES = 5 * 1024 * 1024;

const statuses = {
  SELF_REPORTED: "credentialSelfReported",
  PENDING: "credentialPending",
  VERIFIED: "credentialVerified",
  REJECTED: "credentialRejected",
  REVOKED: "credentialRevoked",
} as const satisfies Record<CredentialStatus, string>;

export type ProfileCredential = {
  id: string;
  kind: CredentialKind;
  title: string;
  issuer: string;
  status: CredentialStatus;
  evidenceUrl?: string | null;
  rejectReason?: string | null;
  fileName?: string | null;
  fileUrl?: string | null;
};

export function CredentialList({ credentials, actions }: {
  credentials: ProfileCredential[];
  actions?: (row: ProfileCredential) => ReactNode;
}) {
  const { t } = useUiPreferences();
  return <ul className="divide-y divide-[var(--line)]">
    {credentials.map((row) => <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
      <div className="min-w-0 break-words">
        <p className="font-medium">{row.title}</p>
        <p className="text-[var(--ink-3)]">{row.issuer} · {t(kinds[row.kind])}</p>
        {row.evidenceUrl && <a className="text-[var(--link)]" href={row.evidenceUrl} target="_blank" rel="noopener noreferrer">{t("credentialEvidence")}</a>}
        {row.fileUrl && <a className="inline-flex items-center gap-1 text-[var(--link)]" href={row.fileUrl}><FileText className="h-3.5 w-3.5" />{row.fileName ?? t("credentialViewFile")}</a>}
        {row.status === "REJECTED" && row.rejectReason && <p className="text-[var(--bad)]">{t("credentialRejectReason")}: {row.rejectReason}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className={row.status === "VERIFIED" ? "badge b-open" : row.status === "PENDING" ? "badge b-attn" : row.status === "REJECTED" ? "badge b-bad" : "badge b-mut"}>{t(statuses[row.status])}</span>
        {actions?.(row)}
      </div>
    </li>)}
  </ul>;
}

export function ProfileCredentials({ initialCredentials, onScoreChange }: {
  initialCredentials: ProfileCredential[];
  onScoreChange: (score: number) => void;
}) {
  const { t } = useUiPreferences();
  const [credentials, setCredentials] = useState(initialCredentials);
  const [editing, setEditing] = useState<ProfileCredential | null>(null);
  const [saving, setSaving] = useState(false);
  const [fileError, setFileError] = useState("");
  const titleInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [, setError] = useToastState("error");
  const [, setNotice] = useToastState("success");

  useEffect(() => {
    if (editing) titleInput.current?.focus();
  }, [editing]);

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    delete values.certificate;
    const file = fileInput.current?.files?.[0] ?? null;
    if (file && (!CERTIFICATE_TYPES.includes(file.type) || file.size > CERTIFICATE_MAX_BYTES)) {
      setFileError(t("credentialFileInvalid"));
      return;
    }
    setFileError("");
    setSaving(true);
    try {
      const fileId = file ? (await uploadFile(file, "CREDENTIAL")).attachmentId : null;
      const variables = { ...values, evidenceUrl: String(values.evidenceUrl).trim() || null, fileId };
      if (editing) {
        const { updateCredential } = await graphqlRequest<{ updateCredential: ProfileCredential }>(UPDATE, { ...variables, id: editing.id });
        setCredentials((rows) => rows.map((row) => row.id === updateCredential.id ? updateCredential : row));
        setEditing(null);
        const { me } = await graphqlRequest<{ me: { profileScore: number } | null }>(SCORE);
        if (me) onScoreChange(me.profileScore);
      } else {
        const { submitCredential } = await graphqlRequest<{
          submitCredential: { credential: ProfileCredential; profileScore: number };
        }>(SUBMIT, variables);
        setCredentials((rows) => [submitCredential.credential, ...rows]);
        onScoreChange(submitCredential.profileScore);
        form.reset();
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

  return (
    <section className="card mt-4" id="credentials">
      <div className="card-h"><h2>{t("credentials")}</h2></div>
      <div className="card-b space-y-4">
        {credentials.length > 0 && <CredentialList credentials={credentials} actions={(row) => <>
          <Button type="button" size="sm" variant="outline" disabled={saving} onClick={() => setEditing(row)}><Pencil />{t("credentialEdit")}</Button>
          <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={() => void remove(row.id)}><Trash2 />{t("credentialDelete")}</Button>
        </>} />}
        <form key={editing?.id ?? "new"} onSubmit={save}>
          <fieldset disabled={saving} className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-sm">{t("credentialType")}
              <select name="kind" className="inp" defaultValue={editing?.kind ?? "CERTIFICATE"}>
                {Object.entries(kinds).map(([kind, label]) => <option key={kind} value={kind}>{t(label)}</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-sm">{t("credentialTitle")}<input ref={titleInput} name="title" className="inp" required placeholder=" " maxLength={120} defaultValue={editing?.title} /></label>
            <label className="grid gap-1 text-sm">{t("credentialIssuer")}<input name="issuer" className="inp" required placeholder=" " maxLength={120} defaultValue={editing?.issuer} /></label>
            <label className="grid gap-1 text-sm">{t("credentialPrivateEvidence")}<input name="evidenceUrl" className="inp" type="url" maxLength={1000} defaultValue={editing?.evidenceUrl ?? ""} placeholder="https://" /></label>
            <div className="grid gap-1 text-sm sm:col-span-2">
              <label className="grid gap-1">{t("credentialFile")}<input ref={fileInput} name="certificate" className="inp" type="file" accept=".pdf,image/png,image/jpeg,image/webp" onChange={() => setFileError("")} /></label>
              <span className="text-[var(--ink-3)]">{t(editing?.fileName ? "credentialReplaceFileHint" : "credentialFileHint")}</span>
              {fileError && <span role="alert" className="text-[var(--bad)]">{fileError}</span>}
            </div>
            <div className="flex gap-2">
              <Button type="submit" isLoading={saving}>{editing ? <Save /> : <Plus />}{t(editing ? "credentialSave" : "credentialAdd")}</Button>
              {editing && <Button type="button" variant="outline" onClick={() => setEditing(null)}><X />{t("credentialCancel")}</Button>}
            </div>
          </fieldset>
        </form>
      </div>
    </section>
  );
}
