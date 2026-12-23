"use client";
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { z } from "zod";
import { graphqlRequest } from "@/lib/graphql-client";
import { PATCH_FLAG_LABELS } from "@bloody-roar/shared/patch-scan";
import { ReviewOutput } from "@bloody-roar/shared/ai/review";
import type { LintFinding } from "@bloody-roar/shared/lint-patch";
import { PatchEvidence } from "./patch-evidence";
import { useUiPreferences } from "@/lib/ui-preferences";

type Review = { patchUrl: string | null; patchSha256: string; status: string; lint: string | null; flags: string | null; ai: string | null; aiModel: string | null; criteria: string | null };
const ACTIVE = ["QUEUED", "RUNNING"];
const POLL_MS = 5000;
const MISSING_REPORT_RETRIES = 6;
const LintOutput = z.object({ findings: z.array(z.object({
  file: z.string(), line: z.number().int().positive(), rule: z.string(), message: z.string(),
  severity: z.enum(["error", "warning", "info"]),
})) });
const ReviewFlags = z.array(z.string());

function readReviewJson(value: string | null): unknown {
  try { return value ? JSON.parse(value) : null; } catch { return null; }
}

type Translate = ReturnType<typeof useUiPreferences>["t"];

function lintSummary(findings: LintFinding[], t: Translate) {
  const parts = (["error", "warning", "info"] as const).flatMap((severity) => {
    const n = findings.filter((finding) => finding.severity === severity).length;
    return n ? [t(`{count} ${severity}${n === 1 || severity === "info" ? "" : "s"}`, { count: n })] : [];
  });
  return parts.join(", ");
}

const VERDICTS = { not_met: ["Not met", "b-bad"], unclear: ["Unclear", "b-attn"], met: ["Met", "b-open"] } as const;
const VERDICT_ORDER = ["not_met", "unclear", "met"];
const RISKS = { high: ["High", "b-bad"], medium: ["Medium", "b-attn"], low: ["Low", ""] } as const;
const ReviewCriteria = z.array(z.object({ id: z.string(), label: z.string(), text: z.string() }));

function verdictHeadline(verdicts: Array<keyof typeof VERDICTS>, t: Translate) {
  const total = verdicts.length, notMet = verdicts.filter((v) => v === "not_met").length, unclear = verdicts.filter((v) => v === "unclear").length;
  if (notMet) return { text: t("{count} of {total} acceptance criteria not met", { count: notMet, total }) + (unclear ? t(", {count} unclear", { count: unclear }) : ""), tone: "text-[var(--bad)]" };
  if (unclear) return { text: t("{count} of {total} acceptance criteria unclear", { count: unclear, total }), tone: "text-[var(--attn)]" };
  return { text: total === 1 ? t("The acceptance criterion is met") : t("All {total} acceptance criteria met", { total }), tone: "text-[var(--ok)]" };
}

function AiSection({ ai, aiModel, criteria, patchUrl }: { ai: string | null; aiModel: string | null; criteria: string | null; patchUrl: string | null }) {
  const { t } = useUiPreferences();
  const result = ReviewOutput.safeParse(readReviewJson(ai)).data;
  const criteriaById = new Map((ReviewCriteria.safeParse(readReviewJson(criteria)).data ?? []).map((item) => [item.id, item]));
  const rows = [...(result?.criteria ?? [])].sort((a, b) => VERDICT_ORDER.indexOf(a.verdict) - VERDICT_ORDER.indexOf(b.verdict));
  const headline = verdictHeadline(rows.map((row) => row.verdict), t);
  return <div>
    <div className="flex items-center justify-between gap-2">
      <h4 className="text-xs font-medium text-[var(--ink-2)]">{t("AI review")}</h4>
      {result && aiModel && <span className="mono text-xs text-[var(--ink-3)]">{aiModel}</span>}
    </div>
    {!result ? <p className="text-xs text-[var(--ink-3)]">{t("AI review unavailable")}</p> : <div className="mt-1 flex flex-col gap-2 text-xs">
      {rows.length > 0 && <p className={`font-medium ${headline.tone}`}>{headline.text}</p>}
      <p className="text-[var(--ink-2)]">{result.summary}</p>
      <ul className="flex flex-col gap-2">{rows.map((criterion) => {
        const name = criteriaById.get(criterion.id);
        return <li key={criterion.id} data-verdict={criterion.verdict} className="flex flex-col gap-1">
          <div className="flex items-start gap-2">
            <span className={`badge shrink-0 ${VERDICTS[criterion.verdict][1]}`}>{t(VERDICTS[criterion.verdict][0])}</span>
            <span className={`flex-1 ${name ? "" : "mono"}`}>{name?.text ?? criterion.id}</span>
            {name && <span className="shrink-0 text-[var(--ink-3)]">{name.label}</span>}
          </div>
          {criterion.evidence.length > 0 && <ul className="pl-4">{criterion.evidence.map((item, index) => <PatchEvidence key={JSON.stringify([item.file, item.line, index])} item={item} patchUrl={patchUrl} />)}</ul>}
        </li>;
      })}</ul>
      {result.risks.length > 0 && <div>
        <h5 className="font-medium text-[var(--ink-2)]">{t("Risks")}</h5>
        <ul className="mt-1 flex flex-col gap-1">{result.risks.map((risk, index) => <li key={index} className="flex items-start gap-2">
          <span className={`badge shrink-0 ${RISKS[risk.severity][1]}`}>{t(RISKS[risk.severity][0])}</span>
          <span>{risk.note}</span>
        </li>)}</ul>
      </div>}
    </div>}
  </div>;
}

export function AcceptanceReport({ submissionId, followDraft = false }: { submissionId: string; followDraft?: boolean }) {
  return <SubmissionReport key={submissionId} submissionId={submissionId} followDraft={followDraft} />;
}

function SubmissionReport({ submissionId, followDraft }: { submissionId: string; followDraft: boolean }) {
  const { t } = useUiPreferences();
  const [review, setReview] = useState<Review | null>(null);

  useEffect(() => {
    let active = true, timer: ReturnType<typeof setTimeout> | undefined;
    let retries = 0;
    const tick = async () => {
      const data = await graphqlRequest<{ submissionReview: Review | null }>(`query SubmissionReview($id: ID!) { submissionReview(submissionId: $id) { patchUrl patchSha256 status lint flags ai aiModel criteria } }`, { id: submissionId }).catch(() => null);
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

  return <section className="my-3 rounded-lg border border-[var(--line)] p-3 text-sm" aria-label={t("Acceptance report")}>
    <div className="flex flex-wrap items-center gap-2">
      <h3 className="font-medium">{t("Acceptance report")}</h3>
      {ACTIVE.includes(review.status) && <span role="status" className="inline-flex items-center gap-2 text-[var(--ink-2)]">
        <Loader2 size={14} className="motion-safe:animate-spin" aria-hidden="true" />{followDraft ? t("Report is being prepared. You can submit while you wait.") : t("Report is being prepared")}
      </span>}
      {review.status === "FAILED" && <span className="badge b-bad">{t("The report could not be made")}</span>}
    </div>
    {review.patchUrl && <a className="text-xs text-[var(--link)] underline" href={review.patchUrl}>{t("Download submitted patch")}</a>}
    {review.status === "FAILED" && <p className="mt-2 text-xs text-[var(--ink-2)]">{t("This does not affect your tests or the submission.")}</p>}
    {review.status === "DONE" && <div className="mt-2 flex flex-col gap-2">
      <div>
        <h4 className="text-xs font-medium text-[var(--ink-2)]">{t("Lint")}</h4>
        {lint && lint.findings.length > 0 ? <details>
          <summary className="cursor-pointer text-xs mono">{lintSummary(lint.findings, t)}</summary>
          <ul className="mt-1 flex flex-col gap-1 text-xs">{lint.findings.map((finding) => <li key={`${finding.file}:${finding.line}:${finding.rule}`}><span className="mono">{finding.file}:{finding.line}</span> <span className="mono text-[var(--ink-3)]">{finding.rule}</span> <span>{finding.message}</span></li>)}</ul>
        </details> : <p className="text-xs text-[var(--ink-3)]">{lint ? t("No lint findings on the lines you added") : t("Lint unavailable")}</p>}
      </div>
      {flags.length > 0 && <div>
        <h4 className="text-xs font-medium text-[var(--ink-2)]">{t("Flags")}</h4>
        <ul className="list-disc pl-4 text-xs">{flags.map((flag) => <li key={flag}>{PATCH_FLAG_LABELS[flag as keyof typeof PATCH_FLAG_LABELS] ?? flag}</li>)}</ul>
      </div>}
      <AiSection key={JSON.stringify([review.patchSha256, review.patchUrl])} ai={review.ai} aiModel={review.aiModel} criteria={review.criteria} patchUrl={review.patchUrl} />
      <p className="text-xs text-[var(--ink-3)]">{t("Advisory only. This report never blocks a release.")}</p>
    </div>}
  </section>;
}
