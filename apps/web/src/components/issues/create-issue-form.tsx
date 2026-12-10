"use client";

import { useToastState } from "@/lib/toast";
import { uploadFile } from "@/lib/upload";
import { SkillPicker } from "@/components/ui/skill-picker";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Settings, Rocket, Pencil, Eye, X, ScanSearch, Sparkles } from "lucide-react";
import { ISSUE_CATEGORIES, ISSUE_DIFFICULTY, BOUNTY_MIN_AMOUNT, BOUNTY_MAX_AMOUNT } from "@bloody-roar/shared/constants";
import { graphqlRequest, GraphQLRequestError } from "@/lib/graphql-client";
import { useAuthStore } from "@/lib/store/use-auth-store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AuthRequiredPanel } from "@/components/auth/auth-required-panel";
import { useUiPreferences } from "@/lib/ui-preferences";
import { SourcePanel, type Source } from "@/components/issues/source-panel";
import { TestCasePanel } from "@/components/issues/test-case-panel";

const TOKENS_QUERY = `query ActiveTokens { tokens { id symbol name decimals chainId } }`;
const CREATE_ISSUE = `mutation CreateIssue($input: CreateIssueInput!) {
  createIssue(input: $input) { id title status }
}`;

type Token = { id: string; symbol: string; name: string; decimals: number; chainId: number };
type TokenResponse = { tokens: Token[] };
const MAX_IMAGES = 4;
const ATTACH_ISSUE_FILE = `mutation AttachIssueFile($issue: ID!, $attachment: ID!) { attachIssueFile(issueId: $issue, attachmentId: $attachment) { id } }`;

type CreateResponse = { createIssue: { id: string; title: string; status: string } };
const UPDATE_ISSUE = `mutation UpdateIssue($input: UpdateIssueInput!) { updateIssue(input: $input) { id } }`;
const CHECK_SCOPE = `mutation CheckIssueScope($issueId: String!) { checkIssueScope(issueId: $issueId) { status ambiguities openQuestions difficulty } }`;
const DRAFT_CRITERIA = `mutation DraftCriteria($issueId: String!, $focusFiles: [String!], $hint: String) { generateTestCases(issueId: $issueId, focusFiles: $focusFiles, hint: $hint) { id } }`;
const PUBLISH_ISSUE = `mutation PublishIssue($id: ID!) { publishIssue(id: $id) { id } }`;
type ScopeCheck = { status: "OK" | "AI_UNAVAILABLE"; ambiguities: string[]; openQuestions: string[]; difficulty: string | null };
export const draftStorageKey = (userId: string) => `bloody-roar:new-bounty:${userId}`;
const MAX_FOCUS_FILES = 3;
const MAX_HINT = 500;
const STEPS = ["Describe", "Source and criteria", "Review and publish"] as const;

const CATEGORY_NAMES: Record<(typeof ISSUE_CATEGORIES)[number], string> = {
  BUG_FIX: "Bug fix",
  FEATURE: "Feature",
  SMART_CONTRACT: "Smart contract",
  AUDIT: "Security audit",
  UI_UX: "UI / UX",
  DATA_SCIENCE: "Data science",
  DEVOPS: "DevOps",
  DOCUMENTATION: "Documentation",
  OTHER: "Other",
};

export function CreateIssueForm() {
  const userId = useAuthStore((state) => state.user?.id);
  return <IssueWizard key={userId ?? "guest"} />;
}

function IssueWizard() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const user = useAuthStore((state) => state.user);
  const authStatus = useAuthStore((state) => state.status);
  const { t, theme } = useUiPreferences();

  const categoryNames = CATEGORY_NAMES;

  const [tokens, setTokens] = useState<Token[]>([]);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<(typeof ISSUE_CATEGORIES)[number]>("BUG_FIX");
  const [amount, setAmount] = useState(100);
  const [tokenId, setTokenId] = useState("");
  const [skills, setSkills] = useState<string[]>([]);
  const [difficulty, setDifficulty] = useState<(typeof ISSUE_DIFFICULTY)[number] | "">("Hard");
  const [timeEstimate, setTimeEstimate] = useState("");
  const [deadline, setDeadline] = useState("");
  const [githubRepo, setGithubRepo] = useState("");
  const [editorTab, setEditorTab] = useState<"write" | "preview">("write");
  const [loadingTokens, setLoadingTokens] = useState(true);
  const [saving, setSaving] = useState(false);
  const [imageFiles, setImageFiles] = useState<File[]>([]);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [step, setStep] = useState(1);
  const [savedInput, setSavedInput] = useState<string | null>(null);
  const [restored, setRestored] = useState(false);
  const [scope, setScope] = useState<ScopeCheck | null>(null);
  const [checkingScope, setCheckingScope] = useState(false);
  const [source, setSource] = useState<Source | null>(null);
  const [focusFiles, setFocusFiles] = useState<string[]>([]);
  const [fileFilter, setFileFilter] = useState("");
  const [hint, setHint] = useState("");
  const [drafting, setDrafting] = useState(false);
  const [draftState, setDraftState] = useState<"idle" | "done" | "unavailable">("idle");
  const [criteriaKey, setCriteriaKey] = useState(0);
  const [approvedCount, setApprovedCount] = useState<number | null>(null);
  const [executable, setExecutable] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);
  const previews = useMemo(() => imageFiles.map((file) => URL.createObjectURL(file)), [imageFiles]);
  useEffect(() => () => previews.forEach((url) => URL.revokeObjectURL(url)), [previews]);
  const [, setError] = useToastState("error");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const validateField = (event: React.SyntheticEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const field = event.currentTarget;
    const messages: Record<string, string> = {
      "issue-title": "Title must contain 10–120 characters.",
      "issue-description": "Scope must contain 30–5000 characters.",
      "bounty-amount": `Reward must be between ${BOUNTY_MIN_AMOUNT} and ${BOUNTY_MAX_AMOUNT}.`,
      deadline: "Deadline must be tomorrow or later.",
    };
    setFieldErrors((current) => ({ ...current, [field.id]: field.validity.valid ? "" : messages[field.id] ?? field.validationMessage }));
  };

  useEffect(() => {
    let active = true;
    void graphqlRequest<TokenResponse>(TOKENS_QUERY)
      .then((result) => {
        if (!active) return;
        setTokens(result.tokens);
        setTokenId(result.tokens[0]?.id ?? "");
      })
      .catch((reason) => {
        if (active) setError(reason instanceof Error ? reason.message : "Could not load bounty tokens.");
      })
      .finally(() => {
        if (active) setLoadingTokens(false);
      });
    return () => {
      active = false;
    };
  }, [setError]);

  const storageKey = user?.id ? draftStorageKey(user.id) : null;

  useEffect(() => {
    if (!storageKey) return;
    try {
      const saved = JSON.parse(window.localStorage.getItem(storageKey) ?? "null");
      if (saved && typeof saved === "object") {
        if (typeof saved.title === "string") setTitle(saved.title);
        if (typeof saved.description === "string") setDescription(saved.description);
        if (ISSUE_CATEGORIES.includes(saved.category)) setCategory(saved.category);
        if (typeof saved.amount === "number") setAmount(saved.amount);
        if (Array.isArray(saved.skills)) setSkills(saved.skills.filter((skill: unknown) => typeof skill === "string"));
        if (saved.difficulty === "" || ISSUE_DIFFICULTY.includes(saved.difficulty)) setDifficulty(saved.difficulty);
        if (typeof saved.timeEstimate === "string") setTimeEstimate(saved.timeEstimate);
        if (typeof saved.deadline === "string") setDeadline(saved.deadline);
        if (typeof saved.githubRepo === "string") setGithubRepo(saved.githubRepo);
        if (typeof saved.draftId === "string") setCreatedId(saved.draftId);
        if (typeof saved.savedInput === "string") setSavedInput(saved.savedInput);
      }
    } catch {
      window.localStorage.removeItem(storageKey);
    }
    setRestored(true);
  }, [storageKey]);

  useEffect(() => {
    if (!restored || !storageKey) return;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify({ title, description, category, amount, skills, difficulty, timeEstimate, deadline, githubRepo, draftId: createdId, savedInput }));
    } catch {
      return;
    }
  }, [restored, storageKey, title, description, category, amount, skills, difficulty, timeEstimate, deadline, githubRepo, createdId, savedInput]);

  const addImages = (files: File[]) => {
    const picked = files.filter((file) => file.type.startsWith("image/") && file.size <= 5 * 1024 * 1024);
    if (picked.length < files.length) setError("Only images up to 5 MB can be attached.");
    setImageFiles((current) => [...current, ...picked].slice(0, MAX_IMAGES));
  };

  const saveDraft = async () => {
    if (title.trim().length < 10 || title.trim().length > 120) {
      setFieldErrors((current) => ({ ...current, "issue-title": "Title must contain 10–120 characters." }));
      document.getElementById("issue-title")?.focus();
      return null;
    }
    if (description.trim().length < 30) {
      setEditorTab("write");
      setFieldErrors((current) => ({ ...current, "issue-description": "Scope must contain 30–5000 characters." }));
      return null;
    }
    const input = {
      title: title.trim(),
      description: description.trim(),
      category,
      bountyAmount: String(amount),
      tokenId,
      requiredSkills: skills,
      ...(difficulty ? { difficulty } : {}),
      ...(timeEstimate.trim() ? { timeEstimate: timeEstimate.trim() } : {}),
      ...(deadline ? { expiresAt: new Date(`${deadline}T23:59:59`).toISOString() } : {}),
      ...(githubRepo.trim() ? { githubRepo: githubRepo.trim() } : {}),
    };
    const serialized = JSON.stringify(input);
    if (createdId && serialized === savedInput && imageFiles.length === 0) return createdId;
    setError(null);
    setSaving(true);
    try {
      const id = createdId
        ? (await graphqlRequest<{ updateIssue: { id: string } | null }>(UPDATE_ISSUE, { input: { id: createdId, ...input } })).updateIssue?.id
        : (await graphqlRequest<CreateResponse>(CREATE_ISSUE, { input: { ...input, isDraft: true } })).createIssue.id;
      if (!id) {
        setCreatedId(null);
        setSavedInput(null);
        setError("This draft no longer exists. Continue again to start a new one.");
        return null;
      }
      setCreatedId(id);
      setSavedInput(serialized);
      const failed: string[] = [];
      for (const file of imageFiles) {
        try {
          const { attachmentId } = await uploadFile(file, "ISSUE_IMAGE");
          await graphqlRequest(ATTACH_ISSUE_FILE, { issue: id, attachment: attachmentId });
        } catch {
          failed.push(file.name);
        }
      }
      setImageFiles([]);
      if (failed.length) setError(`Draft saved, but these images failed to upload: ${failed.join(", ")}.`);
      return id;
    } catch (reason) {
      if (reason instanceof GraphQLRequestError && ["FORBIDDEN", "NOT_FOUND", "ISSUE_NOT_EDITABLE"].includes(reason.code ?? "")) {
        setCreatedId(null);
        setSavedInput(null);
        setError("This draft can no longer be edited. Continue again to start a new one.");
        return null;
      }
      setError(reason instanceof Error ? reason.message : "Could not save the draft.");
      return null;
    } finally {
      setSaving(false);
    }
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (await saveDraft()) setStep(2);
  };

  const checkScope = async () => {
    const id = await saveDraft();
    if (!id) return;
    setCheckingScope(true);
    setScope(null);
    try {
      setScope((await graphqlRequest<{ checkIssueScope: ScopeCheck }>(CHECK_SCOPE, { issueId: id })).checkIssueScope);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not check the scope.");
    } finally {
      setCheckingScope(false);
    }
  };

  const draftCriteria = async () => {
    if (!createdId) return;
    setDrafting(true);
    setDraftState("idle");
    setError(null);
    try {
      await graphqlRequest(DRAFT_CRITERIA, { issueId: createdId, focusFiles: focusFiles.length ? focusFiles : null, hint: hint.trim() || null });
      setDraftState("done");
      setCriteriaKey((key) => key + 1);
    } catch (reason) {
      if (reason instanceof GraphQLRequestError && reason.code === "AI_UNAVAILABLE") setDraftState("unavailable");
      else if (reason instanceof GraphQLRequestError && reason.code === "BUG_BRIEF_REQUIRED") setError("This bug fix has runnable source. Continue to the next step and fill in the bug brief, and AI will write runnable tests from it.");
      else setError(reason instanceof Error ? reason.message : "Could not draft criteria.");
    } finally {
      setDrafting(false);
    }
  };

  const publish = async () => {
    if (!createdId) return;
    setPublishing(true);
    setPublishError(null);
    try {
      await graphqlRequest(PUBLISH_ISSUE, { id: createdId });
      if (storageKey) window.localStorage.removeItem(storageKey);
      void queryClient.invalidateQueries({ queryKey: ["marketplace-issues"] });
      router.push(`/issues/${createdId}`);
    } catch (reason) {
      setPublishError(reason instanceof Error ? reason.message : "Could not publish the bounty.");
    } finally {
      setPublishing(false);
    }
  };

  const toggleFocusFile = (path: string) => setFocusFiles((current) => current.includes(path) ? current.filter((item) => item !== path) : current.length < MAX_FOCUS_FILES ? [...current, path] : current);
  const visibleFiles = (source?.fileTree ?? []).filter((file) => file.path.toLowerCase().includes(fileFilter.trim().toLowerCase())).slice(0, 200);
  const publishBlocked = !createdId ? "Save the draft in step 1 first." : approvedCount === null ? "Loading acceptance criteria…" : null;

  if (authStatus === "restoring") {
    return (
      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="h-7 w-32 animate-pulse rounded bg-[var(--sunk)]" />
        <div className="mt-5 h-[36rem] animate-pulse rounded-xl bg-[var(--surface)]" />
      </main>
    );
  }

  if (!user) {
    return (
      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8 animate-fade-in">
        <Link
          href="/marketplace"
          className="inline-flex items-center gap-2 text-sm text-[var(--ink-2)] hover:text-[var(--ink)]"
        >
          <ArrowLeft className="h-4 w-4" /> {t("marketplace")}
        </Link>
        <div className="mt-5 form">
          <p className="lab" style={{ color: "var(--brand)" }}>
            {t("createBounty")}
          </p>
          <h1 className="h1" style={{ fontSize: 28, marginTop: 4 }}>
            {t("describeWork")}
          </h1>
          <div className="mt-6">
            <AuthRequiredPanel
              title={t("connectBeforePosting")}
              description={t("walletSessionPurpose")}
              actionLabel={t("connectWallet")}
            />
          </div>
        </div>
      </main>
    );
  }

  if (user.role === "ADMIN") {
    return (
      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8">
        <Link
          href="/marketplace"
          className="inline-flex items-center gap-2 text-sm text-[var(--ink-2)] hover:text-[var(--ink)]"
        >
          <ArrowLeft className="h-4 w-4" /> {t("marketplace")}
        </Link>
        <section className="mt-5 form">
          <h1 className="h1" style={{ fontSize: 24, marginTop: 4 }}>
            {t("adminCannotCreateIssue")}
          </h1>
          <Button asChild className="mt-5" style={{ alignSelf: "flex-start" }}>
            <Link href="/profile"><Settings />{t("openProfileSettings")}</Link>
          </Button>
        </section>
      </main>
    );
  }

  return (
    <div className={`br min-h-screen py-6 ${theme === "dark" ? "dark" : ""}`}>
      <main className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 animate-fade-in" style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div style={{ fontSize: "12.5px", color: "var(--ink-3)" }}>
        <Link href="/dashboard" style={{ color: "var(--ink-2)" }}>
          My bounties
        </Link>{" "}
        / New bounty · draft
      </div>

      <div className="ph">
        <div>
          <h1 className="h1">Post a bounty</h1>
          <p className="sub">
            Publishing is free and needs no signature. You sign only when you fund a selected developer.
            By publishing you agree that the developer keeps a non-exclusive licence to reuse their fix.
          </p>
        </div>
      </div>

      <ol className="stepper" aria-label="Steps">
        {STEPS.map((label, index) => {
          const number = index + 1;
          const reachable = number === 1 || Boolean(createdId);
          return (
            <li key={label} className={step === number ? "on" : step > number ? "done" : ""} aria-current={step === number ? "step" : undefined}>
              <button type="button" disabled={!reachable || step === number} onClick={() => setStep(number)} style={{ display: "flex", alignItems: "center", gap: 8, background: "none", border: 0, padding: 0, color: "inherit", font: "inherit", cursor: reachable ? "pointer" : "default" }}>
                <span className="n">{number}</span>{label}
              </button>
            </li>
          );
        })}
      </ol>

      {step === 1 && <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 20 }}>
        {/* Section 1: Basics */}
        <section className="form">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h2 style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>Basics</h2>
          </div>

          <div className="field">
            <label htmlFor="issue-title">{t("titleLabel")}</label>
            <Input
              id="issue-title"
              className="inp"
              required
              minLength={10}
              maxLength={120}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={validateField}
              onInvalid={validateField}
              placeholder="e.g. Fix reentrancy in StakingVault.withdraw()"
            />
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span className="hint">{t("titleHint")}</span>
              <span className="hint mono">{title.length} / 120</span>
            </div>
            {fieldErrors["issue-title"] && <span role="alert" className="err">{fieldErrors["issue-title"]}</span>}
          </div>

          <div className="two">
            <div className="field">
              <label htmlFor="issue-category">{t("categoryLabel")}</label>
              <select
                id="issue-category"
                className="inp"
                value={category}
                onChange={(e) => setCategory(e.target.value as typeof category)}
              >
                {ISSUE_CATEGORIES.map((val) => (
                  <option key={val} value={val}>
                    {categoryNames[val]}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <span className="flab">{t("difficultyLabel")}</span>
              <div className="seg" role="radiogroup">
                {ISSUE_DIFFICULTY.map((diff) => (
                  <button
                    key={diff}
                    type="button"
                    role="radio"
                    aria-checked={difficulty === diff}
                    className={difficulty === diff ? "on" : ""}
                    onClick={() => setDifficulty(diff)}
                  >
                    {diff}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="field">
            <label htmlFor="required-skills">{t("skillsLabel")}</label>
            <SkillPicker id="required-skills" value={skills} onChange={setSkills} max={10} placeholder={t("skillsPlaceholder")} />
            <span className="hint">Up to 10 skills. Developers who match will be notified.</span>
          </div>
        </section>

        {/* Section 2: Scope & Acceptance Criteria */}
        <section className="form">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h2 style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>Scope</h2>
          </div>

          <div className="field">
            <label htmlFor="issue-description">{t("descriptionLabel")}</label>
            <div className="editor">
              <div className="ed-bar" role="toolbar" aria-label="Formatting">
                <button
                  type="button"
                  aria-label="Bold"
                  onClick={() => setDescription((prev) => `${prev}**bold**`)}
                >
                  B
                </button>
                <button
                  type="button"
                  aria-label="Italic"
                  style={{ fontStyle: "italic" }}
                  onClick={() => setDescription((prev) => `${prev}*italic*`)}
                >
                  I
                </button>
                <button
                  type="button"
                  aria-label="Inline code"
                  className="mono"
                  onClick={() => setDescription((prev) => `${prev}\`code\``)}
                >
                  &lt;/&gt;
                </button>
                <button
                  type="button"
                  aria-label="Code block"
                  className="mono"
                  onClick={() => setDescription((prev) => `${prev}\n\`\`\`\n// code\n\`\`\`\n`)}
                >
                  &#123; &#125;
                </button>
                <div className="ed-tabs" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    className={editorTab === "write" ? "on" : ""}
                    onClick={() => setEditorTab("write")}
                  ><Pencil aria-hidden="true" />
                    Write
                  </button>
                  <button
                    type="button"
                    role="tab"
                    className={editorTab === "preview" ? "on" : ""}
                    onClick={() => setEditorTab("preview")}
                  ><Eye aria-hidden="true" />
                    Preview
                  </button>
                </div>
              </div>

              {editorTab === "write" ? (
                <textarea
                  id="issue-description"
                  className="ed-area"
                  required
                  minLength={30}
                  maxLength={5000}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  onBlur={validateField}
                  onInvalid={validateField}
                  onPaste={(e) => {
                    // Pasted screenshots join the bounty's images; plain-text paste is untouched.
                    const images = Array.from(e.clipboardData.files).filter((file) => file.type.startsWith("image/"));
                    if (images.length) { e.preventDefault(); addImages(images); }
                  }}
                  placeholder="## Problem&#10;Describe the vulnerability or feature...&#10;&#10;## Acceptance criteria&#10;- Passes all tests on main&#10;- CEI checks-effects-interactions applied"
                />
              ) : (
                <div className="ed-area" style={{ whiteSpace: "pre-wrap", color: "var(--ink-2)" }}>
                  {description || "No description provided yet."}
                </div>
              )}

              <div className="ed-foot">
                <span>Markdown supported</span>
                <span className="mono">{description.length} / 5000</span>
              </div>
            </div>
            {fieldErrors["issue-description"] && <span role="alert" className="err">{fieldErrors["issue-description"]}</span>}
        <div style={{ marginTop: 12 }}>
          <label style={{ fontSize: 13 }}>
            Images (optional, up to {MAX_IMAGES})
            <input
              type="file"
              accept="image/*"
              multiple
              style={{ display: "block", marginTop: 6 }}
              onChange={(e) => {
                addImages(Array.from(e.target.files ?? []));
                e.target.value = "";
              }}
            />
          </label>
          <p style={{ fontSize: 12, color: "var(--ink-3)", marginTop: 4 }}>Images only, 5 MB each. Paste a screenshot into the box above, or choose files. The first image is the cover in the marketplace.</p>
          {previews.length > 0 && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
              {previews.map((url, index) => (
                <div key={url} style={{ position: "relative" }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={url} alt={imageFiles[index]?.name ?? ""} style={{ width: 96, height: 72, objectFit: "cover", borderRadius: 6, border: "1px solid var(--line)" }} />
                  <button type="button" aria-label="Remove image" onClick={() => setImageFiles((current) => current.filter((_, i) => i !== index))} style={{ position: "absolute", top: 2, right: 2, background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 4, fontSize: 11, lineHeight: "16px", width: 18, cursor: "pointer" }}><X aria-hidden="true" className="mx-auto block size-3" /></button>
                </div>
              ))}
            </div>
          )}
        </div>

          </div>
        </section>

        {/* Section 3: Budget & Deadlines */}
        <section className="form">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h2 style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>Budget &amp; deadlines</h2>
          </div>

          <div className="two">
            <div className="field">
              <label htmlFor="bounty-amount">{t("bountyAmount")}</label>
              <Input
                id="bounty-amount"
                className="inp"
                required
                type="number"
                min={BOUNTY_MIN_AMOUNT}
                max={BOUNTY_MAX_AMOUNT}
                step="any"
                value={amount}
                onChange={(e) => setAmount(Number(e.target.value))}
                onBlur={validateField}
                onInvalid={validateField}
              />
              <span className="hint">
                {t("allowedRange")}: {BOUNTY_MIN_AMOUNT.toLocaleString()}–{BOUNTY_MAX_AMOUNT.toLocaleString()} tokens.
              </span>
              {fieldErrors["bounty-amount"] && <span role="alert" className="err">{fieldErrors["bounty-amount"]}</span>}
            </div>

            <div className="field">
              <label htmlFor="bounty-token">{t("rewardToken")}</label>
              <select
                id="bounty-token"
                className="inp"
                required
                value={tokenId}
                onChange={(e) => setTokenId(e.target.value)}
                disabled={loadingTokens || tokens.length === 0}
              >
                {tokens.length === 0 && <option value="">No supported tokens available</option>}
                {tokens.map((token) => (
                  <option key={token.id} value={token.id}>
                    {token.symbol} · {token.name}
                  </option>
                ))}
              </select>
              <span className="hint">{t("tokenWhitelist")}</span>
            </div>
          </div>

          <div className="two">
            <div className="field">
              <label htmlFor="time-estimate">{t("estimatedDuration")}</label>
              <Input
                id="time-estimate"
                className="inp"
                maxLength={50}
                value={timeEstimate}
                onChange={(e) => setTimeEstimate(e.target.value)}
                placeholder="e.g. 3 days"
              />
            </div>

            <div className="field">
              <label htmlFor="deadline">{t("applicationDeadline")}</label>
              <Input
                id="deadline"
                className="inp"
                type="date"
                min={new Date(Date.now() + 86400000).toISOString().slice(0, 10)}
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
                onBlur={validateField}
                onInvalid={validateField}
              />
              {fieldErrors.deadline && <span role="alert" className="err">{fieldErrors.deadline}</span>}
            </div>
          </div>

          <div className="field">
            <label htmlFor="github-repo">{t("githubRepository")}</label>
            <Input
              id="github-repo"
              className="inp"
              type="url"
              value={githubRepo}
              onChange={(e) => setGithubRepo(e.target.value)}
              placeholder="https://github.com/org/repository"
            />
          </div>
        </section>

        {scope && <section className="form" aria-live="polite">
          <h2 style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>Scope check</h2>
          {scope.status === "AI_UNAVAILABLE" ? <p className="hint">AI is unavailable right now. You can still continue.</p> : <>
            {scope.difficulty && <p style={{ fontSize: 13 }}>Suggested difficulty: {scope.difficulty}</p>}
            {scope.ambiguities.length > 0 && <><p style={{ fontSize: 13, fontWeight: 600 }}>Unclear parts</p><ul style={{ paddingLeft: 18, fontSize: 13 }}>{scope.ambiguities.map((item, index) => <li key={index}>{item}</li>)}</ul></>}
            {scope.openQuestions.length > 0 && <><p style={{ fontSize: 13, fontWeight: 600 }}>Questions a developer may ask</p><ul style={{ paddingLeft: 18, fontSize: 13 }}>{scope.openQuestions.map((item, index) => <li key={index}>{item}</li>)}</ul></>}
            {scope.ambiguities.length === 0 && scope.openQuestions.length === 0 && <p style={{ fontSize: 13 }}>The scope looks clear.</p>}
          </>}
        </section>}

        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, justifyContent: "space-between", alignItems: "center", paddingTop: 8 }}>
          <Button asChild variant="outline">
            <Link href="/marketplace"><ArrowLeft />{t("cancel")}</Link>
          </Button>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            <Button type="button" variant="outline" isLoading={checkingScope} disabled={saving || checkingScope || !tokenId} onClick={() => void checkScope()}>
              <ScanSearch />Check my scope
            </Button>
            <Button type="submit" isLoading={saving && !checkingScope} disabled={!tokenId || loadingTokens || saving}>
              Continue<ArrowRight />
            </Button>
          </div>
        </div>
      </form>}

      {step === 2 && createdId && <>
        <SourcePanel issueId={createdId} repository={githubRepo.trim() || null} editable onSourceChange={setSource} />

        <section className="form" aria-labelledby="criteria-ai-heading">
          <h2 id="criteria-ai-heading" style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>Draft criteria with AI</h2>
          <p className="hint">Pick up to {MAX_FOCUS_FILES} files the work touches and add a short note. AI drafts acceptance criteria you review in the next step.</p>

          {source?.status === "READY" && (source.fileTree?.length ?? 0) > 0 ? <div className="field">
            <label htmlFor="focus-filter">Files to focus on ({focusFiles.length} / {MAX_FOCUS_FILES})</label>
            <Input id="focus-filter" className="inp" placeholder="Filter files" value={fileFilter} onChange={(e) => setFileFilter(e.target.value)} />
            <ul style={{ maxHeight: 220, overflow: "auto", border: "1px solid var(--line)", borderRadius: 6, padding: 6, margin: 0, listStyle: "none" }}>
              {visibleFiles.map((file) => {
                const checked = focusFiles.includes(file.path);
                return <li key={file.path}>
                  <label className="mono" style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 12, padding: "3px 4px", wordBreak: "break-all" }}>
                    <input type="checkbox" checked={checked} disabled={!checked && focusFiles.length >= MAX_FOCUS_FILES} onChange={() => toggleFocusFile(file.path)} />
                    {file.path}
                  </label>
                </li>;
              })}
              {visibleFiles.length === 0 && <li className="hint">No files match.</li>}
            </ul>
          </div> : <p className="hint">{source && source.status !== "READY" ? "Choosing files is available once the source is ready." : "Add a source above to choose files. You can also draft criteria from the description alone."}</p>}

          <div className="field">
            <label htmlFor="criteria-hint">Note for AI (optional)</label>
            <textarea id="criteria-hint" className="inp" rows={3} maxLength={MAX_HINT} value={hint} onChange={(e) => setHint(e.target.value)} placeholder="e.g. The fee must round half up to two decimals." style={{ height: "auto", paddingTop: 8 }} />
            <span className="hint mono">{hint.length} / {MAX_HINT}</span>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
            <Button type="button" variant="outline" isLoading={drafting} disabled={drafting} onClick={() => void draftCriteria()}>
              <Sparkles />{drafting ? "Drafting…" : "Draft criteria with AI"}
            </Button>
            {draftState === "done" && <span role="status" className="badge b-open">Drafts ready to review in the next step</span>}
            {draftState === "unavailable" && <span role="status" className="badge b-prog">AI unavailable. Add criteria by hand in the next step.</span>}
          </div>
        </section>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, justifyContent: "space-between" }}>
          <Button type="button" variant="outline" onClick={() => setStep(1)}><ArrowLeft />Back</Button>
          <Button type="button" onClick={() => setStep(3)}>Continue<ArrowRight /></Button>
        </div>
      </>}

      {step === 3 && createdId && <>
        <TestCasePanel key={criteriaKey} issueId={createdId} owner issueStatus="OPEN" category={category} source={source} onExecutableChange={setExecutable} onApprovedCountChange={setApprovedCount} />

        {approvedCount !== null && !executable && <div className="banner" role="note">This bounty has no automated checks. Submissions will be reviewed by hand.</div>}

        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, justifyContent: "space-between", alignItems: "center" }}>
          <Button type="button" variant="outline" onClick={() => setStep(2)}><ArrowLeft />Back</Button>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", justifyContent: "flex-end" }}>
            {(publishBlocked || publishError) && <span id="publish-reason" role={publishError ? "alert" : "status"} style={{ fontSize: 12.5, color: publishError ? "var(--bad)" : "var(--ink-3)" }}>{publishError ?? publishBlocked}</span>}
            <Button type="button" isLoading={publishing} disabled={Boolean(publishBlocked) || publishing} aria-describedby={publishBlocked || publishError ? "publish-reason" : undefined} onClick={() => void publish()}>
              <Rocket />Publish bounty
            </Button>
          </div>
        </div>
      </>}
    </main>
  </div>
  );
}
