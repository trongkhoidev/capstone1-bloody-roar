"use client";

import { useToastState } from "@/lib/toast";
import { uploadFile } from "@/lib/upload";
import { SkillPicker } from "@/components/ui/skill-picker";
import { DescriptionMarkdown } from "@/components/ui/description-markdown";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Settings, Rocket, Pencil, Eye, X, ScanSearch, Sparkles } from "lucide-react";
import { ISSUE_CATEGORIES, ISSUE_DIFFICULTY, BOUNTY_MIN_AMOUNT, BOUNTY_MAX_AMOUNT } from "@bloody-roar/shared/constants";
import { acceptanceCriteria } from "@bloody-roar/shared/testgen/focus";
import { graphqlRequest, GraphQLRequestError } from "@/lib/graphql-client";
import { useAuthStore } from "@/lib/store/use-auth-store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AuthRequiredPanel } from "@/components/auth/auth-required-panel";
import { useUiPreferences } from "@/lib/ui-preferences";
import { SourcePanel, SOURCE_QUERY, type Source } from "@/components/issues/source-panel";
import { TestCasePanel } from "@/components/issues/test-case-panel";

const TOKENS_QUERY = `query ActiveTokens { tokens { id symbol name decimals chainId } }`;
const CREATE_ISSUE = `mutation CreateIssue($input: CreateIssueInput!) {
  createIssue(input: $input) { id title status }
}`;

type Token = { id: string; symbol: string; name: string; decimals: number; chainId: number };
type TokenResponse = { tokens: Token[] };
const MAX_IMAGES = 4;
const ATTACH_ISSUE_FILE = `mutation AttachIssueFile($issue: ID!, $attachment: ID!) { attachIssueFile(issueId: $issue, attachmentId: $attachment) { id } }`;

const SIMILAR_ISSUES = `query SimilarIssues($title: String!, $description: String!, $githubRepo: String) {
  similarIssues(title: $title, description: $description, githubRepo: $githubRepo) { id title status verdict mine }
}`;
type SimilarIssue = { id: string; title: string; status: string; verdict: "DUPLICATE" | "RELATED" | "SIMILAR_WORDING"; mine: boolean };
const STATUS_LABELS: Record<string, string> = { OPEN: "Open", AWAITING_FUNDING: "Developer selected", IN_PROGRESS: "In progress", COMPLETED: "Solved" };
const VERDICT_LABELS = { DUPLICATE: "Possible duplicate", RELATED: "Related problem", SIMILAR_WORDING: "Similar wording" };

type CreateResponse = { createIssue: { id: string; title: string; status: string } };
const UPDATE_ISSUE = `mutation UpdateIssue($input: UpdateIssueInput!) { updateIssue(input: $input) { id } }`;
const CHECK_SCOPE = `mutation CheckIssueScope($issueId: String!) { checkIssueScope(issueId: $issueId) { status ambiguities openQuestions difficulty } }`;
const DRAFT_CRITERIA = `mutation DraftCriteria($issueId: String!, $hint: String) { generateTestCases(issueId: $issueId, hint: $hint) { id } }`;
const DRAFT_IMAGES = `query DraftImages($id: ID!) { issue(id: $id) { attachments { id fileName fileUrl } } }`;
const DETACH_IMAGE = `mutation DetachIssueImage($issue: ID!, $attachment: ID!) { detachIssueImage(issueId: $issue, attachmentId: $attachment) }`;
const PUBLISH_ISSUE = `mutation PublishIssue($id: ID!) { publishIssue(id: $id) { id } }`;
type ScopeCheck = { status: "OK" | "AI_UNAVAILABLE"; ambiguities: string[]; openQuestions: string[]; difficulty: string | null };
export const draftStorageKey = (userId: string) => `bloody-roar:new-bounty:${userId}`;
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
  const [fresh, setFresh] = useState(0);
  return <IssueWizard key={`${userId ?? "guest"}:${fresh}`} onDiscard={() => setFresh((n) => n + 1)} />;
}

function IssueWizard({ onDiscard }: { onDiscard: () => void }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const user = useAuthStore((state) => state.user);
  const authStatus = useAuthStore((state) => state.status);
  const { rich, t, theme } = useUiPreferences();

  const categoryNames = CATEGORY_NAMES;

  const [tokens, setTokens] = useState<Token[]>([]);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [criteria, setCriteria] = useState("");
  const [category, setCategory] = useState<(typeof ISSUE_CATEGORIES)[number]>("BUG_FIX");
  const [amount, setAmount] = useState("100");
  const [tokenId, setTokenId] = useState("");
  const [skills, setSkills] = useState<string[]>([]);
  const [difficulty, setDifficulty] = useState<(typeof ISSUE_DIFFICULTY)[number] | "">("");
  const [timeEstimate, setTimeEstimate] = useState("");
  const [deadline, setDeadline] = useState("");
  const [githubRepo, setGithubRepo] = useState("");
  const [editorTab, setEditorTab] = useState<"write" | "preview">("write");
  const [loadingTokens, setLoadingTokens] = useState(true);
  const [saving, setSaving] = useState(false);
  const [imageFiles, setImageFiles] = useState<File[]>([]);
  const [savedImages, setSavedImages] = useState<Array<{ id: string; fileName: string; fileUrl: string }>>([]);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [step, setStep] = useState(1);
  const [savedInput, setSavedInput] = useState<string | null>(null);
  const [restored, setRestored] = useState(false);
  const [scope, setScope] = useState<ScopeCheck | null>(null);
  const [checkingScope, setCheckingScope] = useState(false);
  const [source, setSource] = useState<Source | null>(null);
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
  const [imageError, setImageError] = useState<string | null>(null);
  const [reportedErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [similar, setSimilar] = useState<SimilarIssue[]>([]);
  const checkedDraft = useRef("");
  const criteriaLines = criteria.split("\n").map((line) => line.trim().replace(/^(?:[-*+]|\d+[.)])\s+/, "")).filter(Boolean);
  const descriptionHasCriteria = acceptanceCriteria(description).length > 0;
  const submittedDescription = description.trim() + (criteriaLines.length && !descriptionHasCriteria
    ? `\n\n## Acceptance criteria\n${criteriaLines.map((line) => `- ${line}`).join("\n")}`
    : "");
  const selectedToken = tokens.find((token) => token.id === tokenId);
  const minDeadline = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const amountValid = /^\d+(?:\.\d+)?$/.test(amount)
    && Number(amount) >= BOUNTY_MIN_AMOUNT && Number(amount) <= BOUNTY_MAX_AMOUNT
    && (amount.split(".")[1]?.length ?? 0) <= (selectedToken?.decimals ?? 0);
  const amountError = `Reward must be between ${BOUNTY_MIN_AMOUNT} and ${BOUNTY_MAX_AMOUNT} with at most ${selectedToken?.decimals ?? 0} decimal places.`;

  const repoValid = !githubRepo.trim() || (githubRepo.trim().startsWith("https://github.com/") && githubRepo.trim().length <= 200);
  const fieldValid: Record<string, boolean> = {
    "issue-title": title.trim().length >= 10 && title.trim().length <= 120,
    "issue-description": description.trim().length >= 30,
    "issue-criteria": descriptionHasCriteria || (criteriaLines.length <= 20 && submittedDescription.length <= 5000),
    "bounty-amount": amountValid,
    deadline: !deadline || deadline >= minDeadline,
    "github-repo": repoValid,
  };
  const fieldErrors = Object.fromEntries(Object.entries(reportedErrors).filter(([field]) => !fieldValid[field]));

  const validateField = (event: React.SyntheticEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const field = event.currentTarget;
    const messages: Record<string, string> = {
      "issue-title": "Title must contain 10–120 characters.",
      "issue-description": "Scope must contain 30–5000 characters.",
      "bounty-amount": amountError,
      deadline: "Deadline must be tomorrow or later.",
      "github-repo": "Enter a full repository URL, such as https://github.com/owner/repo.",
    };
    setFieldErrors((current) => ({ ...current, [field.id]: field.validity.valid && fieldValid[field.id] ? "" : messages[field.id] ?? field.validationMessage }));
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
        if (typeof saved.criteria === "string") setCriteria(saved.criteria);
        if (ISSUE_CATEGORIES.includes(saved.category)) setCategory(saved.category);
        if (typeof saved.amount === "string" || typeof saved.amount === "number") setAmount(String(saved.amount));
        if (Array.isArray(saved.skills)) setSkills(saved.skills.filter((skill: unknown) => typeof skill === "string"));
        if (saved.difficulty === "" || ISSUE_DIFFICULTY.includes(saved.difficulty)) setDifficulty(saved.difficulty);
        if (typeof saved.timeEstimate === "string") setTimeEstimate(saved.timeEstimate);
        if (typeof saved.deadline === "string") setDeadline(saved.deadline);
        if (typeof saved.githubRepo === "string") setGithubRepo(saved.githubRepo);
        if (typeof saved.draftId === "string") setCreatedId(saved.draftId);
        if (typeof saved.savedInput === "string") setSavedInput(saved.savedInput);
        if (typeof saved.hint === "string") setHint(saved.hint.slice(0, MAX_HINT));
        if (typeof saved.draftId === "string" && (saved.step === 2 || saved.step === 3)) setStep(saved.step);
      }
    } catch {
      window.localStorage.removeItem(storageKey);
    }
    setRestored(true);
  }, [storageKey]);

  useEffect(() => {
    if (!restored || !storageKey) return;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify({ title, description, criteria, category, amount, skills, difficulty, timeEstimate, deadline, githubRepo, draftId: createdId, savedInput, hint, step }));
    } catch {
      return;
    }
  }, [restored, storageKey, title, description, criteria, category, amount, skills, difficulty, timeEstimate, deadline, githubRepo, createdId, savedInput, hint, step]);

  useEffect(() => {
    if (!createdId) return;
    let active = true;
    void graphqlRequest<{ issueSource: Source | null }>(SOURCE_QUERY, { id: createdId })
      .then((result) => { if (active) setSource((current) => current ?? result.issueSource); })
      .catch(() => undefined);
    void graphqlRequest<{ issue: { attachments: typeof savedImages } | null }>(DRAFT_IMAGES, { id: createdId })
      .then((result) => { if (active) setSavedImages(result.issue?.attachments ?? []); })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [createdId]);

  const checkSimilar = async () => {
    const draft = { title: title.trim(), description: description.trim(), githubRepo: githubRepo.trim() || null };
    const key = JSON.stringify(draft);
    if (draft.title.length < 10 || draft.description.length < 30 || key === checkedDraft.current) return;
    checkedDraft.current = key;
    const found = await graphqlRequest<{ similarIssues?: SimilarIssue[] }>(SIMILAR_ISSUES, draft).catch(() => null);
    if (checkedDraft.current !== key) return;
    if (found) setSimilar(found.similarIssues ?? []);
    else checkedDraft.current = "";
  };

  const addImages = (files: File[]) => {
    const picked = files.filter((file) => file.type.startsWith("image/") && file.size <= 5 * 1024 * 1024);
    if (picked.length < files.length) setError("Only images up to 5 MB can be attached.");
    setImageFiles((current) => [...current, ...picked].slice(0, MAX_IMAGES - savedImages.length));
  };

  const removeSavedImage = async (attachment: string) => {
    if (!createdId) return;
    try {
      await graphqlRequest(DETACH_IMAGE, { issue: createdId, attachment });
      setSavedImages((current) => current.filter((image) => image.id !== attachment));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not remove the image.");
    }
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
    if (!descriptionHasCriteria && criteriaLines.length > 20) {
      setFieldErrors((current) => ({ ...current, "issue-criteria": "Enter at most 20 acceptance criteria." }));
      document.getElementById("issue-criteria")?.focus();
      return null;
    }
    if (submittedDescription.length > 5000) {
      setFieldErrors((current) => ({ ...current, "issue-criteria": "Description and acceptance criteria must fit within 5000 characters." }));
      document.getElementById("issue-criteria")?.focus();
      return null;
    }
    if (!amountValid) {
      setFieldErrors((current) => ({ ...current, "bounty-amount": amountError }));
      document.getElementById("bounty-amount")?.focus();
      return null;
    }
    if (!repoValid) {
      setFieldErrors((current) => ({ ...current, "github-repo": "Enter a full repository URL, such as https://github.com/owner/repo." }));
      document.getElementById("github-repo")?.focus();
      return null;
    }
    const input = {
      title: title.trim(),
      description: submittedDescription,
      category,
      bountyAmount: amount,
      tokenId,
      requiredSkills: skills,
      ...(difficulty ? { difficulty } : {}),
      timeEstimate: timeEstimate.trim() || null,
      expiresAt: deadline ? new Date(`${deadline}T23:59:59`).toISOString() : null,
      githubRepo: githubRepo.trim() || null,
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
      const failed: File[] = [];
      for (const file of imageFiles) {
        try {
          const { attachmentId } = await uploadFile(file, "ISSUE_IMAGE");
          await graphqlRequest(ATTACH_ISSUE_FILE, { issue: id, attachment: attachmentId });
        } catch {
          failed.push(file);
        }
      }
      setImageFiles(failed);
      if (imageFiles.length) setSavedImages((await graphqlRequest<{ issue: { attachments: typeof savedImages } | null }>(DRAFT_IMAGES, { id })).issue?.attachments ?? []);
      setImageError(failed.length ? t("Draft saved, but {files} could not be uploaded. Continue to try again, or remove the image.", { files: failed.map((file) => file.name).join(", ") }) : null);
      return failed.length ? null : id;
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
      await graphqlRequest(DRAFT_CRITERIA, { issueId: createdId, hint: hint.trim() || null });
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
        <Link href="/dashboard" style={{ color: "var(--ink-2)" }}>{t("My bounties")}</Link>{" "}{t("/ New bounty · draft")}</div>

      <div className="ph">
        <div>
          <h1 className="h1">{t("Post a bounty")}</h1>
          <p className="sub">{t("Publishing is free and needs no signature. You sign only when you fund a selected developer. By publishing you agree that the developer keeps a non-exclusive licence to reuse their fix. You can add criteria now or after publishing. Approve at least one before you select a developer.")}</p>
        </div>
      </div>

      {createdId && <div className="banner bn-info" role="note">
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
          <span>{t("You are editing a saved draft. It stays private until you publish.")}</span>
          <Button type="button" variant="outline" onClick={() => { if (storageKey) window.localStorage.removeItem(storageKey); onDiscard(); }}>{t("Start a new bounty")}</Button>
        </div>
      </div>}

      <ol className="stepper" aria-label={t("Steps")}>
        {STEPS.map((label, index) => {
          const number = index + 1;
          const reachable = number === 1 || Boolean(createdId);
          return (
            <li key={label} className={step === number ? "on" : step > number ? "done" : ""} aria-current={step === number ? "step" : undefined}>
              <button type="button" disabled={!reachable || step === number || saving} onClick={() => void (step === 1 ? saveDraft().then((id) => { if (id) setStep(number); }) : setStep(number))} style={{ display: "flex", alignItems: "center", gap: 8, background: "none", border: 0, padding: 0, color: "inherit", font: "inherit", cursor: reachable ? "pointer" : "default" }}>
                <span className="n">{number}</span>{t(label)}
              </button>
            </li>
          );
        })}
      </ol>

      {step === 1 && <form noValidate onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 20 }}>
        {/* Section 1: Basics */}
        <section className="form">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h2 style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>{t("Basics")}</h2>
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
              onBlur={(e) => { validateField(e); void checkSimilar(); }}
              onInvalid={validateField}
              placeholder={t("e.g. Fix reentrancy in StakingVault.withdraw()")}
            />
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span className="hint">{t("titleHint")}</span>
              <span className="hint mono">{title.length} / 120</span>
            </div>
            {fieldErrors["issue-title"] && <span role="alert" className="err">{t(fieldErrors["issue-title"]!)}</span>}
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
                    {t(categoryNames[val])}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <span id="difficulty-label" className="flab">{t("difficultyLabel")}</span>
              <div className="seg seg-difficulty" role="radiogroup" aria-labelledby="difficulty-label">
                {ISSUE_DIFFICULTY.map((diff) => (
                  <button
                    key={diff}
                    type="button"
                    role="radio"
                    aria-checked={difficulty === diff}
                    className={difficulty === diff ? "on" : ""}
                    onClick={() => setDifficulty((current) => current === diff ? "" : diff)}
                  >
                    {t(diff)}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="field">
            <label htmlFor="required-skills">{t("skillsLabel")}</label>
            <SkillPicker id="required-skills" value={skills} onChange={setSkills} max={10} placeholder={t("skillsPlaceholder")} />
            <span className="hint">{t("Up to 10 skills. Developers who match will be notified.")}</span>
          </div>
        </section>

        {/* Section 2: Scope & Acceptance Criteria */}
        <section className="form">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h2 style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>{t("Scope")}</h2>
          </div>

          <div className="field">
            <label htmlFor="issue-description">{t("descriptionLabel")}</label>
            <div className="editor">
              <div className="ed-bar" role="toolbar" aria-label={t("Formatting")}>
                <button
                  type="button"
                  aria-label={t("Bold")}
                  onClick={() => setDescription((prev) => `${prev}**bold**`)}
                >
                  B
                </button>
                <button
                  type="button"
                  aria-label={t("Italic")}
                  style={{ fontStyle: "italic" }}
                  onClick={() => setDescription((prev) => `${prev}*italic*`)}
                >
                  I
                </button>
                <button
                  type="button"
                  aria-label={t("Inline code")}
                  className="mono"
                  onClick={() => setDescription((prev) => `${prev}\`code\``)}
                >{"</>"}</button>
                <button
                  type="button"
                  aria-label={t("Code block")}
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
                  ><Pencil aria-hidden="true" />{t("Write")}</button>
                  <button
                    type="button"
                    role="tab"
                    className={editorTab === "preview" ? "on" : ""}
                    onClick={() => setEditorTab("preview")}
                  ><Eye aria-hidden="true" />{t("Preview")}</button>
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
                  onBlur={(e) => { validateField(e); void checkSimilar(); }}
                  onInvalid={validateField}
                  onPaste={(e) => {
                    // Pasted screenshots join the bounty's images; plain-text paste is untouched.
                    const images = Array.from(e.clipboardData.files).filter((file) => file.type.startsWith("image/"));
                    if (images.length) { e.preventDefault(); addImages(images); }
                  }}
                  placeholder={t("## Problem\nDescribe the vulnerability or feature...\n\nFor a bug, include at least one example: calling X with Y should return Z.")}
                />
              ) : (
                <div className="ed-area prose-d" data-testid="description-preview" style={{ color: "var(--ink-2)" }}>
                  <DescriptionMarkdown>{description || t("No description provided yet.")}</DescriptionMarkdown>
                </div>
              )}

              <div className="ed-foot">
                <span>{t("Markdown supported")}</span>
                <span className="mono">{description.length} / 5000</span>
              </div>
            </div>
            {fieldErrors["issue-description"] && <span role="alert" className="err">{t(fieldErrors["issue-description"]!)}</span>}
        <div style={{ marginTop: 12 }}>
          <label style={{ fontSize: 13 }}>{rich("Images (optional, up to {MAX_IMAGES})", { MAX_IMAGES })}<input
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
          {imageError && <span role="alert" className="err">{t(imageError)}</span>}
          <p style={{ fontSize: 12, color: "var(--ink-3)", marginTop: 4 }}>{t("Images only, 5 MB each. Paste a screenshot into the box above, or choose files. The first image is the cover in the marketplace.")}</p>
          {savedImages.length + previews.length > 0 && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
              {savedImages.map((image) => (
                <div key={image.id} style={{ position: "relative" }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={image.fileUrl} alt={image.fileName} style={{ width: 96, height: 72, objectFit: "cover", borderRadius: 6, border: "1px solid var(--line)" }} />
                  <button type="button" aria-label={t("Remove {fileName}", { fileName: image.fileName })} onClick={() => void removeSavedImage(image.id)} style={{ position: "absolute", top: 2, right: 2, background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 4, fontSize: 11, lineHeight: "16px", width: 18, cursor: "pointer" }}><X aria-hidden="true" className="mx-auto block size-3" /></button>
                </div>
              ))}
              {previews.map((url, index) => (
                <div key={url} style={{ position: "relative" }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={url} alt={imageFiles[index]?.name ?? ""} style={{ width: 96, height: 72, objectFit: "cover", borderRadius: 6, border: "1px solid var(--line)" }} />
                  <button type="button" aria-label={t("Remove image")} onClick={() => { setImageError(null); setImageFiles((current) => current.filter((_, i) => i !== index)); }} style={{ position: "absolute", top: 2, right: 2, background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 4, fontSize: 11, lineHeight: "16px", width: 18, cursor: "pointer" }}><X aria-hidden="true" className="mx-auto block size-3" /></button>
                </div>
              ))}
            </div>
          )}
        </div>

            {similar.length > 0 && <section aria-label={t("Similar bounties")} className="rounded-lg border border-[var(--line)] bg-[var(--sunk)] p-3.5 text-sm">
              <h3 className="font-semibold">{similar.some((item) => item.verdict === "DUPLICATE") ? t("This may already be posted") : t("Similar bounties")}</h3>
              <p className="mt-0.5 text-xs text-[var(--ink-2)]">{t("Check these before you publish. You can still post yours.")}</p>
              <ul className="mt-2 divide-y divide-[var(--line)]">{similar.map((item) => <li key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                <Link href={`/issues/${item.id}`} target="_blank" className="min-w-0 flex-1 break-words text-[var(--link)] hover:underline">{item.title}<span className="sr-only">{" "}{t("(opens in a new tab)")}</span></Link>
                <span className={`text-xs font-medium ${item.verdict === "DUPLICATE" ? "text-[var(--warn)]" : "text-[var(--ink-2)]"}`}>{t(VERDICT_LABELS[item.verdict])}</span>
                <span className="text-xs text-[var(--ink-3)]">{item.mine ? t("Your bounty · ") : ""}{t(STATUS_LABELS[item.status] ?? item.status)}</span>
              </li>)}</ul>
            </section>}
          </div>
          <div className="field">
            <label htmlFor="issue-criteria">{t("Acceptance criteria")}</label>
            <textarea id="issue-criteria" className="inp" rows={4} value={criteria} onChange={(event) => setCriteria(event.target.value)} placeholder={t("One criterion per line, up to 20")} disabled={descriptionHasCriteria} aria-describedby={fieldErrors["issue-criteria"] && !descriptionHasCriteria ? "issue-criteria-error" : "issue-criteria-hint"} />
            <span id="issue-criteria-hint" className={descriptionHasCriteria && criteria.trim() ? "text-xs text-[var(--warn)]" : "hint"}>{descriptionHasCriteria ? criteria.trim() ? t("Your description already has an Acceptance criteria section, so the lines below will not be saved. Remove that section to use this box.") : t("The description's acceptance criteria are used.") : t("One per line. Each becomes a checklist item developers must meet.")}</span>
            {!descriptionHasCriteria && fieldErrors["issue-criteria"] && <span id="issue-criteria-error" role="alert" className="err">{t(fieldErrors["issue-criteria"]!)}</span>}
          </div>
        </section>

        {/* Section 3: Budget & Deadlines */}
        <section className="form">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h2 style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>{t("Budget & deadlines")}</h2>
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
                onChange={(e) => setAmount(e.target.value)}
                onBlur={validateField}
                onInvalid={validateField}
              />
              <span className="hint">
                {rich("{allowedRange}: {BOUNTY_MIN_AMOUNT}–{BOUNTY_MAX_AMOUNT} tokens.", { allowedRange: t("allowedRange"), BOUNTY_MIN_AMOUNT: BOUNTY_MIN_AMOUNT.toLocaleString(), BOUNTY_MAX_AMOUNT: BOUNTY_MAX_AMOUNT.toLocaleString() })}</span>
              {fieldErrors["bounty-amount"] && <span role="alert" className="err">{t(fieldErrors["bounty-amount"]!)}</span>}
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
                {tokens.length === 0 && <option value="">{t("No supported tokens available")}</option>}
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
                placeholder={t("e.g. 3 days")}
              />
            </div>

            <div className="field">
              <label htmlFor="deadline">{t("applicationDeadline")}</label>
              <Input
                id="deadline"
                className="inp"
                type="date"
                min={minDeadline}
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
                onBlur={validateField}
                onInvalid={validateField}
              />
              {fieldErrors.deadline && <span role="alert" className="err">{t(fieldErrors.deadline!)}</span>}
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
              onBlur={(e) => { validateField(e); void checkSimilar(); }}
              onInvalid={validateField}
              placeholder="https://github.com/org/repository"
            />
            {fieldErrors["github-repo"] && <span role="alert" className="err">{t(fieldErrors["github-repo"])}</span>}
          </div>
        </section>

        {scope && <section className="form" aria-live="polite">
          <h2 style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>{t("Scope check")}</h2>
          {scope.status === "AI_UNAVAILABLE" ? <p className="hint">{t("AI is unavailable right now. You can still continue.")}</p> : <>
            {scope.difficulty && <p style={{ fontSize: 13 }}>{rich("Suggested difficulty: {difficulty}", { difficulty: scope.difficulty })}</p>}
            {scope.ambiguities.length > 0 && <><p style={{ fontSize: 13, fontWeight: 600 }}>{t("Unclear parts")}</p><ul style={{ paddingLeft: 18, fontSize: 13 }}>{scope.ambiguities.map((item, index) => <li key={index}>{item}</li>)}</ul></>}
            {scope.openQuestions.length > 0 && <><p style={{ fontSize: 13, fontWeight: 600 }}>{t("Questions a developer may ask")}</p><ul style={{ paddingLeft: 18, fontSize: 13 }}>{scope.openQuestions.map((item, index) => <li key={index}>{item}</li>)}</ul></>}
            {scope.ambiguities.length === 0 && scope.openQuestions.length === 0 && <p style={{ fontSize: 13 }}>{t("The scope looks clear.")}</p>}
          </>}
        </section>}

        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, justifyContent: "space-between", alignItems: "center", paddingTop: 8 }}>
          <Button asChild variant="outline">
            <Link href="/marketplace"><ArrowLeft />{t("cancel")}</Link>
          </Button>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            <Button type="button" variant="outline" isLoading={checkingScope} disabled={saving || checkingScope || !tokenId} onClick={() => void checkScope()}>
              <ScanSearch />{t("Check my scope")}</Button>
            <Button type="submit" isLoading={saving && !checkingScope} disabled={!tokenId || loadingTokens || saving}>{t("Continue")}<ArrowRight />
            </Button>
          </div>
        </div>
      </form>}

      {step === 2 && createdId && <>
        <SourcePanel issueId={createdId} repository={githubRepo.trim() || null} editable onSourceChange={setSource} />

        {category === "BUG_FIX" && source?.status === "READY" && source.framework ? <p role="status" className="hint">{t("This bug fix has runnable source. In the next step, fill in the bug brief and AI writes runnable tests from it.")}</p> : <section className="form" aria-labelledby="criteria-ai-heading">
          <h2 id="criteria-ai-heading" style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>{t("Draft criteria with AI")}</h2>
          <p className="hint">{t("Add a short note if you like. AI drafts acceptance criteria in words, which you review in the next step.")}</p>

          <div className="field">
            <label htmlFor="criteria-hint">{t("Note for AI (optional)")}</label>
            <textarea id="criteria-hint" className="inp" rows={3} maxLength={MAX_HINT} value={hint} onChange={(e) => setHint(e.target.value)} placeholder={t("e.g. The fee must round half up to two decimals.")} style={{ height: "auto", paddingTop: 8 }} />
            <span className="hint mono">{hint.length} / {MAX_HINT}</span>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
            <Button type="button" variant="outline" isLoading={drafting} disabled={drafting} onClick={() => void draftCriteria()}>
              <Sparkles />{drafting ? t("Drafting…") : t("Draft criteria with AI")}
            </Button>
            {draftState === "done" && <span role="status" className="badge b-open">{t("Drafts ready to review in the next step")}</span>}
            {draftState === "unavailable" && <span role="status" className="badge b-prog">{t("AI unavailable. Add criteria by hand in the next step.")}</span>}
          </div>
        </section>}

        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, justifyContent: "space-between" }}>
          <Button type="button" variant="outline" onClick={() => setStep(1)}><ArrowLeft />{t("Back")}</Button>
          <Button type="button" onClick={() => setStep(3)}>{t("Continue")}<ArrowRight /></Button>
        </div>
      </>}

      {step === 3 && createdId && <>
        <TestCasePanel key={criteriaKey} issueId={createdId} owner issueStatus="OPEN" category={category} source={source} issue={{ description: submittedDescription, imageCount: savedImages.length, skills }} onExecutableChange={setExecutable} onApprovedCountChange={setApprovedCount} />

        {approvedCount !== null && !executable && <div className="banner bn-info" role="note"><span>{t("This bounty has no automated checks. Submissions will be reviewed by hand.")}</span></div>}

        {savedImages.length > 0 && <div className="banner bn-info" role="note"><span>{rich("{images} will be public with this bounty: {fileName}. You can remove images in step 1.", { images: savedImages.length === 1 ? t("1 image") : t("{count} images", { count: savedImages.length }), fileName: savedImages.map((image) => image.fileName).join(", ") })}</span></div>}

        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, justifyContent: "space-between", alignItems: "center" }}>
          <Button type="button" variant="outline" onClick={() => setStep(2)}><ArrowLeft />{t("Back")}</Button>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", justifyContent: "flex-end" }}>
            {(publishBlocked || publishError) && <span id="publish-reason" role={publishError ? "alert" : "status"} style={{ fontSize: 12.5, color: publishError ? "var(--bad)" : "var(--ink-3)" }}>{t(publishError ?? publishBlocked!)}</span>}
            <Button type="button" isLoading={publishing} disabled={Boolean(publishBlocked) || publishing} aria-describedby={publishBlocked || publishError ? "publish-reason" : undefined} onClick={() => void publish()}>
              <Rocket />{t("Publish bounty")}</Button>
          </div>
        </div>
      </>}
    </main>
  </div>
  );
}
