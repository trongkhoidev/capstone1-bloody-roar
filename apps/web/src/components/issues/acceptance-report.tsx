"use client";
import { useEffect, useState, type ReactNode } from "react";
import { z } from "zod";
import { graphqlRequest } from "@/lib/graphql-client";
import { PATCH_FLAG_LABELS } from "@bloody-roar/shared/patch-scan";
import { ReviewOutput } from "@bloody-roar/shared/ai/review";
import type { LintFinding } from "@bloody-roar/shared/lint-patch";
import { PatchEvidence } from "./patch-evidence";

type Review = { patchUrl: string | null; patchSha256: string; status: string; lint: string | null; flags: string | null; ai: string | null; criteria: string | null };
const ACTIVE = ["QUEUED", "RUNNING"];
const POLL_MS = 5000;
const MISSING_REPORT_RETRIES = 6;
const LintOutput = z.object({ version: z.string().nullish(), findings: z.array(z.object({
  file: z.string(), line: z.number().int().positive(), rule: z.string(), message: z.string(),
  severity: z.enum(["error", "warning", "info"]),
})) });
const ReviewFlags = z.array(z.string());

function readReviewJson(value: string | null): unknown {
  try { return value ? JSON.parse(value) : null; } catch { return null; }
}

function lintSummary(findings: LintFinding[]) {
  const parts = (["error", "warning", "info"] as const).flatMap((severity) => {
    const n = findings.filter((finding) => finding.severity === severity).length;
    return n ? [`${n} ${severity}${n === 1 || severity === "info" ? "" : "s"}`] : [];
  });
  return parts.join(", ");
}

const VERDICTS = { not_met: ["Not met", "b-bad"], unclear: ["Unclear", "b-attn"], met: ["Met", "b-open"] } as const;
const VERDICT_ORDER = ["not_met", "unclear", "met"];
const RISKS = { high: ["High", "b-bad"], medium: ["Medium", "b-attn"], low: ["Low", "b-mut"] } as const;
const QUALITY = { problems: ["Problems", "b-bad"], concerns: ["Concerns", "b-attn"], good: ["Good", "b-open"] } as const;
const AREA_LABELS = { conventions: ["Repo conventions", "Naming, formatting and structure match the repo's rules and nearby code."], scope: ["Scope and paths", "Only the needed files change, and new files sit where the repo keeps similar code."], review: ["Code review", "Correctness, edge cases, error handling and readability."], security: ["Security", "Checks for exposed secrets, injection, unsafe input handling and risky dependencies."], tests: ["Tests", "Tests added or updated where they make sense."], tests_security: ["Tests and security", "Test coverage, exposed secrets and input handling."] } as const;
const ReviewCriteria = z.array(z.object({ id: z.string(), label: z.string(), text: z.string() }));

function verdictHeadline(verdicts: Array<keyof typeof VERDICTS>) {
  const total = verdicts.length, notMet = verdicts.filter((v) => v === "not_met").length, unclear = verdicts.filter((v) => v === "unclear").length;
  if (notMet) return { text: `${notMet} of ${total} acceptance criteria not met${unclear ? `, ${unclear} unclear` : ""}`, tone: "text-[var(--bad)]" };
  if (unclear) return { text: `${unclear} of ${total} acceptance criteria unclear`, tone: "text-[var(--attn)]" };
  return { text: total === 1 ? "The acceptance criterion is met" : `All ${total} acceptance criteria met`, tone: "text-[var(--ok)]" };
}

function Evidence({ items, patchUrl, open }: { items: ReviewOutput["criteria"][number]["evidence"]; patchUrl: string | null; open: boolean }) {
  if (!items.length) return null;
  return <details open={open || undefined} className="group">
    <summary className="cursor-pointer text-[14px] text-[var(--ink-2)]">Evidence in the patch (<span className="mono">{items.length}</span>)</summary>
    <ul className="mt-2 flex flex-col gap-2">{items.map((item, index) => <PatchEvidence key={JSON.stringify([item.file, item.line, index])} item={item} patchUrl={patchUrl} />)}</ul>
  </details>;
}

function Block({ title, hint, children }: { title: string; hint?: string | undefined; children: ReactNode }) {
  return <div className="flex flex-col gap-3 border-t border-[var(--line)] pt-4">
    <div><h4 className="text-[16px] font-semibold">{title}</h4>{hint && <p className="text-[13px] text-[var(--ink-3)]">{hint}</p>}</div>
    {children}
  </div>;
}

function AiSection({ ai, criteria, patchUrl }: { ai: string | null; criteria: string | null; patchUrl: string | null }) {
  const result = ReviewOutput.safeParse(readReviewJson(ai)).data;
  const criteriaById = new Map((ReviewCriteria.safeParse(readReviewJson(criteria)).data ?? []).map((item) => [item.id, item]));
  const rows = [...(result?.criteria ?? [])].sort((a, b) => VERDICT_ORDER.indexOf(a.verdict) - VERDICT_ORDER.indexOf(b.verdict));
  const headline = verdictHeadline(rows.map((row) => row.verdict));
  const quality = [...(result?.quality ?? [])].sort((a, b) => Object.keys(QUALITY).indexOf(a.verdict) - Object.keys(QUALITY).indexOf(b.verdict));
  if (!result) return <p className="text-[15px] text-[var(--ink-3)]">AI review unavailable</p>;
  return <>
    <div className="flex flex-col gap-1">
      {rows.length > 0 && <p className={`text-[17px] font-semibold ${headline.tone}`}>{headline.text}</p>}
      <p className="text-[15px] leading-relaxed text-[var(--ink-2)]">{result.summary}</p>
    </div>
    {rows.length > 0 && <Block title="Acceptance criteria">
      <ul className="flex flex-col gap-2">{rows.map((criterion) => {
        const name = criteriaById.get(criterion.id);
        return <li key={criterion.id} data-verdict={criterion.verdict} className="flex flex-col gap-2 rounded-lg border border-[var(--line)] bg-[var(--surface)] p-4">
          <div className="flex flex-wrap items-start gap-2">
            <span className={`badge shrink-0 ${VERDICTS[criterion.verdict][1]}`}>{VERDICTS[criterion.verdict][0]}</span>
            <div className="order-last min-w-0 basis-full break-words text-[15px] leading-6 sm:order-none sm:basis-0 sm:flex-1">
              {name && name.label !== name.id && <span className="block font-semibold">{name.label}</span>}
              {name ? name.text : <span className="mono">{criterion.id}</span>}
            </div>
            {name && name.label === name.id && <span className="mono ml-auto shrink-0 text-[13px] text-[var(--ink-3)]">{name.label}</span>}
          </div>
          <Evidence items={criterion.evidence} patchUrl={patchUrl} open={criterion.verdict !== "met"} />
        </li>;
      })}</ul>
    </Block>}
    {quality.length === 0 && <p className="text-[15px] text-[var(--ink-2)]">This review has no code quality assessment.</p>}
    {quality.length > 0 && <Block title="Code quality" hint="The AI checks the patch against repo conventions and reviews its scope, implementation, security and tests.">
      <ul className="grid gap-2 sm:grid-cols-2">{quality.map((item) => <li key={item.area} data-area={item.area} className="flex flex-col gap-2 rounded-lg border border-[var(--line)] bg-[var(--surface)] p-4">
        <div className="flex items-center gap-2">
          <span className="text-[15px] font-semibold">{AREA_LABELS[item.area][0]}</span>
          <span className={`badge ml-auto ${QUALITY[item.verdict][1]}`}>{QUALITY[item.verdict][0]}</span>
        </div>
        <p className="text-[13px] text-[var(--ink-3)]">{AREA_LABELS[item.area][1]}</p>
        <p className="break-words text-[15px] leading-relaxed">{item.note}</p>
        <Evidence items={item.evidence} patchUrl={patchUrl} open={item.verdict !== "good"} />
      </li>)}</ul>
    </Block>}
    {result.risks.length > 0 && <Block title="Risks">
      <ul className="flex flex-col gap-1.5">{result.risks.map((risk, index) => <li key={index} className="flex items-start gap-2 text-[15px]">
        <span className={`badge shrink-0 ${RISKS[risk.severity][1]}`}>{RISKS[risk.severity][0]}</span>
        <span className="min-w-0 break-words">{risk.note}</span>
      </li>)}</ul>
    </Block>}
  </>;
}

export function AcceptanceReport({ submissionId, followDraft = false, title = true }: { submissionId: string; followDraft?: boolean; title?: boolean }) {
  return <SubmissionReport key={submissionId} submissionId={submissionId} followDraft={followDraft} title={title} />;
}

function SubmissionReport({ submissionId, followDraft, title }: { submissionId: string; followDraft: boolean; title: boolean }) {
  const [review, setReview] = useState<Review | null>(null);

  useEffect(() => {
    let active = true, timer: ReturnType<typeof setTimeout> | undefined;
    let retries = 0;
    const tick = async () => {
      const data = await graphqlRequest<{ submissionReview: Review | null }>(`query SubmissionReview($id: ID!) { submissionReview(submissionId: $id) { patchUrl patchSha256 status lint flags ai criteria } }`, { id: submissionId }).catch(() => null);
      if (!active) return;
      const next = data?.submissionReview ?? null;
      setReview(next);
      if (next) retries = 0;
      if (followDraft || (next ? ACTIVE.includes(next.status) : retries++ < MISSING_REPORT_RETRIES)) {
        timer = setTimeout(() => void tick(), POLL_MS);
      }
    };
    void tick();
    return () => { active = false; clearTimeout(timer); };
  }, [submissionId, followDraft]);

  if (!review) return null;
  const lint = LintOutput.safeParse(readReviewJson(review.lint)).data;
  const flags = ReviewFlags.safeParse(readReviewJson(review.flags)).data ?? [];

  return <section className="flex flex-col gap-4 text-[15px] leading-relaxed" aria-label="AI review">
    <div className="flex flex-wrap items-center gap-2">
      {title && <h3 className="text-[18px] font-semibold">AI review</h3>}
      {ACTIVE.includes(review.status) && <span className="badge b-prog"><span className="spin" aria-hidden="true" style={{ width: 10, height: 10 }} />Report is being prepared</span>}
      {review.status === "FAILED" && <span className="badge b-bad">The report could not be made</span>}
      {review.patchUrl && <a className="ml-auto text-[14px] text-[var(--link)] hover:underline" href={review.patchUrl}>Download submitted patch</a>}
    </div>
    {review.status === "FAILED" && <p className="text-[15px] text-[var(--ink-2)]">This does not affect your tests or the submission.</p>}
    {review.status === "DONE" && <>
      <AiSection key={JSON.stringify([review.patchSha256, review.patchUrl])} ai={review.ai} criteria={review.criteria} patchUrl={review.patchUrl} />
      <Block title="Lint" hint={lint?.version ? `Checked with ${lint.version}` : undefined}>
        {lint && lint.findings.length > 0 ? <details>
          <summary className="mono cursor-pointer text-[15px]">{lintSummary(lint.findings)}</summary>
          <ul className="mt-2 flex flex-col gap-2 text-[15px]">{lint.findings.map((finding) => <li key={`${finding.file}:${finding.line}:${finding.rule}`} className="flex flex-col"><span>{finding.message}</span><span className="mono text-[13px] text-[var(--ink-3)]">{finding.file}:{finding.line} · {finding.rule}</span></li>)}</ul>
        </details> : <p className="text-[15px] text-[var(--ink-3)]">{lint ? "No lint findings on the lines you added" : "Lint unavailable"}</p>}
      </Block>
      {flags.length > 0 && <Block title="Flags">
        <ul className="list-disc pl-4 text-[15px]">{flags.map((flag) => <li key={flag}>{PATCH_FLAG_LABELS[flag as keyof typeof PATCH_FLAG_LABELS] ?? flag}</li>)}</ul>
      </Block>}
      <p className="text-[13px] text-[var(--ink-3)]">Advisory only. This report never blocks a release.</p>
    </>}
  </section>;
}
