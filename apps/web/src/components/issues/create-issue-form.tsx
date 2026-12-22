"use client";

import { useToastState } from "@/lib/toast";
import { uploadFile } from "@/lib/upload";
import { SkillPicker } from "@/components/ui/skill-picker";
import { DescriptionMarkdown } from "@/components/ui/description-markdown";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Settings, Rocket, Pencil, Eye, X } from "lucide-react";
import { ISSUE_CATEGORIES, ISSUE_DIFFICULTY, BOUNTY_MIN_AMOUNT, BOUNTY_MAX_AMOUNT } from "@bloody-roar/shared/constants";
import { bpsOf, depositTotal, formatTokenAmount, parseTokenAmount } from "@bloody-roar/shared/money";
import { PLATFORM_FEE_BPS } from "@bloody-roar/shared/constants";
import { acceptanceCriteria } from "@bloody-roar/shared/testgen/focus";
import { graphqlRequest } from "@/lib/graphql-client";
import { useAuthStore } from "@/lib/store/use-auth-store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AuthRequiredPanel } from "@/components/auth/auth-required-panel";
import { useUiPreferences } from "@/lib/ui-preferences";
import { CATEGORY_LABELS } from "@/lib/issue-status";

const TOKENS_QUERY = `query ActiveTokens { tokens { id symbol name decimals chainId } }`;
const CREATE_ISSUE = `mutation CreateIssue($input: CreateIssueInput!) {
  createIssue(input: $input) { id title status }
}`;

const SIMILAR_ISSUES = `query SimilarIssues($title: String!, $description: String!, $githubRepo: String) {
  similarIssues(title: $title, description: $description, githubRepo: $githubRepo) { id title status verdict mine }
}`;
type SimilarIssue = { id: string; title: string; status: string; verdict: "DUPLICATE" | "RELATED" | "SIMILAR_WORDING"; mine: boolean };
const VERDICT_LABELS = { DUPLICATE: "Possible duplicate", RELATED: "Related problem", SIMILAR_WORDING: "Similar wording" };
const STATUS_LABELS: Record<string, string> = { OPEN: "Open", AWAITING_FUNDING: "Developer selected", IN_PROGRESS: "In progress", COMPLETED: "Solved" };

type Token = { id: string; symbol: string; name: string; decimals: number; chainId: number };
type TokenResponse = { tokens: Token[] };
const MAX_IMAGES = 4;
const ATTACH_ISSUE_FILE = `mutation AttachIssueFile($issue: ID!, $attachment: ID!) { attachIssueFile(issueId: $issue, attachmentId: $attachment) { id } }`;

const STEPS = ["Basics", "Scope & criteria", "Budget & deadlines"];

type CreateResponse = { createIssue: { id: string; title: string; status: string } };

export function CreateIssueForm() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const user = useAuthStore((state) => state.user);
  const authStatus = useAuthStore((state) => state.status);
  const { t, theme } = useUiPreferences();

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
  const [createdId, setCreatedId] = useState<string | null>(null);
  const previews = useMemo(() => imageFiles.map((file) => URL.createObjectURL(file)), [imageFiles]);
  useEffect(() => () => previews.forEach((url) => URL.revokeObjectURL(url)), [previews]);
  const [error, setError] = useToastState("error");
  const [similar, setSimilar] = useState<SimilarIssue[]>([]);
  const checkedDraft = useRef("");
  const [flagged, setFlagged] = useState<Record<string, boolean>>({});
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
  const [step, setStep] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const focusField = useRef("");
  const [moves, setMoves] = useState(0);
  const checks: Array<{ step: number; field: string; ok: boolean; message: string }> = [
    { step: 0, field: "issue-title", ok: title.trim().length >= 10 && title.trim().length <= 120, message: "Title must contain 10–120 characters." },
    { step: 1, field: "issue-description", ok: description.trim().length >= 30, message: "Scope must contain 30–5000 characters." },
    { step: 1, field: "issue-criteria", ok: descriptionHasCriteria || criteriaLines.length <= 20, message: "Enter at most 20 acceptance criteria." },
    { step: 1, field: "issue-criteria", ok: submittedDescription.length <= 5000, message: "Description and acceptance criteria must fit within 5000 characters." },
    { step: 1, field: "github-repo", ok: !githubRepo.trim() || (githubRepo.trim().startsWith("https://github.com/") && githubRepo.trim().length <= 200), message: "Enter a full repository URL, such as https://github.com/owner/repo." },
    { step: 2, field: "bounty-amount", ok: amountValid, message: amountError },
    { step: 2, field: "deadline", ok: !deadline || deadline >= minDeadline, message: "Deadline must be tomorrow or later." },
  ];
  const fieldErrors: Record<string, string | undefined> = Object.fromEntries(checks.filter((check) => !check.ok && flagged[check.field]).reverse().map((check) => [check.field, check.message]));
  const passes = (index: number) => checks.every((check) => check.step !== index || check.ok);
  const goTo = (next: number, field = "") => {
    focusField.current = field;
    setStep(next);
    setMoves((count) => count + 1);
  };
  const tryGoTo = (next: number) => {
    const problem = checks.find((check) => check.step < next && !check.ok);
    if (!problem) { goTo(next); return true; }
    if (problem.field === "issue-description") setEditorTab("write");
    setFlagged((current) => ({ ...current, [problem.field]: true }));
    goTo(problem.step, problem.field);
    return false;
  };
  useEffect(() => {
    if (moves) (document.getElementById(focusField.current) ?? heading.current)?.focus();
  }, [moves]);
  const amountRaw = amountValid && selectedToken ? parseTokenAmount(amount, selectedToken.decimals) : null;
  const inTokens = (raw: bigint) => `${formatTokenAmount(raw, selectedToken!.decimals)} ${selectedToken!.symbol}`;

  const validateField = (event: React.SyntheticEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { id } = event.currentTarget;
    setFlagged((current) => ({ ...current, [id]: checks.some((check) => check.field === id && !check.ok) }));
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
    setImageFiles((current) => [...current, ...picked].slice(0, MAX_IMAGES));
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (step < STEPS.length - 1) { tryGoTo(step + 1); return; }
    if (saving || createdId || !tokenId || loadingTokens || !tryGoTo(STEPS.length)) return;
    setError(null);
    setSaving(true);
    try {
      const input = {
        title: title.trim(),
        description: submittedDescription,
        category,
        bountyAmount: amount,
        tokenId,
        requiredSkills: skills,
        ...(difficulty ? { difficulty } : {}),
        ...(timeEstimate.trim() ? { timeEstimate: timeEstimate.trim() } : {}),
        ...(deadline ? { expiresAt: new Date(`${deadline}T23:59:59`).toISOString() } : {}),
        ...(githubRepo.trim() ? { githubRepo: githubRepo.trim() } : {}),
      };
      const result = await graphqlRequest<CreateResponse>(CREATE_ISSUE, { input });
      void queryClient.invalidateQueries({ queryKey: ["marketplace-issues"] });
      // Images attach after the task exists: each upload is announced without an issue, then linked to it.
      setCreatedId(result.createIssue.id);
      const failed: string[] = [];
      for (const file of imageFiles) {
        try {
          const { attachmentId } = await uploadFile(file, "ISSUE_IMAGE");
          await graphqlRequest(ATTACH_ISSUE_FILE, { issue: result.createIssue.id, attachment: attachmentId });
        } catch {
          failed.push(file.name);
        }
      }
      if (failed.length) {
        setError(`Bounty posted, but these images failed to upload: ${failed.join(", ")}. Open the bounty to continue.`);
        return;
      }
      router.push(`/issues/${result.createIssue.id}?setup=1`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not create the bounty.");
    } finally {
      setSaving(false);
    }
  };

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

      <ol className="stepper" aria-label={t("Steps")}>
        {STEPS.map((label, index) => <li key={label} className={index === step ? "on" : index < step && passes(index) ? "done" : ""} aria-current={index === step ? "step" : undefined}>
          <button type="button" className="flex items-center gap-2" onClick={() => tryGoTo(index)}><span className="n">{index + 1}</span>{t(label)}</button>
        </li>)}
      </ol>

      {error && createdId && <div className="err" role="alert">{t(error)}{createdId && <> <Link href={`/issues/${createdId}`} style={{ textDecoration: "underline" }}>{t("Open bounty")}</Link></>}</div>}

      <form noValidate onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 20 }}>
        <h2 ref={heading} tabIndex={-1} style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>{t("Step {current} of {total}: {name}", { current: step + 1, total: STEPS.length, name: t(STEPS[step]!) })}</h2>
        <section className="form" hidden={step !== 0}>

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
              placeholder={t("e.g. Fix reentrancy in StakingVault.withdraw()")}
            />
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span className="hint">{t("titleHint")}</span>
              <span className="hint mono">{title.length} / 120</span>
            </div>
            {fieldErrors["issue-title"] && <span role="alert" className="err">{t(fieldErrors["issue-title"])}</span>}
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
                    {t(CATEGORY_LABELS[val] ?? val)}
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

        <section className="form" hidden={step !== 1}>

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
                >
                  &lt;/&gt;
                </button>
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
            {fieldErrors["issue-description"] && <span role="alert" className="err">{t(fieldErrors["issue-description"])}</span>}
          </div>
          <div aria-live="polite">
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
            {!descriptionHasCriteria && fieldErrors["issue-criteria"] && <span id="issue-criteria-error" role="alert" className="err">{t(fieldErrors["issue-criteria"])}</span>}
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
              placeholder="https://github.com/org/repository"
            />
            {fieldErrors["github-repo"] && <span role="alert" className="err">{t(fieldErrors["github-repo"])}</span>}
          </div>
        <div style={{ marginTop: 12 }}>
          <label style={{ fontSize: 13 }}>{t("Images (optional, up to {max})", { max: MAX_IMAGES })}<input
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
          <p style={{ fontSize: 12, color: "var(--ink-3)", marginTop: 4 }}>{t("Images only, 5 MB each. Paste a screenshot into the box above, or choose files. The first image is the cover in the bounty list.")}</p>
          {previews.length > 0 && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
              {previews.map((url, index) => (
                <div key={url} style={{ position: "relative" }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={url} alt={imageFiles[index]?.name ?? ""} style={{ width: 96, height: 72, objectFit: "cover", borderRadius: 6, border: "1px solid var(--line)" }} />
                  <button type="button" aria-label={t("Remove image")} onClick={() => setImageFiles((current) => current.filter((_, i) => i !== index))} style={{ position: "absolute", top: 2, right: 2, background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 4, fontSize: 12, lineHeight: "16px", width: 18, cursor: "pointer" }}><X aria-hidden="true" className="mx-auto block size-3" /></button>
                </div>
              ))}
            </div>
          )}
        </div>

        </section>

        <section className="form" hidden={step !== 2}>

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
              />
              <span className="hint">
                {t("allowedRange")}: {BOUNTY_MIN_AMOUNT.toLocaleString()}–{BOUNTY_MAX_AMOUNT.toLocaleString()} {t("tokens")}.</span>
              {fieldErrors["bounty-amount"] && <span role="alert" className="err">{t(fieldErrors["bounty-amount"])}</span>}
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
              />
              {fieldErrors.deadline && <span role="alert" className="err">{t(fieldErrors.deadline)}</span>}
            </div>
          </div>

          {amountRaw !== null && <div className="field">
            <span className="flab">{t("What you will pay")}</span>
            <dl className="kv">
              <dt>{t("Developer receives")}</dt><dd className="mono" data-testid="post-reward">{inTokens(amountRaw)}</dd>
              <dt>{t("Platform fee ({feePercent})", { feePercent: `${PLATFORM_FEE_BPS / 100}%` })}</dt><dd className="mono" data-testid="post-fee">{inTokens(bpsOf(amountRaw, PLATFORM_FEE_BPS))}</dd>
              <dt>{t("You deposit")}</dt><dd className="mono" style={{ color: "var(--gold)", fontWeight: 600 }} data-testid="post-total">{inTokens(depositTotal(amountRaw, PLATFORM_FEE_BPS))}</dd>
            </dl>
            <span className="hint">{t("You pay nothing now. The deposit is due only after you choose a developer.")}</span>
          </div>}
        </section>

        {/* Action Buttons */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: 8 }}>
          {step > 0
            ? <Button type="button" variant="outline" onClick={() => goTo(step - 1)}><ArrowLeft />{t("Back")}</Button>
            : <Button asChild variant="outline"><Link href="/marketplace"><ArrowLeft />{t("cancel")}</Link></Button>}
          {step < STEPS.length - 1
            ? <Button type="submit">{t("Continue")}<ArrowRight /></Button>
            : <Button type="submit" isLoading={saving} disabled={!tokenId || loadingTokens || Boolean(createdId)}><Rocket />{t("publishBounty")}</Button>}
        </div>
      </form>
    </main>
  </div>
  );
}
