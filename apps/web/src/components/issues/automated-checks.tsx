"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Loader2, Sparkles } from "lucide-react";
import type { BugBriefV2, CallTarget } from "@bloody-roar/shared/testgen";
import { Button } from "@/components/ui/button";
import { graphqlRequest } from "@/lib/graphql-client";

const probeFields = "id call status actual error";
const ANALYZE = "mutation AnalyzeBugForTests($issueId:String!,$expectedResult:String!,$ignoreImages:Boolean){analyzeBugForTests(issueId:$issueId,expectedResult:$expectedResult,ignoreImages:$ignoreImages)}";
const ENQUEUE = `mutation EnqueueBugProbes($issueId:String!,$calls:String!,$fresh:Boolean){enqueueBugProbes(issueId:$issueId,calls:$calls,fresh:$fresh){${probeFields}}}`;
const READ = `query BugProbes($issueId:String!,$ids:[String!]!){bugProbes(issueId:$issueId,ids:$ids){${probeFields}}}`;
const NORMALIZE = "mutation NormalizeExpected($issueId:String!,$call:String!,$text:String!){normalizeExpected(issueId:$issueId,call:$call,text:$text)}";
const CONFIRM = "mutation ConfirmBugBriefV2($issueId:String!,$description:String!,$examples:String!,$expectedResult:String){confirmBugBriefV2(issueId:$issueId,description:$description,examples:$examples,expectedResult:$expectedResult){errors warnings briefHash}}";

type Probe = { id: string; call: string; status: string; actual: string | null; error: string | null };
type Analysis = { calls: Array<CallTarget & { expected?: string; quote?: string }>; reason?: string; images: { count: number; status: "NONE" | "READ" | "UNAVAILABLE" | "IGNORED" }; imageQuestion?: string };
export type Question = { probe: Probe; call: CallTarget; suggested?: string | undefined; source: string };
type Answer = { pick: "suggested" | "keep" | "skip" | "other"; text: string; literal: string | null; confirmed: boolean };
type ImageAnswer = { pick: "same" | "ignore" | "other"; text: string };
export type IssueSummary = { description: string; imageCount: number; skills: string[] };

const callText = (call: CallTarget) => `${call.export}(${call.args.join(", ")})`;
const keyOf = (call: CallTarget) => JSON.stringify([call.file, call.export, call.args]);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((resolve) => { const timer = setTimeout(resolve, ms); signal.addEventListener("abort", () => { clearTimeout(timer); resolve(); }); });
const field = "block w-full rounded-lg border border-[var(--line-2)] bg-[var(--surface)] px-3 text-sm text-[var(--ink)]";

export function ExpectedResultStep({ issueId, issue, fileCount, stored, recoveryId, onConfirmed, onManual, onUseSaved }: {
  issueId: string; issue: IssueSummary; fileCount: number; stored: BugBriefV2 | null; recoveryId?: string | undefined;
  onConfirmed: () => Promise<void>; onManual: () => void; onUseSaved?: (() => void) | undefined;
}) {
  const [expected, setExpected] = useState(stored?.expectedResult ?? "");
  const [phase, setPhase] = useState<"idle" | "analyzing" | "measuring" | "asking" | "saving">("idle");
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [recovering, setRecovering] = useState(false);
  const [noRun, setNoRun] = useState(false);
  const [message, setMessage] = useState("");
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  const measure = async (calls: CallTarget[], fresh: boolean, signal: AbortSignal) => {
    let { enqueueBugProbes: probes } = await graphqlRequest<{ enqueueBugProbes: Probe[] }>(ENQUEUE, { issueId, calls: JSON.stringify(calls), fresh }, signal);
    while (!signal.aborted && probes.some((p) => p.status === "QUEUED" || p.status === "RUNNING")) {
      await sleep(1500, signal);
      if (signal.aborted) break;
      probes = (await graphqlRequest<{ bugProbes: Probe[] }>(READ, { issueId, ids: probes.map((p) => p.id) }, signal)).bugProbes;
    }
    return probes.filter((p) => p.status === "DONE" && p.actual !== null);
  };
  const work = async (task: (signal: AbortSignal) => Promise<void>) => {
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    setMessage(""); setNoRun(false);
    await task(abort.signal).catch((error: unknown) => {
      if (abort.signal.aborted) return;
      setPhase("idle");
      setMessage(error instanceof Error ? error.message : "Could not prepare the tests. Try again.");
    });
  };
  const analyze = (expectedResult: string, ignoreImages = false) => work(async (signal) => {
    setPhase("analyzing"); setRecovering(false); setAnalysis(null);
    const result = JSON.parse((await graphqlRequest<{ analyzeBugForTests: string }>(ANALYZE, { issueId, expectedResult, ignoreImages }, signal)).analyzeBugForTests) as Analysis;
    if (signal.aborted) return;
    setAnalysis(result);
    if (!result.calls.length) { setPhase("idle"); setNoRun(true); return; }
    setPhase("measuring");
    const done = await measure(result.calls.map(({ file, export: name, args }) => ({ file, export: name, args })), false, signal);
    if (signal.aborted) return;
    if (!done.length) { setPhase("idle"); setNoRun(true); return; }
    const suggestions = new Map(result.calls.map((c) => [keyOf(c), c.expected]));
    setQuestions(done.slice(0, result.imageQuestion ? 2 : 3).map((probe) => {
      const call = JSON.parse(probe.call) as CallTarget;
      return { probe, call, suggested: suggestions.get(keyOf(call)), source: "from your expected result" };
    }));
    setPhase("asking");
  });
  const recover = () => work(async (signal) => {
    const example = stored?.examples.find((e) => e.id === recoveryId);
    if (!example) return;
    setPhase("measuring"); setRecovering(true); setAnalysis(null);
    const [probe] = await measure([example.call], true, signal);
    if (signal.aborted) return;
    if (!probe) { setPhase("idle"); setNoRun(true); return; }
    setQuestions([{ probe, call: example.call, suggested: example.kind === "bug" ? example.expected : undefined, source: "your earlier answer" }]);
    setPhase("asking");
  });
  const submit = (answers: Answer[], image: ImageAnswer | null) => {
    if (image?.pick === "ignore") return void analyze(expected, true);
    if (image?.pick === "other") return void analyze(`${expected}\n\nAbout the screenshot: ${image.text.trim()}`);
    void work(async (signal) => {
      setPhase("saving");
      const chosen = questions.flatMap((q, i) => {
        const answer = answers[i]!;
        if (answer.pick === "skip") return [];
        const value = answer.pick === "keep" ? q.probe.actual! : answer.pick === "suggested" ? q.suggested! : answer.literal!;
        return [{ kind: answer.pick === "keep" ? "guard" : "bug", call: q.call, probeId: q.probe.id, expected: value }];
      });
      const kept = recovering && stored ? stored.examples.filter((e) => e.id !== recoveryId).map(({ kind, call, probeId, expected: value }) => ({ kind, call, probeId, expected: value })) : [];
      const examples = [...kept, ...chosen].map((example, i) => ({ id: `EX-${i + 1}`, ...example }));
      const expectedResult = expected.trim() || stored?.expectedResult;
      const { confirmBugBriefV2: result } = await graphqlRequest<{ confirmBugBriefV2: { errors: string[]; warnings: string[]; briefHash: string | null } }>(CONFIRM, {
        issueId, description: (issue.description.trim() || stored?.description || expected).slice(0, 4000), examples: JSON.stringify(examples), expectedResult: expectedResult || null,
      }, signal);
      if (signal.aborted) return;
      if (!result.briefHash) { setPhase("asking"); setMessage(result.errors.join(" ") || "Could not save these answers."); return; }
      setPhase("idle"); setQuestions([]);
      await onConfirmed();
    });
  };
  const cancel = () => { controller.current?.abort(); setPhase("idle"); };

  if (phase === "analyzing" || phase === "measuring") {
    const images = analysis?.images;
    const fn = analysis?.calls[0];
    const rows: Array<[string, string, boolean]> = recovering ? [["Running it on your current code", "", true]] : [
      ["Reading title, description and skills", issue.skills.join(" · "), true],
      ...(issue.imageCount ? [["Reading the screenshot", images ? images.status === "READ" ? plural(images.count, "screenshot") : images.status === "IGNORED" ? "Ignored" : "Could not read the screenshot" : "", true] as [string, string, boolean]] : []),
      ["Reading your source code", plural(fileCount, "file"), true],
      ["Finding the function behind the bug", fn ? fn.export : "", true],
      ["Running it on your code", phase === "measuring" && analysis ? plural(analysis.calls.length, "call") : "", phase === "measuring"],
    ];
    const at = phase === "analyzing" ? 0 : rows.length - 1;
    return <div className="space-y-4">
      <div><h3 className="text-[15px] font-semibold">Reading your bounty and code</h3><p className="text-sm text-[var(--ink-2)]">You can leave this page. Come back to confirm the results.</p></div>
      <ul className="space-y-2.5" aria-live="polite">{rows.map(([label, detail], i) => {
        const done = phase === "measuring" ? i < at : false;
        const active = phase === "analyzing" ? i < rows.length - 1 : i === at;
        return <li key={label} className={`flex items-center gap-2.5 text-sm ${done || active ? "text-[var(--ink)]" : "text-[var(--ink-3)]"}`}>
          {done ? <Check aria-label="Done" className="h-[18px] w-[18px] text-[var(--ok)]" /> : active ? <Loader2 aria-label="Working" className="h-[18px] w-[18px] text-[var(--link)] motion-safe:animate-spin" /> : <span aria-hidden className="inline-flex h-[18px] w-[18px] items-center justify-center"><span className="h-2 w-2 rounded-full bg-[var(--line-2)]" /></span>}
          <span>{label}</span>{detail && <span className="mono text-xs text-[var(--ink-3)]">{detail}</span>}
        </li>;
      })}</ul>
      <Button type="button" variant="outline" className="h-11" onClick={cancel}>Cancel</Button>
    </div>;
  }

  const ready = expected.trim().length > 0 && expected.length <= 2000;
  return <div className="space-y-[18px]">
    {recoveryId && stored ? <div className="space-y-2 rounded-lg bg-[var(--warn-bg)] p-3 text-sm text-[var(--warn)]">
      <p>{recoveryId} returned a different value on your current code. Confirm what it should return.</p>
      {phase === "idle" && <Button type="button" className="h-11" onClick={() => void recover()}>Answer 1 question</Button>}
    </div> : null}
    <div>
      <label htmlFor="expected-result" className="block text-[15px] font-semibold">What should happen instead?</label>
      <p className="mb-2 text-sm text-[var(--ink-2)]">Write the correct results. Concrete values give the most accurate tests.</p>
      <textarea id="expected-result" rows={4} maxLength={2000} className={`${field} py-3 leading-6`} placeholder="e.g. fee(100) returns 2.5, not 2." value={expected} onChange={(e) => setExpected(e.target.value)} />
    </div>
    <div className="rounded-lg bg-[var(--surface-2)] px-4 py-3.5">
      <p className="mb-2 text-sm font-semibold">AI will read</p>
      <ul className="grid gap-x-4 gap-y-1.5 text-sm text-[var(--ink-2)] sm:grid-cols-2">
        <li>Title and description</li>
        {issue.imageCount > 0 && <li>{plural(issue.imageCount, "screenshot")} in the description</li>}
        {issue.skills.length > 0 && <li>Skills: {issue.skills.join(", ")}</li>}
        <li>Your source code ({plural(fileCount, "file")})</li>
        <li>Your expected result</li>
      </ul>
    </div>
    {noRun && <div role="status" className="space-y-1 text-sm">
      {analysis?.images.status === "UNAVAILABLE" && <p className="text-[var(--ink-3)]">Could not read the screenshot</p>}
      <p className="font-medium">We could not run this code directly.</p>
      <Button type="button" variant="link" className="h-11 px-0" onClick={onManual}>Add a test manually</Button>
    </div>}
    {message && phase === "idle" && <p role="alert" className="text-sm text-[var(--bad)]">{message}</p>}
    {!recoveryId && phase === "idle" && <div className="flex flex-wrap items-center gap-4">
      <Button type="button" className="h-11 px-5" disabled={!ready} aria-describedby="generate-hint" onClick={() => void analyze(expected.trim())}><Sparkles className="mr-2 h-4 w-4" />Generate tests</Button>
      <span id="generate-hint" className="text-sm text-[var(--ink-3)]">{ready ? "About 1 minute. AI may ask up to 3 questions." : "Write what should happen first."}</span>
      {onUseSaved && <Button type="button" variant="link" className="h-11 px-0" onClick={onUseSaved}>Use the saved brief</Button>}
    </div>}
    {(phase === "asking" || phase === "saving") && <ConfirmTestsDialog questions={questions} imageQuestion={recovering ? undefined : analysis?.imageQuestion} busy={phase === "saving"} error={message}
      onClose={() => { controller.current?.abort(); setPhase("idle"); setMessage(""); }} onSubmit={submit}
      normalize={(call, text) => graphqlRequest<{ normalizeExpected: string }>(NORMALIZE, { issueId, call: JSON.stringify(call), text }).then((r) => r.normalizeExpected)} />}
  </div>;
}

export function ConfirmTestsDialog({ questions, imageQuestion, busy, error, onClose, onSubmit, normalize }: {
  questions: Question[]; imageQuestion?: string | undefined; busy: boolean; error: string;
  onClose: () => void; onSubmit: (answers: Answer[], image: ImageAnswer | null) => void; normalize: (call: CallTarget, text: string) => Promise<string>;
}) {
  const [answers, setAnswers] = useState<Answer[]>(() => questions.map((q) => ({ pick: q.suggested ? "suggested" : "other", text: "", literal: null, confirmed: false })));
  const [image, setImage] = useState<ImageAnswer | null>(imageQuestion ? { pick: "same", text: "" } : null);
  const [checking, setChecking] = useState<number | null>(null);
  const [checkError, setCheckError] = useState<Record<number, string>>({});
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => { first.current?.focus(); }, []);
  useEffect(() => {
    const close = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [onClose]);
  const set = (i: number, change: Partial<Answer>) => setAnswers((old) => old.map((a, j) => j === i ? { ...a, ...change } : a));
  const check = async (i: number) => {
    setChecking(i);
    setCheckError((old) => ({ ...old, [i]: "" }));
    await normalize(questions[i]!.call, answers[i]!.text)
      .then((literal) => set(i, { literal, confirmed: false }))
      .catch((e: unknown) => setCheckError((old) => ({ ...old, [i]: e instanceof Error ? e.message : "Could not check this value." })));
    setChecking(null);
  };
  const reanalyze = image?.pick === "ignore" || image?.pick === "other";
  const reason = image?.pick === "other" && !image.text.trim() ? "Tell us what the screenshot shows."
    : answers.map((a, i) => a.pick !== "other" ? "" : !a.text.trim() ? `Type your answer to question ${i + 1}.` : !a.literal || !a.confirmed ? `Confirm the value we will check for question ${i + 1}.` : "").find(Boolean)
    ?? (!reanalyze && !answers.some((a) => a.pick === "suggested" || a.pick === "other") ? "Choose an expected result for at least one question." : "");
  const fn = questions[0]?.call;
  const count = questions.length + (imageQuestion ? 1 : 0);
  const option = (on: boolean) => `flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border px-3 text-sm ${on ? "border-[var(--ink)] bg-[var(--surface-2)]" : "border-[var(--line)] bg-[var(--surface)]"}`;

  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-6">
    <div role="dialog" aria-modal="true" aria-labelledby="confirm-tests-title" className="max-h-[90vh] w-full max-w-[620px] overflow-auto rounded-xl bg-[var(--surface)] text-[var(--ink)] shadow-xl">
      <div className="border-b border-[var(--line)] px-6 py-5">
        <h2 id="confirm-tests-title" className="text-[17px] font-semibold">{count === 1 ? "1 quick question" : `${count} quick questions`} before we write tests</h2>
        {fn && <p className="mt-1 text-sm text-[var(--ink-2)]">We ran <span className="mono">{fn.export}</span> in {fn.file} on your code. Answers are pre-filled from your description and expected result.</p>}
      </div>
      <div className="px-6 py-2">
        {questions.map((q, i) => {
          const a = answers[i]!;
          const name = `question-${i}`;
          const choices: Array<[Answer["pick"], string, string]> = [
            ...(q.suggested ? [["suggested", q.suggested, q.source] as [Answer["pick"], string, string]] : []),
            ["keep", "Keep current result", "current result"], ["skip", "Not sure, skip", ""], ["other", "Other, type your own answer", ""],
          ];
          return <fieldset key={q.probe.id} className={`py-4 ${i ? "border-t border-[var(--line)]" : ""}`}>
            <legend className="text-sm font-semibold"><span className="mono mr-1.5 text-[var(--ink-3)]">{i + 1}</span>{q.suggested ? `Is ${q.suggested} the right result here?` : `What should ${callText(q.call)} return?`}</legend>
            <p className="mono my-2.5 rounded-md bg-[var(--surface-2)] px-2.5 py-2 text-xs text-[var(--ink-2)]">{callText(q.call)} → now returns {q.probe.actual}</p>
            <div className="flex flex-col gap-1.5">{choices.map(([pick, label, source], oi) => <label key={pick} className={option(a.pick === pick)}>
              <input ref={i === 0 && oi === 0 ? first : undefined} type="radio" name={name} checked={a.pick === pick} onChange={() => set(i, { pick })} className="h-4 w-4 accent-[var(--ink)]" />
              {label}{source && <span className="ml-auto text-[11px] text-[var(--ink-3)]">{source}</span>}
            </label>)}</div>
            {a.pick === "other" && <div className="ml-6 mt-2 space-y-2">
              <div className="flex gap-2">
                <input type="text" aria-label={`Your answer to question ${i + 1}`} maxLength={500} placeholder="e.g. 2.5" value={a.text} onChange={(e) => set(i, { text: e.target.value, literal: null, confirmed: false })} className={`${field} h-11 flex-1`} />
                <Button type="button" variant="outline" className="h-11" disabled={!a.text.trim() || checking === i} onClick={() => void check(i)}>Check this value</Button>
              </div>
              {checkError[i] && <p role="alert" className="text-xs text-[var(--bad)]">{checkError[i]}</p>}
              {a.literal && <div className="space-y-1 text-sm">
                <p className="mono">We will check: {a.literal}</p>
                <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={a.confirmed} onChange={(e) => set(i, { confirmed: e.target.checked })} className="h-4 w-4 accent-[var(--ink)]" />Use this value</label>
              </div>}
            </div>}
          </fieldset>;
        })}
        {imageQuestion && image && <fieldset className="border-t border-[var(--line)] py-4">
          <legend className="text-sm font-semibold"><span className="mono mr-1.5 text-[var(--ink-3)]">{questions.length + 1}</span>{imageQuestion}</legend>
          <div className="mt-2.5 flex flex-col gap-1.5">{([["same", "Yes, same bug", "from screenshot"], ["ignore", "No, ignore the screenshot", ""], ["other", "Other, type your own answer", ""]] as const).map(([pick, label, source]) => <label key={pick} className={option(image.pick === pick)}>
            <input type="radio" name="image-question" checked={image.pick === pick} onChange={() => setImage({ ...image, pick })} className="h-4 w-4 accent-[var(--ink)]" />
            {label}{source && <span className="ml-auto text-[11px] text-[var(--ink-3)]">{source}</span>}
          </label>)}</div>
          {image.pick === "other" && <input type="text" aria-label="Your answer about the screenshot" maxLength={500} placeholder="Tell us what the screenshot shows" value={image.text} onChange={(e) => setImage({ ...image, text: e.target.value })} className={`${field} ml-6 mt-2 h-11 w-[calc(100%-1.5rem)]`} />}
        </fieldset>}
      </div>
      {error && <p role="alert" className="px-6 pb-2 text-sm text-[var(--bad)]">{error}</p>}
      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[var(--line)] px-6 py-4">
        {reason && <p id="write-tests-reason" className="mr-auto text-sm text-[var(--ink-3)]">{reason}</p>}
        <Button type="button" variant="outline" className="h-11" onClick={onClose}>Edit expected result</Button>
        <Button type="button" className="h-11 px-5" disabled={busy || !!reason} aria-describedby={reason ? "write-tests-reason" : undefined} onClick={() => onSubmit(answers, image)}>{busy ? "Saving…" : "Write tests"}</Button>
      </div>
    </div>
  </div>;
}
