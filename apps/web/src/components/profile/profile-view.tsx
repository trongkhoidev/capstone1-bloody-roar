"use client";

import { useToastState } from "@/lib/toast";
import { uploadFile } from "@/lib/upload";
import { shrinkAvatar } from "@/lib/avatar-image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Award, BriefcaseBusiness, Camera, Check, CircleCheckBig, Circle, CodeXml, Copy, ExternalLink, Gauge, Globe, Link2, Plus, RotateCcw, Save, ShieldCheck, Star, Tag, UserRound, Wrench, type LucideIcon } from "lucide-react";
import { graphqlRequest, GraphQLRequestError } from "@/lib/graphql-client";
import { useAuthStore, useAuthStoreApi } from "@/lib/store/use-auth-store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LocationPicker } from "@/components/ui/location-picker";
import { SkillPicker } from "@/components/ui/skill-picker";
import { AuthRequiredPanel } from "@/components/auth/auth-required-panel";
import { credentialFields, ProfileCredentials, type ProfileCredential } from "./profile-credentials";
import { useUiPreferences } from "@/lib/ui-preferences";

const ME_QUERY = `query MyProfile { me { id name avatar bio skills location role walletAddress reputationScore profileScore credentials(includeUnverified: true) { ${credentialFields} } completedTaskCount isGithubVerified githubUsername githubUrl linkedinUrl portfolioUrl attestations { attestationUid schemaUid type chainId attester createdAt revokedAt } } }`;
const UPDATE_PROFILE = `mutation UpdateProfile($input: UpdateProfileInput!) { updateProfile(input: $input) { id name avatar bio skills location role isGithubVerified githubUsername githubUrl linkedinUrl portfolioUrl } }`;
type Profile = { id: string; name?: string | null; avatar?: string | null; bio?: string | null; skills: string[]; location?: string | null; role: "CLIENT" | "DEVELOPER" | "ADMIN"; walletAddress: string; reputationScore: number; profileScore: number; credentials: ProfileCredential[]; completedTaskCount: number; isGithubVerified: boolean; githubUsername?: string | null; githubUrl?: string | null; linkedinUrl?: string | null; portfolioUrl?: string | null; attestations: Array<{ attestationUid: string; schemaUid: string; type: string; chainId: number; attester: string; createdAt: string; revokedAt?: string | null }> };

type Fields = { name: string; bio: string; skills: string[]; location: string; githubUrl: string; linkedinUrl: string; portfolioUrl: string; role: "CLIENT" | "DEVELOPER" };
const fieldsOf = (profile: Pick<Profile, "name" | "bio" | "skills" | "location" | "githubUrl" | "linkedinUrl" | "portfolioUrl" | "role">): Fields => ({
  name: profile.name ?? "", bio: profile.bio ?? "", skills: profile.skills, location: profile.location ?? "",
  githubUrl: profile.githubUrl ?? "", linkedinUrl: profile.linkedinUrl ?? "", portfolioUrl: profile.portfolioUrl ?? "",
  role: profile.role === "CLIENT" ? "CLIENT" : "DEVELOPER",
});
const sections = [["basic-info", "Basic info", UserRound], ["skills", "Skills", Wrench], ["links", "Links", Link2], ["display-label", "Display label", Tag]] as const satisfies ReadonlyArray<readonly [string, string, LucideIcon]>;
const tabs = [["profile", "Profile", UserRound], ["credentials", "Credentials", Award]] as const satisfies ReadonlyArray<readonly [string, string, LucideIcon]>;

export function ProfileView() {
  const authStore = useAuthStoreApi();
  const authUser = useAuthStore((state) => state.user);
  const authUserId = authUser?.id;
  const authStatus = useAuthStore((state) => state.status);
  const { t, theme, locale } = useUiPreferences();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [form, setForm] = useState(fieldsOf({ skills: [], role: "DEVELOPER" }));
  const [avatar, setAvatar] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useToastState("error");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [, setNotice] = useToastState("success");
  const [saved, setSaved] = useState<Fields | null>(null);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [tab, setTab] = useState<(typeof tabs)[number][0]>("profile");
  const [copied, setCopied] = useState(false);
  const changes = saved ? (Object.keys(form) as Array<keyof Fields>).filter((key) => JSON.stringify(form[key]) !== JSON.stringify(saved[key])).length : 0;
  const dirty = changes > 0;
  const set = <K extends keyof Fields>(key: K) => (value: Fields[K]) => setForm((current) => ({ ...current, [key]: value }));

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // The server stores the avatar when the upload completes; the view then reloads the stored URL.
  const uploadAvatar = async (file: File) => {
    setSaving(true); setError(null); setNotice(null);
    try {
      await uploadFile(await shrinkAvatar(file), "AVATAR");
      const { me } = await graphqlRequest<{ me: Profile | null }>(ME_QUERY);
      setAvatar(me?.avatar ?? "");
      setNotice("Photo updated.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not upload the avatar."); }
    finally { setSaving(false); }
  };

  useEffect(() => {
    if (!authUserId) { setLoading(false); return; }
    let active = true;
    setLoading(true); setError(null); setNotice(null); setFieldErrors({});
    void graphqlRequest<{ me: Profile | null }>(ME_QUERY)
      .then(({ me }) => {
        if (!active || authStore.getState().user?.id !== authUserId) return;
        if (!me || me.id !== authUserId) throw new Error("Could not load your profile.");
        const { credentials, profileScore, ...profileFields } = me;
        setProfile({ ...profileFields, credentials, profileScore }); setAvatar(me.avatar ?? ""); setForm(fieldsOf(me)); setSaved(fieldsOf(me)); setSavedAt(null);
        authStore.setState((state) => state.user ? { user: { ...state.user, ...profileFields } } : state);
      })
      .catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : "Could not load your profile."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [authStore, authUserId, setError, setNotice]);

  const save = async (event: React.FormEvent) => {
    event.preventDefault(); setSaving(true); setError(null); setFieldErrors({}); setNotice(null);
    const sent = form;
    try {
      const result = await graphqlRequest<{ updateProfile: Profile }>(UPDATE_PROFILE, { input: {
        name: form.name.trim() || null, avatar: avatar.trim() || null, bio: form.bio.trim() || null,
        location: form.location.trim() || null,
        ...(profile?.role === "ADMIN" ? {} : { role: form.role }),
        skills: form.skills, githubUrl: form.githubUrl.trim() || null, linkedinUrl: form.linkedinUrl.trim() || null, portfolioUrl: form.portfolioUrl.trim() || null,
      } });
      if (authStore.getState().user?.id !== authUserId) return;
      setProfile((current) => current ? { ...current, ...result.updateProfile } : result.updateProfile);
      authStore.setState((state) => state.user ? { user: { ...state.user, ...result.updateProfile } } : state);
      const stored = fieldsOf(result.updateProfile);
      setForm((current) => (Object.keys(current) as Array<keyof Fields>).reduce((next, key) => JSON.stringify(current[key]) === JSON.stringify(sent[key]) ? next : { ...next, [key]: current[key] }, stored));
      setSaved(stored); setSavedAt(new Date());
      setNotice("Profile saved.");
    } catch (reason) {
      const details = reason instanceof GraphQLRequestError && reason.code === "BAD_USER_INPUT" ? reason.details : null;
      const fields = details && typeof details === "object" && "fieldErrors" in details ? details.fieldErrors : null;
      if (fields && typeof fields === "object" && !Array.isArray(fields)) {
        const entries = Object.entries(fields).filter((entry): entry is [string, string[]] => Array.isArray(entry[1]) && entry[1].every((message: unknown) => typeof message === "string"));
        if (entries.length) setFieldErrors(Object.fromEntries(entries));
        if (!entries.length || entries.some(([field]) => !["name", "avatar", "bio", "skills", "location", "role", "githubUrl", "linkedinUrl", "portfolioUrl"].includes(field))) setError(reason instanceof Error ? reason.message : "Could not save profile.");
      } else setError(reason instanceof Error ? reason.message : "Could not save profile.");
    }
    finally { setSaving(false); }
  };

  if (authStatus === "restoring") return <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8"><div className="h-64 animate-pulse rounded-xl bg-[hsl(var(--card))]" /></main>;
  if (!authUser) return <main className="mx-auto max-w-4xl px-4 py-16"><AuthRequiredPanel title={t("Build your Bloody-Roar profile")} description={t("Connect your wallet to add your skills, GitHub verification, and the information clients see before selecting a developer.")} actionLabel={t("Connect wallet to edit profile")} /></main>;
  if (!profile || profile.id !== authUserId) return <main className="mx-auto max-w-5xl px-4 py-8">{!loading && error ? <p role="alert">{t(error)}</p> : <div className="h-64 animate-pulse rounded-xl bg-[hsl(var(--card))]" />}</main>;

  const updateScore = (profileScore: number) => {
    if (authStore.getState().user?.id !== authUserId) return;
    setProfile((current) => current && current.id === authUserId ? { ...current, profileScore } : current);
  };

  const walletText = profile.walletAddress;
  const shortWallet = `${walletText.slice(0, 6)}…${walletText.slice(-8)}`;
  const shownName = form.name.trim() || shortWallet;
  const copyWallet = () => void navigator.clipboard?.writeText(walletText).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }).catch(() => undefined);
  const card = "scroll-mt-24 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-6";
  const heading = "text-base font-semibold text-[var(--ink)]";
  const sub = "mt-1 mb-4 text-sm text-[var(--ink-3)]";
  const inputCls = "block w-full rounded-lg border border-[hsl(var(--input))] bg-[hsl(var(--background-secondary))] px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--brand)]";
  const strength = saved && [
    ["Display name & avatar", Boolean(saved.name && avatar)],
    ["Write an about", Boolean(saved.bio)],
    ["Add 3+ skills", saved.skills.length >= 3],
    ["Add a GitHub link", Boolean(saved.githubUrl)],
  ] as const;

  return (
    <div className={`br min-h-screen py-8 ${theme === "dark" ? "dark" : ""}`}>
      <main className="mx-auto max-w-6xl space-y-6 px-4 sm:px-6 lg:px-8">
        {loading ? <div className="h-64 animate-pulse rounded-xl bg-[hsl(var(--muted))]" /> : <>
          <section className="flex flex-col items-center gap-5 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:flex-row sm:p-6">
            <label className="group relative h-24 w-24 shrink-0 cursor-pointer rounded-full border border-[var(--line)] bg-[var(--sunk)] focus-within:ring-2 focus-within:ring-[var(--brand)]" title={t("Upload photo")}>
              {avatar
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={avatar} alt="" className="h-full w-full rounded-full object-cover" />
                : <span className="grid h-full w-full place-items-center text-3xl font-bold text-[var(--ink-3)]">{shownName.slice(0, 1).toUpperCase()}</span>}
              <span className="absolute -bottom-1 -right-1 grid h-8 w-8 place-items-center rounded-full border-2 border-[var(--surface)] bg-[var(--cta)] text-[var(--cta-ink)]"><Camera className="h-4 w-4" /></span>
              <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="sr-only" aria-label={t("Upload photo")} disabled={saving} onChange={(event) => { const file = event.target.files?.[0]; if (file) void uploadAvatar(file); event.target.value = ""; }} />
            </label>
            <div className="min-w-0 flex-1 text-center sm:text-left">
              <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                <h1 className="truncate text-2xl font-bold text-[var(--ink)]">{shownName}</h1>
                <span className="badge b-info">{profile.role === "CLIENT" ? t("Client") : profile.role === "ADMIN" ? t("Admin") : t("Developer")}</span>
                {profile.isGithubVerified && <span className="badge b-open"><ShieldCheck className="h-3.5 w-3.5" />@{profile.githubUsername}</span>}
              </div>
              <button type="button" onClick={copyWallet} title={walletText} aria-label={copied ? t("Wallet address copied") : t("Copy wallet address")}
                className="mono inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-xs text-[var(--ink-3)] hover:bg-[var(--surface-2)] hover:text-[var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)] sm:-ml-2">
                {shortWallet}{copied ? <Check className="h-3.5 w-3.5 text-[var(--ok)]" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
              </button>
              <div className="mt-1 flex flex-wrap justify-center gap-x-6 gap-y-1 text-sm sm:justify-start">
                {([[Star, profile.reputationScore.toFixed(2), "/ 5", t("reviewScore")], [Gauge, profile.profileScore.toFixed(2), "/ 1", t("profileScore")], [CircleCheckBig, String(profile.completedTaskCount), "", t("completedTasks")]] as const).map(([Icon, value, unit, label]) =>
                  <span key={label} title={label} className="inline-flex items-center gap-1.5"><Icon className="h-4 w-4 text-[var(--ink-3)]" aria-hidden="true" /><strong className="mono">{value}</strong>{unit && <span className="text-[var(--ink-3)]">{unit}</span>}<span className="sr-only">{label}</span></span>)}
              </div>
            </div>
            <Link href={`/users/${profile.id}`} className="btn btn-o min-h-11"><ExternalLink className="h-4 w-4" aria-hidden="true" />{t("Public profile")}</Link>
          </section>

          <div role="tablist" aria-label={t("Profile sections")} className="flex gap-2 border-b border-[var(--line)]">
            {tabs.map(([id, label, Icon]) => <button key={id} type="button" role="tab" id={`tab-${id}`} aria-controls={`panel-${id}`} aria-selected={tab === id} onClick={() => setTab(id)}
              className={`-mb-px inline-flex min-h-11 items-center gap-2 border-b-2 px-4 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)] ${tab === id ? "border-[var(--ink)] text-[var(--ink)]" : "border-transparent text-[var(--ink-3)] hover:text-[var(--ink)]"}`}><Icon className="h-4 w-4" aria-hidden="true" />{t(label)}</button>)}
          </div>

          <div role="tabpanel" id="panel-profile" aria-labelledby="tab-profile" hidden={tab !== "profile"}>
            <div className="grid gap-6 min-[900px]:grid-cols-[240px_minmax(0,1fr)] min-[900px]:items-start">
              <aside className="space-y-4 min-[900px]:sticky min-[900px]:top-20">
                <nav aria-label={t("Profile form")} className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3">
                  {sections.map(([id, label, Icon]) => <a key={id} href={`#${id}`} className="flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm text-[var(--ink-2)] hover:bg-[var(--surface-2)] hover:text-[var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)]"><Icon className="h-4 w-4 text-[var(--ink-3)]" aria-hidden="true" />{t(label)}</a>)}
                </nav>
                <section className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4">
                  <div className="flex items-baseline justify-between gap-2"><h2 className="text-sm font-semibold">{t("Profile strength")}</h2><span className="mono text-sm">{profile.profileScore.toFixed(2)} / 1</span></div>
                  <div className="mt-3 h-2 overflow-hidden rounded-full bg-[var(--sunk)]"><div className="h-full rounded-full bg-[var(--brand)]" style={{ width: `${Math.min(profile.profileScore, 1) * 100}%` }} /></div>
                  <ul className="mt-3 space-y-2 text-sm">
                    {strength?.map(([label, done]) => <li key={label} className={`flex items-center gap-2 ${done ? "text-[var(--ink)]" : "text-[var(--ink-2)]"}`}>{done ? <Check className="h-4 w-4 text-[var(--ok)]" aria-label={t("Done")} /> : <Circle className="h-4 w-4 text-[var(--ink-3)]" aria-label={t("To do")} />}{t(label)}</li>)}
                    <li className="flex items-center gap-2 text-[var(--ink-3)]"><Circle className="h-4 w-4" aria-label={t("To do")} />{t("Verify eKYC · coming soon")}</li>
                  </ul>
                  <button type="button" onClick={() => setTab("credentials")} className="mt-3 inline-flex min-h-11 items-center gap-1.5 text-left text-sm text-[var(--link)] hover:underline"><Plus className="h-4 w-4" aria-hidden="true" />{t("Add a credential")}</button>
                </section>
              </aside>

              <form onSubmit={save} className="min-w-0 space-y-4">
                <section id="basic-info" className={card}>
                  <h2 className={`${heading} flex items-center gap-2`}><UserRound className="h-4 w-4 text-[var(--ink-3)]" aria-hidden="true" />{t("Basic info")}</h2>
                  <p className={sub}>{t("Shown on your public profile and on bounty applications.")}</p>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label={t("displayName")} error={fieldErrors.name}><Input maxLength={50} value={form.name} onChange={(event) => set("name")(event.target.value)} placeholder={t("namePlaceholder")} /></Field>
                    <Field label={t("locationLabel")} error={fieldErrors.location}><LocationPicker value={form.location} onChange={set("location")} placeholder={t("Search a city or country")} /></Field>
                  </div>
                  <div className="mt-4">
                    <Field label={t("aboutYou")} error={fieldErrors.bio}>
                      <textarea className={`${inputCls} min-h-24`} maxLength={200} value={form.bio} onChange={(event) => set("bio")(event.target.value)} placeholder={t("bioPlaceholder")} />
                      <span className="mono mt-1 block text-right text-xs text-[var(--ink-3)]">{form.bio.length} / 200</span>
                    </Field>
                  </div>
                </section>

                <section id="skills" className={card}>
                  <h2 className={`${heading} flex items-center gap-2`}><Wrench className="h-4 w-4 text-[var(--ink-3)]" aria-hidden="true" />{t("Skills")}</h2>
                  <p className={sub}>{t("Up to 30. Bounties that match your skills notify you.")}</p>
                  <SkillPicker value={form.skills} onChange={set("skills")} max={30} placeholder={t("Type a skill, press Enter")} />
                  {fieldErrors.skills?.map((message) => <span key={message} role="alert" className="mt-1 block text-sm text-[hsl(var(--destructive))]">{t(message)}</span>)}
                </section>

                <section id="links" className={card}>
                  <h2 className={`${heading} mb-4 flex items-center gap-2`}><Link2 className="h-4 w-4 text-[var(--ink-3)]" aria-hidden="true" />{t("Links")}</h2>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label={t("GitHub")} icon={CodeXml} error={fieldErrors.githubUrl}><Input type="url" maxLength={300} value={form.githubUrl} onChange={(event) => set("githubUrl")(event.target.value)} placeholder={t("https://github.com/you")} /></Field>
                    <Field label={t("LinkedIn")} icon={BriefcaseBusiness} error={fieldErrors.linkedinUrl}><Input type="url" maxLength={300} value={form.linkedinUrl} onChange={(event) => set("linkedinUrl")(event.target.value)} placeholder={t("https://linkedin.com/in/you")} /></Field>
                    <div className="sm:col-span-2"><Field label={t("Portfolio")} icon={Globe} error={fieldErrors.portfolioUrl}><Input type="url" maxLength={300} value={form.portfolioUrl} onChange={(event) => set("portfolioUrl")(event.target.value)} placeholder={t("https://your-site.com")} /></Field></div>
                  </div>
                </section>

                {profile.role !== "ADMIN" && <section id="display-label" className={card}>
                  <fieldset>
                    <legend className={`${heading} flex items-center gap-2`}><Tag className="h-4 w-4 text-[var(--ink-3)]" aria-hidden="true" />{t("Display label")}</legend>
                    <p className={sub}>{t("How others see you. Does not change permissions.")}</p>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {([["DEVELOPER", "Developer", "Apply and deliver", CodeXml], ["CLIENT", "Client", "Post bounties and hire", BriefcaseBusiness]] as const).map(([value, label, hint, Icon]) => <label key={value}
                        className={`flex min-h-11 cursor-pointer flex-col rounded-xl border px-4 py-3 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[var(--brand)] ${form.role === value ? "border-2 border-[var(--ink)]" : "border-[var(--line-2)] hover:border-[var(--ink-3)]"}`}>
                        <input type="radio" name="role" value={value} checked={form.role === value} onChange={() => set("role")(value)} className="sr-only" />
                        <span className="flex items-center gap-2 text-sm font-semibold text-[var(--ink)]"><Icon className="h-4 w-4" aria-hidden="true" />{t(label)}</span>
                        <span className="text-sm text-[var(--ink-3)]">{t(hint)}</span>
                      </label>)}
                    </div>
                    {fieldErrors.role?.map((message) => <span key={message} role="alert" className="mt-1 block text-sm text-[hsl(var(--destructive))]">{t(message)}</span>)}
                  </fieldset>
                </section>}

                {profile.role !== "ADMIN" && profile.attestations.length > 0 && <section className={card}>
                  <h2 className={`${heading} mb-4`}>{t("verifiableCredentials")}</h2>
                  <div className="space-y-3">{profile.attestations.map((attestation) => <article key={attestation.attestationUid} className="rounded-lg border border-[hsl(var(--border))] p-3">
                    <div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold">{attestation.type.replaceAll("_", " ")}</span><span className={`rounded-full px-2 py-0.5 text-[10px] ${attestation.revokedAt ? "bg-[hsl(var(--destructive)/0.1)] text-[hsl(var(--destructive))]" : "bg-[hsl(var(--success)/0.1)] text-[hsl(var(--success))]"}`}>{attestation.revokedAt ? t("Revoked") : t("Active")}</span></div>
                    <p className="mt-2 break-all font-mono text-[10px] text-[hsl(var(--foreground-muted))]">{t("UID: {attestationUid}", { attestationUid: attestation.attestationUid })}</p>
                  </article>)}</div>
                </section>}

                <div className="sticky bottom-4 z-10" aria-live="polite">
                  {dirty
                    ? <div className="flex flex-wrap items-center gap-3 rounded-xl bg-[var(--cta)] px-4 py-3 text-[var(--cta-ink)] shadow-lg">
                      <span className="flex-1 text-sm font-medium">{t(changes === 1 ? "1 unsaved change" : "{count} unsaved changes", { count: changes })}</span>
                      <button type="button" disabled={saving} onClick={() => { if (saved) setForm(saved); setFieldErrors({}); }} className="min-h-11 rounded-lg px-4 text-sm font-medium hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)] disabled:opacity-50 inline-flex items-center gap-1.5"><RotateCcw className="h-4 w-4" aria-hidden="true" />{t("Discard")}</button>
                      <Button type="submit" isLoading={saving} className="min-h-11 bg-[var(--cta-ink)] text-[var(--cta)] hover:opacity-90 focus-visible:ring-[var(--brand)]"><Save />{saving ? t("Saving…") : t("saveProfile")}</Button>
                    </div>
                    : <div className="flex items-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-4 py-3 text-sm text-[var(--ink-2)]"><Check className="h-4 w-4 text-[var(--ok)]" aria-hidden="true" />{savedAt ? t("Profile saved · {time}", { time: savedAt.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" }) }) : t("All changes saved")}</div>}
                </div>
              </form>
            </div>
          </div>

          <div role="tabpanel" id="panel-credentials" aria-labelledby="tab-credentials" hidden={tab !== "credentials"}>
            <ProfileCredentials key={profile.id} initialCredentials={profile.credentials} score={profile.profileScore} onScoreChange={updateScore} />
          </div>

        </>}
      </main>
    </div>
  );
}

function Field({ label, icon: Icon, children, error }: { label: string; icon?: LucideIcon; children: React.ReactNode; error?: string[] | undefined }) {
  const { t } = useUiPreferences();
  return <label className="block"><span className="mb-1.5 flex items-center gap-1.5 text-sm font-medium">{Icon && <Icon className="h-4 w-4 text-[var(--ink-3)]" aria-hidden="true" />}{label}</span>{children}{error?.map((message) => <span key={message} role="alert" className="mt-1 block text-sm text-[hsl(var(--destructive))]">{t(message)}</span>)}</label>;
}
