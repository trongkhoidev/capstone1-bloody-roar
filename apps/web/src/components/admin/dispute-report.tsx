"use client";

import type { runDisputeAnalysis } from "@bloody-roar/shared/dispute/analyze";
import { useState } from "react";
import { graphqlRequest } from "@/lib/graphql-client";
import { useUiPreferences } from "@/lib/ui-preferences";

type Report = Awaited<ReturnType<typeof runDisputeAnalysis>>;
type Evidence = {
  id: string;
  side: string;
  statement: string;
  manifestHash: string;
  files: { name: string; downloadUrl: string; sha256: string; size: number }[];
};
const query = `query AdminEvidence($issueId: ID!) { evidenceFiles(issueId: $issueId) { id side statement manifestHash files { name downloadUrl sha256 size } } }`;
const percent = (bps: number) => (bps / 100).toFixed(2) + "%";
const box = "rounded-lg border border-[var(--line)] bg-[var(--surface)] p-4 space-y-2";
const link = "text-[var(--link)] underline underline-offset-2";
const split = (bps: number | null, t: ReturnType<typeof useUiPreferences>["t"]) =>
  bps == null ? t("Insufficient evidence") : t("Client {client} · Developer {developer}", { client: percent(bps), developer: percent(10000 - bps) });

function parse(raw: string) {
  try {
    return JSON.parse(raw) as Report;
  } catch {
    return null;
  }
}

export function DisputeReport({
  raw,
  status,
  issueId,
}: {
  raw?: string | null | undefined;
  status?: string | null | undefined;
  issueId: string;
}) {
  const { t, rich, locale } = useUiPreferences();
  const date = (value: string | Date) => new Date(value).toLocaleString(locale);
  const [selected, setSelected] = useState<{ id: string; quote: string }>();
  const [evidence, setEvidence] = useState<Evidence[]>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const data = raw ? parse(raw) : null;
  const report = data?.version === 3 && status === "COMPLETED" ? data : null;
  const sources = report?.sources ?? [];
  const index = sources.findIndex((s) => s.id === selected?.id);
  const source = sources[index];
  const load = async (fileId?: string) => {
    setLoading(true);
    setError("");
    try {
      const result = await graphqlRequest<{ evidenceFiles: Evidence[] }>(query, { issueId });
      setEvidence(result.evidenceFiles);
      if (fileId) {
        for (const entry of result.evidenceFiles) {
          const file = entry.files.find((_, i) => entry.id + "-" + i === fileId);
          if (file) {
            const anchor = document.createElement("a");
            anchor.href = file.downloadUrl;
            anchor.download = file.name;
            anchor.click();
            return;
          }
        }
        setError("This file is no longer linked to the dispute.");
      }
    } catch {
      setError("Could not retrieve evidence. Try again.");
    } finally {
      setLoading(false);
    }
  };
  const cite = (id: string, quote = "") => {
    const item = sources.find((s) => s.id === id);
    return item ? (
      <button className={link} type="button" key={id} onClick={() => setSelected({ id, quote })}>
        {item.label} · {item.id.slice(-6)}
      </button>
    ) : null;
  };
  return (
    <div className="space-y-4 break-words text-sm leading-6 text-[var(--ink)]">
      <button className={link} disabled={loading} onClick={() => void load()}>
        {loading ? t("Loading evidence…") : t("Statements & evidence files")}
      </button>
      {error && <p role="alert">{t(error)}</p>}
      {evidence && (
        <div className="grid gap-3 md:grid-cols-2">
          {["CLIENT", "DEVELOPER"].map((side) => {
            const party = evidence.find((row) => row.side === side);
            return (
              <section key={side} className={box}>
                <h3 className="font-semibold">{side}</h3>
                <p className="whitespace-pre-wrap">{party?.statement ?? t("No verified statement available")}</p>
                {party?.files.map((f, i) => (
                  <div key={i}>
                    <button className={link} disabled={loading} onClick={() => void load(party.id + "-" + i)}>
                      {f.name}
                    </button>{" "}{rich("· {size} KB", { size: Math.ceil(f.size / 1024) })}{" "}
                    <span title={f.sha256} className="mono">
                      {f.sha256.slice(0, 12)}…
                    </span>
                  </div>
                ))}
              </section>
            );
          })}
        </div>
      )}
      {status && (
        <p role="status">{rich("AI review · {_}", { _: status === "UNAVAILABLE" ? t("AI is not configured") : status.replaceAll("_", " ") })}</p>
      )}
      {raw && !report && (
        <p className="text-[var(--warn)]">
          {status === "COMPLETED"
            ? t("Legacy analysis. Run a new review to verify sources.")
            : t("Previous analysis is out of date.")}
        </p>
      )}
      {data && data.version !== 3 && typeof data.summary === "string" && (
        <details>
          <summary>{t("Previous summary")}</summary>
          {data.summary}
        </details>
      )}
      {report && (
        <>
          <section className={box}>
            <h3 className="font-semibold">{t("Case summary")}</h3>
            <p>{report.summary}</p>
            {sources
              .filter((s) => s.type === "SUBMISSION" && s.url && /^https:\/\/github\.com\//i.test(s.url))
              .map((s) => (
                <a key={s.id} className={link + " block"} href={s.url} target="_blank" rel="noreferrer">
                  {rich("{label} · Open pull request", { label: s.label })}</a>
              ))}
            <p className="text-[var(--ink-2)]">{rich("Reviewed {generatedAt} · {scanned}/{total} messages scanned · {count}/{count2} files analyzed", { generatedAt: date(report.generatedAt), scanned: report.chat.scanned, total: report.chat.total, count: report.files.filter((f) => f.status === "Analyzed").length, count2: report.files.length })}</p>
            {report.files.map((file) => (
              <div key={file.id}>
                {file.side} ·{" "}
                <button className={link} onClick={() => void load(file.id)}>
                  {file.name}
                </button>{" "}
                · {file.integrity} · {file.status}
              </div>
            ))}
            {report.degraded && (
              <p className="text-[var(--warn)]">
                {rich("{count} of {count2} reviewers available", { count: report.reviews.filter((r) => r.report).length, count2: report.reviews.length })}</p>
            )}
            {report.splitDecision && !report.degraded && <p className="text-[var(--warn)]">{t("Reviewers disagree")}</p>}
            {[...new Set([...report.gaps, ...report.integrityConcerns, ...report.missingEvidence])].map((note) => (
              <p className="text-[var(--warn)]" key={note}>
                {note}
              </p>
            ))}
          </section>
          <section className={box}>
            <h3 className="font-semibold">{t("Findings and sources")}</h3>
            {report.findings.map((f, i) => (
              <div key={i} className="border-t border-[var(--line)] py-2">
                <p className="text-xs font-medium text-[var(--ink-2)]">
                  {f.kind} · {f.side}
                </p>
                <p>{f.finding}</p>
                <blockquote className="pl-3 border-l-2 border-[var(--line-2)]">“{f.quote}”</blockquote>
                {cite(f.evidenceId, f.quote)}
              </div>
            ))}
          </section>
          <section className={box}>
            <h3 className="font-semibold">{t("Acceptance criteria")}</h3>
            {report.criteria.length === 0 && <p>{t("No approved criteria available")}</p>}
            {report.criteria.map((c) => (
              <div className="border-t border-[var(--line)] py-2" key={c.id}>
                <strong
                  className={
                    c.verdict === "met"
                      ? "text-[var(--ok)]"
                      : c.verdict === "not_met"
                        ? "text-[var(--bad)]"
                        : "text-[var(--warn)]"
                  }
                >
                  {c.verdict.replaceAll("_", " ").toUpperCase()}
                </strong>{" "}
                · {c.text}
                <p>{c.note}</p>
                <div className="flex flex-wrap gap-3">{c.evidenceIds.map((id) => cite(id))}</div>
              </div>
            ))}
          </section>
          <details className={box}>
            <summary className="cursor-pointer font-semibold">{t("Conversation and timeline")}</summary>
            {report.deliveryDeadline && <p>{rich("Delivery deadline · {deliveryDeadline}", { deliveryDeadline: date(report.deliveryDeadline) })}</p>}
            {report.rulingHistory && (
              <p>{rich("Challenged {challengedAt} by {challenger} · {rationale}", { challengedAt: date(report.rulingHistory.challengedAt), challenger: report.rulingHistory.challenger, rationale: report.rulingHistory.rationale })}
              </p>
            )}
            {report.chat.events.map((event, i) => (
              <div key={i}>
                <strong>{event.type.replaceAll("_", " ")}</strong> {event.note}
                <div className="flex flex-wrap gap-3">{event.messageIds.map((id) => cite(id))}</div>
              </div>
            ))}
            {sources
              .filter((s) => s.at)
              .sort((a, b) => a.at!.localeCompare(b.at!))
              .map((s) => (
                <div key={s.id}>
                  {date(s.at!)} · {s.side} {cite(s.id)}
                </div>
              ))}
          </details>
          <section className={box}>
            <h3 className="font-semibold">{t("Check before ruling")}</h3>
            {report.questionsForAdmin.map((q, i) => (
              <p key={i}>{q}</p>
            ))}
            {report.disagreements.map((d, i) => (
              <div key={i}>
                <strong>{d.topic}</strong>
                <p>A · {d.reviewerA}</p>
                <p>B · {d.reviewerB}</p>
                {d.reviewerC && <p>C · {d.reviewerC}</p>}
                <p>{d.resolution}</p>
              </div>
            ))}
            <p>{report.reasoning}</p>
            <details>
              <summary className="cursor-pointer">{t("Independent reviews")}</summary>
              {report.reviews.map((r) => (
                <div key={r.label} className="py-2">
                  <strong>
                    {r.label} · {r.provider} · {r.model}
                    {"effort" in r && r.effort ? " · " + r.effort : ""}
                  </strong>
                  <p>{r.report ? split(r.report.suggestedClientBps, t) : t("Unavailable")}</p>
                  <p>{r.report?.reasoning}</p>
                </div>
              ))}
              {report.agreement.map((a, i) => (
                <p key={i}>{a}</p>
              ))}
            </details>
            <p className="font-semibold">{rich("Advisory only · {suggestedClientBps}", { suggestedClientBps: split(report.suggestedClientBps, t) })}</p>
            <p className="text-xs text-[var(--ink-2)]">
              {rich("{model}{thinking} · Model confidence {confidenceScore}% (uncalibrated)", { model: report.final.model, thinking: report.final.thinking ? " · Thinking " + report.final.thinking : "", confidenceScore: Math.round(report.confidenceScore * 100) })}</p>
          </section>
        </>
      )}
      {source && (
        <dialog
          aria-label={t("Evidence source")}
          className="fixed inset-0 z-50 m-auto max-h-[85vh] w-[min(94vw,48rem)] overflow-auto rounded-xl bg-[var(--surface)] text-[var(--ink)] p-5 backdrop:bg-black/40"
          ref={(node) => {
            if (node && !node.open) node.showModal?.();
          }}
          onClose={() => setSelected(undefined)}
        >
          <button className={link + " sticky top-0 float-right bg-[var(--surface)]"} onClick={() => setSelected(undefined)}>{t("Close")}</button>
          <h3 className="font-semibold">{source.label}</h3>
          {(source.type === "MESSAGE"
            ? sources.slice(Math.max(index - 2, 0), index + 3).filter((s) => s.type === "MESSAGE")
            : [source]
          ).map((s) => (
            <div key={s.id} className={s === source ? "bg-[var(--tag-bg)] p-3 my-3" : "p-3"}>
              <p>
                {s.side} {s.at && date(s.at)}
              </p>
              {s.patchSha256 && <p className="mono break-all text-xs">{rich("Patch SHA-256 · {patchSha256}", { patchSha256: s.patchSha256 })}</p>}
              <p className="whitespace-pre-wrap break-all">
                {s === source && selected?.quote && s.text.includes(selected.quote) ? (
                  <>
                    {s.text.slice(0, s.text.indexOf(selected.quote))}
                    <mark ref={(node) => node?.scrollIntoView?.({ block: "center" })}>{selected.quote}</mark>
                    {s.text.slice(s.text.indexOf(selected.quote) + selected.quote.length)}
                  </>
                ) : (
                  s.text
                )}
              </p>
              {s.url && /^https:\/\/github\.com\//i.test(s.url) && (
                <a href={s.url} target="_blank" rel="noreferrer" className={link}>{t("Open pull request")}</a>
              )}
            </div>
          ))}
          {source.type === "FILE" && (
            <button className={link} onClick={() => void load(source.id)}>{t("Download original")}</button>
          )}
        </dialog>
      )}
    </div>
  );
}
