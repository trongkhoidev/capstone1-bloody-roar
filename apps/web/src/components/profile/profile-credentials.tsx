"use client";

import type { CredentialKind, CredentialStatus } from "@bloody-roar/database";
import { Pencil, Trash2, Save, Plus, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, type Confirmation } from "@/components/ui/confirm-dialog";
import { graphqlRequest } from "@/lib/graphql-client";
import { useToastState } from "@/lib/toast";
import { useUiPreferences } from "@/lib/ui-preferences";

export const credentialFields = "id kind title issuer status";
const args = "$kind: CredentialKind!, $title: String!, $issuer: String!, $evidenceUrl: String";
const content = "kind: $kind, title: $title, issuer: $issuer, evidenceUrl: $evidenceUrl";
const SUBMIT = `mutation SubmitCredential(${args}) {
  submitCredential(${content}) { credential { ${credentialFields} evidenceUrl } profileScore }
}`;
const UPDATE = `mutation UpdateCredential($id: ID!, ${args}) {
  updateCredential(id: $id, ${content}) { ${credentialFields} evidenceUrl }
}`;
const DELETE = `mutation DeleteCredential($id: ID!) { deleteCredential(id: $id) { id profileScore } }`;

const kinds = {
  CERTIFICATE: "credentialCertificate",
  CERTIFICATION: "credentialCertification",
  EXPERIENCE: "credentialExperience",
  AWARD: "credentialAward",
} as const satisfies Record<CredentialKind, string>;

const statuses = {
  SELF_REPORTED: "credentialSelfReported",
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
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className={row.status === "VERIFIED" ? "badge b-open" : "badge b-mut"}>{t(statuses[row.status])}</span>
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
  const [ask, setAsk] = useState<Confirmation | null>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const [, setError] = useToastState("error");
  const [, setNotice] = useToastState("success");

  useEffect(() => {
    if (editing) titleInput.current?.focus();
  }, [editing]);

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    const variables = { ...values, evidenceUrl: String(values.evidenceUrl).trim() || null };
    setSaving(true);
    try {
      if (editing) {
        const { updateCredential } = await graphqlRequest<{ updateCredential: ProfileCredential }>(UPDATE, { ...variables, id: editing.id });
        setCredentials((rows) => rows.map((row) => row.id === updateCredential.id ? updateCredential : row));
        setEditing(null);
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
      <ConfirmDialog ask={ask} onClose={() => setAsk(null)} />
      <div className="card-b space-y-4">
        {credentials.length > 0 && <CredentialList credentials={credentials} actions={(row) => <>
          <Button type="button" size="sm" variant="outline" disabled={saving} onClick={() => setEditing(row)}><Pencil />{t("credentialEdit")}</Button>
          <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={() => setAsk({ title: t("Delete this credential?"), text: t("“{title}” is removed from your profile. This cannot be undone.", { title: row.title }), action: t("credentialDelete"), danger: true, run: () => void remove(row.id) })}><Trash2 />{t("credentialDelete")}</Button>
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
