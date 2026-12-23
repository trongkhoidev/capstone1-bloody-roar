"use client";
import { literalType, literalTypesDiffer, pythonLiteral } from "@bloody-roar/shared/testgen/literal";

import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { AlertTriangle, Check, Loader2, Sparkles } from "lucide-react";
import type { BugBrief, BugBriefV2, ProbeTarget } from "@bloody-roar/shared/testgen";
import { MAX_EXAMPLES, deniesProviderRequirement, isScenario, targetLabel } from "@bloody-roar/shared/testgen/target";
import { Button } from "@/components/ui/button";
import { readGenerationJson } from "./test-generation-progress";
import { graphqlRequest } from "@/lib/graphql-client";
import { useUiPreferences } from "@/lib/ui-preferences";

const probeFields = "id call status actual error";
const ANALYZE = "mutation AnalyzeBugForTests($issueId:String!,$expectedResult:String!,$ignoreImages:Boolean,$answers:String,$attempts:String,$session:String,$criterion:Int){analyzeBugForTests(issueId:$issueId,expectedResult:$expectedResult,ignoreImages:$ignoreImages,answers:$answers,attempts:$attempts,session:$session,criterion:$criterion)}";
const ENQUEUE = `mutation EnqueueBugProbes($issueId:String!,$calls:String!,$fresh:Boolean,$session:String){enqueueBugProbes(issueId:$issueId,calls:$calls,fresh:$fresh,session:$session){${probeFields}}}`;
const READ = `query BugProbes($issueId:String!,$ids:[String!]!){bugProbes(issueId:$issueId,ids:$ids){${probeFields}}}`;
const NORMALIZE = "mutation NormalizeExpected($issueId:String!,$call:String!,$text:String!){normalizeExpected(issueId:$issueId,call:$call,text:$text)}";
const CONFIRM = "mutation ConfirmBugBriefV2($issueId:String!,$description:String!,$examples:String!,$expectedResult:String){confirmBugBriefV2(issueId:$issueId,description:$description,examples:$examples,expectedResult:$expectedResult){errors warnings briefHash}}";
const DRAFT = "mutation DraftBugBrief($issueId:String!,$expectedResult:String!,$answers:String,$session:String){draftBugBrief(issueId:$issueId,expectedResult:$expectedResult,answers:$answers,session:$session)}";
const SAVE_LEGACY = "mutation SaveIssueBrief($issueId:String!,$brief:String!){saveIssueBrief(issueId:$issueId,brief:$brief){errors warnings briefHash}}";

type Probe = { id: string; call: string; status: string; actual: string | null; error: string | null };
type Suggested = ProbeTarget & { expected?: string; quote?: string; criterion?: number; suspect?: string; fields?: string[] };
type AiQuestion = { id: string; text: string; options?: string[] };
type Analysis = { setup?: { capability: string; action: string }; framework?: "VITEST" | "PYTEST"; session?: string; round?: number; calls: Suggested[]; failures?: Failure[]; files?: string[]; criteria?: string[]; questions?: AiQuestion[]; reason?: string; images: { count: number; status: "NONE" | "READ" | "UNAVAILABLE" | "IGNORED" }; imageQuestion?: string };
type ClientAnswer = { question: string; answer: string };
type Failure = { label: string; error: string };
type Outcome = { reason: string; files: string[]; failures: Failure[]; tried: string; images?: Analysis["images"]["status"] };
type LegacyDraft = { actual: string; expected: string; steps: string[]; examples: Array<{ id: string; input: string; expected: string; actual: string; criterion?: number | undefined }>; focusFiles: string[]; files: string[] };
export type NeedsInfo = { exampleId: string; received: string; clientActual?: string };
export type Question = { framework?: "VITEST" | "PYTEST" | undefined; probe: Probe; call: ProbeTarget; suggested?: string | undefined; source: string; criterion?: number | undefined; suspect?: string | undefined; fields?: string[] | undefined; quote?: string | undefined };
type Answer = { pick: "suggested" | "keep" | "skip" | "other"; text: string; literal: string | null; confirmed: boolean; contract?: string };
type ImageAnswer = { pick: "same" | "ignore" | "other"; text: string };
export type IssueSummary = { description: string; imageCount: number; skills: string[] };
type Selections = { picks: Answer[]; image: ImageAnswer | null; editing: Record<number, boolean> };
type PendingChecks = Selections & {
  scope: string; expected: string; answers: ClientAnswer[]; session: string | null;
  questions: Question[]; analysis: Analysis | null; ignoreImages: boolean;
};
type Phase = "idle" | "retrying" | "analyzing" | "measuring" | "clarifying" | "asking" | "saving" | "drafting" | "legacy";

const quoted = (quote?: string) => quote ? `“${quote.length > 60 ? `${quote.slice(0, 59)}…` : quote}”` : "from your expected result";
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((resolve) => { const timer = setTimeout(resolve, ms); signal.addEventListener("abort", () => { clearTimeout(timer); resolve(); }); });
const field = "block w-full rounded-lg border border-[var(--line-2)] bg-[var(--surface)] px-3 text-sm text-[var(--ink)]";
const PROBE_ERRORS: Record<string, string> = {
  IMPORT_ERROR: "needs a missing dependency or import fixed in the source before measuring", SYNTAX_ERROR: "needs the check syntax fixed before measuring", RUNTIME_ERROR: "needs the local fixture or harness checked", NO_RESULT: "needs the runner restarted or its report checked",
  TIMEOUT: "took too long to run", NEEDS_SETUP: "needs objects or state built first", DEPENDENCIES: "could not install the project's dependencies",
  IMPORT_PATH: "could not be imported", EXCEPTION: "threw an error", VALUE_UNSUPPORTED: "returned a value we cannot compare", SENSITIVE_VALUE: "returned sensitive data",
  SOURCE_CHANGED: "stopped because the source changed", WORKER_LOST: "stopped because the test runner restarted", PROBE_FAILED: "stopped because the test runner failed", SCENARIO_FAILED: "failed to run",
};
const probeError = (code: string | null) => {
  const [key = "", detail] = (code ?? "").split(/:\s(.+)/);
  return `${PROBE_ERRORS[key] ?? "could not run"}${detail ? ` (${detail})` : ""}`;
};
const REASONS: Record<string, { title: string; body: string }> = {
  NEEDS_SETUP: { title: "AI could not run your code directly", body: "The bug needs objects or several steps set up first, and AI could not write a scenario that runs." },
  NEEDS_INFO: { title: "More reproduction details are needed", body: "Describe the actions, actual and expected results, frequency, environment and available test fixtures. Unknown details can stay unknown." },
  PROBES_FAILED: { title: "AI's checks could not run on your code", body: "AI wrote checks, but none of them ran on your current code." },
  PROBES_REJECTED: { title: "AI's checks did not follow the rules for your code", body: "AI wrote checks twice, and each time we had to reject them before running." },
};
const pyText = (node: unknown): string => {
  const [tag, ...rest] = node as [string, ...unknown[]];
  const list = (items: unknown[]) => items.map(pyText).join(", ");
  return tag === "s" ? `'${String(rest[0]).replaceAll("\\", "\\\\").replaceAll("'", "\\'")}'` : tag === "b" ? (rest[0] ? "True" : "False") : tag === "z" ? "None"
    : tag === "f" && /^-?\d+$/.test(String(rest[0])) ? `${rest[0]}.0`
    : tag === "l" ? `[${list(rest)}]` : tag === "t" ? `(${list(rest)}${rest.length === 1 ? "," : ""})` : tag === "d" ? `{${rest.map((entry) => (entry as unknown[]).map(pyText).join(": ")).join(", ")}}` : String(rest[0]);
};
const targetFramework = (call: ProbeTarget) => (isScenario(call) ? call.imports.some((item) => /\.py$/.test(item.file)) : /\.py$/.test(call.file)) ? "PYTEST" : "VITEST";
const storageKey = (issueId: string) => `br:testgen:${issueId}`;

export function pendingChecks(issueId: string, scope: string) {
  if (typeof window === "undefined") return null;
  const saved = readGenerationJson<PendingChecks>(window.sessionStorage.getItem(`br:testgen:confirm:${issueId}`));
  return saved?.scope === scope && saved.questions?.length && saved.questions.length === saved.picks?.length ? saved : null;
}

export function ExpectedResultStep({ issueId, issue, fileCount, stored, legacy, needsInfo, recoveryId, focus, autoStart, scope, onConfirmed, onManual, onUseSaved, onStatus, onCancelFocus }: {
  issueId: string; issue: IssueSummary; fileCount: number; stored: BugBriefV2 | null; legacy?: BugBrief | null; needsInfo?: NeedsInfo[]; recoveryId?: string | undefined;
  focus?: { index: number; text: string } | null; onConfirmed: () => Promise<void>; onManual: () => void; onUseSaved?: (() => void) | undefined;
  onStatus?: ((text: string | null) => void) | undefined; onCancelFocus?: () => void; autoStart?: string | undefined; scope: string;
}) {
  const { t, rich } = useUiPreferences();
  const draftKey = `br:testgen:confirm:${issueId}`;
  const [pending, setPending] = useState(() => focus || recoveryId ? null : pendingChecks(issueId, scope));
  const clearDraft = () => {
    setPending(null);
    window.sessionStorage.removeItem(draftKey);
    window.sessionStorage.removeItem(storageKey(issueId));
    window.localStorage.removeItem(storageKey(issueId));
  };
  const [expected, setExpected] = useState(pending?.expected ?? (focus ? `Requirement ${focus.index}: ${focus.text}` : stored?.expectedResult || legacy?.expected || issue.description.slice(0, 2000)));
  const [phase, setPhase] = useState<Phase>(pending ? "asking" : "idle");
  const [analysis, setAnalysis] = useState<Analysis | null>(pending?.analysis ?? null);
  const [questions, setQuestions] = useState<Question[]>(pending?.questions ?? []);
  const [clarify, setClarify] = useState<AiQuestion[]>([]);
  const [answers, setAnswers] = useState<ClientAnswer[]>(pending?.answers ?? []);
  const [session, setSession] = useState<string | null>(pending?.session ?? null);
  const [ignoreImages, setIgnoreImages] = useState(pending?.ignoreImages ?? false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(() => !expected.trim());
  useEffect(() => { if (outcome) setDetailsOpen(true); }, [outcome]);
  const initialExpected = useRef(expected);
  const [legacyDraft, setLegacyDraft] = useState<LegacyDraft | null>(null);
  const [recovering, setRecovering] = useState(false);
  const [message, setMessage] = useState("");
  const [startedAt, setStartedAt] = useState(0);
  const [now, setNow] = useState(0);
  const controller = useRef<AbortController | null>(null);
  const autoPending = useRef<string | null>(null);
  useEffect(() => () => {
    if (autoPending.current) { window.localStorage.removeItem(autoPending.current); started.current = false; }
    controller.current?.abort();
  }, []);
  const kept = focus && stored ? stored.examples : [];
  const room = MAX_EXAMPLES - kept.length;
  const legacyNeedsInfo = legacy && needsInfo?.length ? needsInfo : null;

  useEffect(() => {
    if (focus || recoveryId || pending) return;
    const saved = readGenerationJson<{ scope?: string; expected?: string; answers?: ClientAnswer[]; outcome?: Outcome; session?: string; analysis?: Analysis }>(
      window.sessionStorage.getItem(storageKey(issueId)) ?? window.localStorage.getItem(storageKey(issueId))
    );
    if (saved?.scope && saved.scope !== scope) {
      window.sessionStorage.removeItem(storageKey(issueId));
      window.localStorage.removeItem(storageKey(issueId));
      return;
    }
    if (!saved) return;
    if (saved.expected) setExpected(saved.expected);
    if (saved.answers) setAnswers(saved.answers);
    const staleSetup = saved.outcome?.reason === "NEEDS_SETUP" && saved.outcome.failures.some(f =>
      f.label === "Missing capability: http_provider" && deniesProviderRequirement(f.error));
    if (saved.outcome && !staleSetup) setOutcome(saved.outcome);
    if (saved.session) setSession(saved.session);
    if (saved.analysis && saved.expected && !saved.outcome) void resume.current(saved.expected, saved.answers ?? [], saved.session ?? null, saved.analysis);
  }, [issueId, focus, pending, scope, recoveryId]);
  useEffect(() => {
    if (focus || !outcome) return;
    window.localStorage.setItem(storageKey(issueId), JSON.stringify({ scope, expected, answers, outcome, session }));
  }, [issueId, focus, expected, answers, outcome, session, scope]);
  useEffect(() => {
    if (phase !== "analyzing" && phase !== "measuring" && phase !== "drafting") return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [phase]);
  useEffect(() => {
    onStatus?.(phase === "retrying" ? "Retrying failed checks…" : phase === "analyzing" || phase === "measuring" || phase === "drafting" ? "AI is reading your bounty and code. Keep this page open."
      : phase === "clarifying" ? "Answer AI's questions so it can write tests."
      : phase === "asking" || phase === "saving" ? "Confirm the expected results so AI can write tests."
      : phase === "legacy" ? "Check the brief AI drafted, then write tests."
      : legacyNeedsInfo ? "Fix the current results the test runner could not reproduce."
      : outcome ? "AI could not run your code directly. Let AI write the tests, or add one manually." : null);
  }, [onStatus, phase, outcome, legacyNeedsInfo]);
  useEffect(() => () => onStatus?.(null), [onStatus]);

  const measure = async (calls: ProbeTarget[], fresh: boolean, signal: AbortSignal, sessionId: string | null) => {
    let { enqueueBugProbes: probes } = await graphqlRequest<{ enqueueBugProbes: Probe[] }>(ENQUEUE, { issueId, calls: JSON.stringify(calls), fresh, session: sessionId }, signal);
    let seen = probes.map((p) => p.status).join();
    let deadline = Date.now() + 300_000;
    while (!signal.aborted && probes.some((p) => p.status === "QUEUED" || p.status === "RUNNING")) {
      await sleep(1500, signal);
      if (signal.aborted) break;
      probes = (await graphqlRequest<{ bugProbes: Probe[] }>(READ, { issueId, ids: probes.map((p) => p.id) }, signal)).bugProbes;
      const current = probes.map((p) => p.status).join();
      if (current !== seen) { seen = current; deadline = Date.now() + 300_000; }
      else if (Date.now() > deadline) throw new Error("The test runner did not answer. Try again in a few minutes.");
    }
    return probes;
  };
  const measured = (probe: Probe) => probe.status === "DONE" && probe.actual !== null;
  const work = async (task: (signal: AbortSignal) => Promise<void>) => {
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    setMessage("");
    await task(abort.signal).then(() => { if (!abort.signal.aborted) autoPending.current = null; }, (error: unknown) => {
      if (abort.signal.aborted) return;
      autoPending.current = null;
      setPhase(current => {
        if (current === "retrying") return "asking";
        if (current !== "saving") return "idle";
        return legacyDraft ? "legacy" : "asking";
      });
      setMessage(error instanceof Error ? error.message : "Could not prepare the tests. Try again.");
    });
  };
  const fingerprint = (text: string, given: ClientAnswer[]) => JSON.stringify([text.trim(), given]);

  const measureAnalysis = async (result: Analysis, signal: AbortSignal, next: string | null) => {
    const probes = await measure(result.calls.map((call): ProbeTarget => isScenario(call) ? { title: call.title, imports: call.imports, body: call.body } : { file: call.file, export: call.export, args: call.args }), false, signal, next);
    const asked = probes.flatMap((probe, i) => measured(probe) && probes.findIndex((p) => p.id === probe.id) === i ? [{ probe, call: JSON.parse(probe.call) as ProbeTarget, suggested: result.calls[i]?.expected, source: quoted(result.calls[i]?.quote), criterion: result.calls[i]?.criterion, suspect: result.calls[i]?.suspect, fields: result.calls[i]?.fields, quote: result.calls[i]?.quote, framework: result.framework }] : []);
    const failures = [...(result.failures ?? []), ...probes.filter((probe) => !measured(probe)).map((probe) => ({ label: targetLabel(JSON.parse(probe.call) as ProbeTarget), error: probe.error ?? "PROBE_FAILED" }))];
    return { probes, asked, failures };
  };

  const pass = async (signal: AbortSignal, text: string, given: ClientAnswer[], sessionId: string | null, options: { ignoreImages?: boolean; attempts?: Failure[]; repaired?: boolean; analysis?: Analysis }) => {
    clearDraft();
    setPhase("analyzing"); setRecovering(false); setAnalysis(null); setOutcome(null); setStartedAt(Date.now());
    const result = options.analysis ?? JSON.parse((await graphqlRequest<{ analyzeBugForTests: string }>(ANALYZE, {
      issueId, expectedResult: text, ignoreImages: options.ignoreImages ?? false, session: sessionId, criterion: focus?.index ?? null,
      answers: given.length ? JSON.stringify(given) : null, attempts: options.attempts?.length ? JSON.stringify(options.attempts) : null,
    }, signal)).analyzeBugForTests) as Analysis;
    if (signal.aborted) return;
    const next = result.session ?? sessionId;
    if (!focus) window.sessionStorage.setItem(storageKey(issueId), JSON.stringify({ scope, expected: text, answers: given, session: next, analysis: result }));
    setSession(next);
    setAnalysis(result);
    const stuck = (reason: string, failures: Failure[] = []) => {
      setPhase("idle");
      window.sessionStorage.removeItem(storageKey(issueId));
      setOutcome({ reason, files: result.files ?? [], failures, tried: fingerprint(text, given), images: result.images.status });
    };
    if (!result.calls.length) {
      if (result.questions?.length) { setClarify(result.questions); setPhase("clarifying"); return; }
      return stuck(result.reason ?? "NEEDS_SETUP", [...(result.failures ?? []), ...(result.setup ? [{ label: `Missing capability: ${result.setup.capability}`, error: result.setup.action }] : [])]);
    }
    setPhase("measuring"); setStartedAt(Date.now());
    const { probes, asked, failures } = await measureAnalysis(result, signal, next);
    if (signal.aborted) return;
    setAnalysis({ ...result, failures });
    if (asked.length) {
      if (room < 1) return stuck("FULL");
      setQuestions(asked.slice(0, room));
      setPhase("asking");
      return;
    }
    if (!options.repaired && probes.some((probe) => isScenario(JSON.parse(probe.call) as ProbeTarget) || probe.error === "NEEDS_SETUP")) {
      return pass(signal, text, given, next, { ignoreImages: options.ignoreImages ?? false, attempts: failures.map((f) => ({ label: f.label.slice(0, 200), error: probeError(f.error).slice(0, 300) })), repaired: true });
    }
    stuck("PROBES_FAILED", failures);
  };
  const analyze = (text: string, given = answers, ignoreImages = false) => {
    setIgnoreImages(ignoreImages);
    return work((signal) => pass(signal, text, given, session, { ignoreImages }));
  };
  const generateFresh = () => { setAnswers([]); setSession(null); setIgnoreImages(false); void work((signal) => pass(signal, expected.trim(), [], null, {})); };
  const resume = useRef((text: string, given: ClientAnswer[], sessionId: string | null, result: Analysis) =>
    work(signal => pass(signal, text, given, sessionId, { analysis: result })));
  const start = useRef(generateFresh);
  start.current = generateFresh;
  const started = useRef(false);
  useEffect(() => {
    if (!autoStart || pending || started.current || focus || recoveryId || legacyNeedsInfo || stored || legacy || !initialExpected.current.trim()) return;
    const key = `br:testgen:auto:${issueId}:${autoStart}`;
    if (window.localStorage.getItem(key) || window.sessionStorage.getItem(storageKey(issueId)) || window.localStorage.getItem(storageKey(issueId))) return;
    started.current = true;
    window.localStorage.setItem(key, "1");
    autoPending.current = key;
    start.current();
  }, [autoStart, pending, issueId, focus, recoveryId, legacyNeedsInfo, stored, legacy]);
  const answerClarify = (pairs: ClientAnswer[]) => {
    const given = [...answers, ...pairs].slice(-9);
    setAnswers(given);
    void work((signal) => pass(signal, expected.trim(), given, session, { ignoreImages }));
  };
  const recover = () => work(async (signal) => {
    const example = stored?.examples.find((e) => e.id === recoveryId);
    if (!example) return;
    setPhase("measuring"); setRecovering(true); setAnalysis(null); setOutcome(null); setStartedAt(Date.now());
    const [probe] = (await measure([example.call], true, signal, session)).filter(measured);
    if (signal.aborted) return;
    if (!probe) { setPhase("idle"); setOutcome({ reason: "PROBES_FAILED", files: [], failures: [{ label: targetLabel(example.call), error: "PROBE_FAILED" }], tried: "" }); return; }
    setQuestions([{ probe, call: example.call, suggested: example.kind === "bug" ? example.expected : undefined, framework: targetFramework(example.call), source: "your earlier answer", criterion: example.criterion }]);
    setPhase("asking");
  });
  const draftLegacy = () => work(async (signal) => {
    setQuestions([]);
    setPhase("drafting"); setStartedAt(Date.now());
    const draft = JSON.parse((await graphqlRequest<{ draftBugBrief: string }>(DRAFT, { issueId, expectedResult: expected.trim(), answers: answers.length ? JSON.stringify(answers) : null, session }, signal)).draftBugBrief) as LegacyDraft;
    if (signal.aborted) return;
    setLegacyDraft({ ...draft, examples: draft.examples.length ? draft.examples : [{ id: "EX-1", input: "", expected: "", actual: "" }] });
    setPhase("legacy");
  });
  const fixLegacy = () => {
    if (!legacy) return;
    setLegacyDraft({
      actual: legacy.actual, expected: legacy.expected, steps: legacy.steps, focusFiles: legacy.focusFiles, files: legacy.focusFiles,
      examples: legacy.examples.map((example) => ({ ...example, actual: needsInfo?.find((item) => item.exampleId === example.id)?.received || example.actual })),
    });
    setPhase("legacy");
  };
  const saveLegacy = (brief: BugBrief) => work(async (signal) => {
    setPhase("saving");
    const { saveIssueBrief: result } = await graphqlRequest<{ saveIssueBrief: { errors: string[]; warnings: string[]; briefHash: string | null } }>(SAVE_LEGACY, { issueId, brief: JSON.stringify(brief) }, signal);
    if (signal.aborted) return;
    if (!result.briefHash) { setPhase("legacy"); setMessage(result.errors.join(" ") || "Could not save this brief."); return; }
    clearDraft();
    setPhase("idle"); setLegacyDraft(null); setOutcome(null);
    await onConfirmed();
  });
  const submit = (picked: Answer[], image: ImageAnswer | null) => {
    if (image?.pick === "ignore") return void analyze(expected, answers, true);
    if (image?.pick === "other") return void analyze(expected, [...answers, { question: "What does the screenshot show?", answer: image.text.trim() }].slice(-9), true);
    void work(async (signal) => {
      setPhase("saving");
      const chosen = questions.flatMap((q, i) => {
        const answer = picked[i]!;
        if (answer.pick === "skip") return [];
        const value = answer.pick === "keep" ? q.probe.actual! : answer.pick === "suggested" ? q.suggested! : answer.literal!;
        return [{ ...(answer.contract?.trim() ? { oracleConfirmation: { actual: q.probe.actual!, expected: value, contract: answer.contract.trim() } } : {}), kind: answer.pick === "keep" ? "guard" : "bug", call: q.call, probeId: q.probe.id, expected: value, ...(q.criterion ? { criterion: q.criterion } : {}) }];
      });
      const base = recovering && stored ? stored.examples.filter((e) => e.id !== recoveryId) : kept;
      const previous = base.map(({ kind, call, probeId, expected: value, criterion, oracleConfirmation }) => ({ kind, call, probeId, expected: value, ...(oracleConfirmation ? { oracleConfirmation } : {}), ...(criterion ? { criterion } : {}) }));
      const examples = [...previous, ...chosen].slice(0, MAX_EXAMPLES).map((example, i) => ({ id: `EX-${i + 1}`, ...example }));
      const expectedResult = (focus ? stored?.expectedResult : expected.trim()) || stored?.expectedResult || expected.trim();
      const { confirmBugBriefV2: result } = await graphqlRequest<{ confirmBugBriefV2: { errors: string[]; warnings: string[]; briefHash: string | null } }>(CONFIRM, {
        issueId, description: (issue.description.trim() || stored?.description || expected).slice(0, 4000), examples: JSON.stringify(examples), expectedResult: expectedResult || null,
      }, signal);
      if (signal.aborted) return;
      if (!result.briefHash) { setPhase("asking"); setMessage(result.errors.join(" ") || "Could not save these answers."); return; }
      clearDraft();
      setPhase("idle"); setQuestions([]); setOutcome(null);
      await onConfirmed();
    });
  };
  const cancel = () => {
    controller.current?.abort();
    if (phase === "retrying") return setPhase("asking");
    autoPending.current = null;
    clearDraft();
    setPhase("idle");
  };
  const elapsed = startedAt && now >= startedAt ? Math.floor((now - startedAt) / 1000) : 0;

  if (phase === "retrying") return <div role="status" className="flex items-center gap-3 text-sm">
    <Loader2 className="h-4 w-4 animate-spin" />{" "}{t("Retrying failed checks…")}<Button type="button" variant="outline" onClick={cancel}>{t("Cancel")}</Button>
  </div>;
  if (phase === "analyzing" || phase === "measuring" || phase === "drafting") {
    const images = analysis?.images;
    const target = analysis?.calls[0];
    const round = answers.length ? "Using your answers" : "";
    const rows: Array<[string, string]> = phase === "drafting" ? [["Drafting a brief from your bounty and answers", ""], ["Choosing the files with the bug", ""]] : recovering ? [["Running it on your current code", ""]] : [
      ["Reading title, description and skills", issue.skills.join(" · ")],
      ...(issue.imageCount ? [["Reading the screenshot", images ? images.status === "READ" ? plural(images.count, "screenshot") : images.status === "IGNORED" ? "Ignored" : "Could not read the screenshot" : ""] as [string, string]] : []),
      ["Reading your source code", analysis?.files?.length ? analysis.files.join(", ") : plural(fileCount, "file")],
      ["Finding the code behind the bug", target ? targetLabel(target) : ""],
      ["Running it on your code", phase === "measuring" && analysis ? plural(analysis.calls.length, isScenario(analysis.calls[0]!) ? "scenario" : "call") : ""],
    ];
    const at = phase === "measuring" ? rows.length - 1 : 0;
    return <div className="space-y-4" role="status" aria-live="polite">
      <div>
        <h3 className="text-[15px] font-semibold">{phase === "drafting" ? t("AI is drafting a brief") : t("AI is reading your bounty and code")}</h3>
        <p className="text-sm text-[var(--ink-2)]">{rich("{value}Running for", { value: round ? `${round}. ` : "" })}{" "}<span className="mono">{elapsed}s</span>{t(". Keep this page open until it finishes.")}</p>
      </div>
      <ul className="space-y-2.5">{rows.map(([label, detail], i) => {
        const done = at >= 0 && i < at;
        const active = i === at;
        return <li key={label} className={`flex items-center gap-2.5 text-sm ${done || active ? "text-[var(--ink)]" : "text-[var(--ink-3)]"}`}>
          {done ? <Check aria-label={t("Done")} className="h-[18px] w-[18px] text-[var(--ok)]" /> : active ? <Loader2 aria-label={t("Working")} className="h-[18px] w-[18px] text-[var(--link)] motion-safe:animate-spin" /> : <span className="h-[18px] w-[18px] shrink-0 rounded-full border border-[var(--line-2)]" />}
          <span>{t(label)}</span>{detail && <span className="mono truncate text-xs text-[var(--ink-3)]">{detail}</span>}
        </li>;
      })}</ul>
      <Button type="button" variant="outline" className="h-11" onClick={cancel}>{t("Cancel")}</Button>
    </div>;
  }

  const failedCalls = analysis?.calls.filter(call => analysis.failures?.some(f => f.label === targetLabel(call))) ?? [];
  const ready = expected.trim().length > 0 && expected.length <= 2000;
  const needsChanges = !!outcome && outcome.reason !== "PROBES_REJECTED" && outcome.tried === fingerprint(expected, answers);
  const blocked = !ready ? t("Write what should happen first.") : room < 1 ? t("This bounty already has {count} examples, the most one bounty can hold.", { count: MAX_EXAMPLES }) : needsChanges ? t("Add details to the expected result to try again.") : "";
  const info = outcome ? outcome.reason === "FULL" ? { title: "No room for more examples", body: t("This bounty already has {count} examples, the most one bounty can hold.", { count: MAX_EXAMPLES }) } : REASONS[outcome.reason] ?? REASONS.NEEDS_SETUP! : null;
  return <div className="space-y-[18px]">
    {focus && <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--surface-2)] px-4 py-3 text-sm">
      <p>{rich("Adding tests for requirement {index}:", { index: focus.index })}{" "}<span className="text-[var(--ink-2)]">{focus.text}</span></p>
      {onCancelFocus && <Button type="button" variant="link" className="h-11 px-0" onClick={onCancelFocus}>{t("Back to tests")}</Button>}
    </div>}
    {recoveryId && stored ? <div className="space-y-2 rounded-lg bg-[var(--warn-bg)] p-3 text-sm text-[var(--warn)]">
      <p>{rich("{recoveryId} returned a different value on your current code. Confirm what it should return.", { recoveryId })}</p>
      {phase === "idle" && <Button type="button" className="h-11" onClick={() => void recover()}>{t("Answer 1 question")}</Button>}
    </div> : null}
    {legacyNeedsInfo && phase === "idle" ? <div className="space-y-2 rounded-lg bg-[var(--warn-bg)] p-3 text-sm text-[var(--warn)]">
      <p className="font-medium">{t("The test runner got different current results from the ones in your brief.")}</p>
      <ul className="mono list-disc pl-5 text-xs">{legacyNeedsInfo.map((item) => <li key={item.exampleId}>{rich("{exampleId}: your code returns {else}{clientActual}", { exampleId: item.exampleId, else: item.received || t("something else"), clientActual: item.clientActual ? t(", the brief says {value}", { value: item.clientActual }) : "" })}</li>)}</ul>
      <Button type="button" className="h-11" onClick={fixLegacy}>{t("Fix current results")}</Button>
    </div> : null}
    <details open={detailsOpen} onToggle={(e) => setDetailsOpen(e.currentTarget.open)} className="rounded-lg border border-[var(--line)] px-4 py-2">
      <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium">{ready ? t("Add details for AI (optional)") : t("Add details for AI")}</summary>
      <label htmlFor="expected-result" className="block text-[15px] font-semibold">{t("What should happen instead?")}</label>
      <p className="mb-2 text-sm text-[var(--ink-2)]">{t("AI starts from your bounty description. Add concrete values here if it missed something.")}</p>
      <textarea id="expected-result" rows={4} maxLength={2000} className={`${field} mb-2 py-3 leading-6`} placeholder={t("e.g. fee(100) returns 2.5, not 2.")} value={expected} onChange={(e) => setExpected(e.target.value)} />
    </details>
    {answers.length > 0 && <div className="rounded-lg bg-[var(--surface-2)] px-4 py-3.5 text-sm">
      <p className="mb-1.5 font-semibold">{t("Your answers to AI")}</p>
      <ul className="space-y-1 text-[var(--ink-2)]">{answers.map((a, i) => <li key={i}><span className="text-[var(--ink-3)]">{a.question}</span> {a.answer}</li>)}</ul>
    </div>}
    <div className="rounded-lg bg-[var(--surface-2)] px-4 py-3.5">
      <p className="mb-2 text-sm font-semibold">{t("AI will read")}</p>
      <ul className="grid gap-x-4 gap-y-1.5 text-sm text-[var(--ink-2)] sm:grid-cols-2">
        <li>{t("Title and description")}</li>
        {issue.imageCount > 0 && <li>{rich("{screenshot} in the description", { screenshot: plural(issue.imageCount, "screenshot") })}</li>}
        {issue.skills.length > 0 && <li>{rich("Skills: {skills}", { skills: issue.skills.join(", ") })}</li>}
        <li>{rich("Your source code ({file})", { file: plural(fileCount, "file") })}</li>
        <li>{t("Acceptance criteria and your details")}</li>
      </ul>
    </div>
    {outcome && info && phase === "idle" && <section role="status" aria-labelledby="testgen-outcome" className="space-y-3 rounded-lg border border-[var(--warn)] bg-[var(--warn-bg)] p-4 text-sm">
      <div className="flex items-start gap-2.5">
        <AlertTriangle aria-hidden className="mt-0.5 h-[18px] w-[18px] shrink-0 text-[var(--warn)]" />
        <div className="space-y-1">
          <h3 id="testgen-outcome" className="font-semibold text-[var(--ink)]">{t(info.title)}</h3>
          <p className="text-[var(--ink-2)]">{t(info.body)}</p>
          {outcome.images === "UNAVAILABLE" && <p className="text-[var(--ink-3)]">{t("Could not read the screenshot")}</p>}
          {outcome.files.length > 0 && <p className="text-[var(--ink-2)]">{t("AI read")}{" "}<span className="mono text-xs">{outcome.files.join(", ")}</span></p>}
          {outcome.failures.length > 0 && <ul className="list-disc space-y-0.5 pl-5 text-[var(--ink-2)]">{outcome.failures.map((f, i) => <li key={i}><span className="mono text-xs">{t(f.label)}</span> {t((outcome.reason === "PROBES_REJECTED" || f.label.startsWith("Missing capability:") ? f.error : probeError(f.error)) ?? "")}</li>)}</ul>}
        </div>
      </div>
      {outcome.reason !== "FULL" && <div className="flex flex-wrap items-center gap-4">
        <Button type="button" className="h-11 px-5" onClick={() => void draftLegacy()}><Sparkles className="mr-2 h-4 w-4" />{t("Let AI write the tests")}</Button>
        <Button type="button" variant="link" className="h-11 px-0" onClick={onManual}>{t("Add a test manually")}</Button>
      </div>}
      {outcome.reason !== "FULL" && <p className="text-[13px] text-[var(--ink-3)]">{t("AI writes each test from your words, then runs it on your current code. A test is kept only if it fails because of the bug.")}</p>}
    </section>}
    {message && phase === "idle" && <p role="alert" className="text-sm text-[var(--bad)]">{t(message)}</p>}
    {!recoveryId && !legacyNeedsInfo && phase === "idle" && <div className="flex flex-wrap items-center gap-4">
      <Button type="button" variant={outcome ? "outline" : "default"} className="h-11 px-5" disabled={!!blocked} aria-describedby="generate-hint" onClick={generateFresh}><Sparkles className="mr-2 h-4 w-4" />{t("Generate tests")}</Button>
      <span id="generate-hint" className="text-sm text-[var(--ink-3)]">{blocked || t("About 1 minute. AI reads your bounty and runs your code; you only confirm the list.")}</span>
      {onUseSaved && !focus && <Button type="button" variant="link" className="h-11 px-0" onClick={onUseSaved}>{t("Use the saved brief")}</Button>}
    </div>}
    {phase === "clarifying" && <ClarifyDialog questions={clarify} round={answers.length ? 2 : 1} onClose={() => { clearDraft(); setPhase("idle"); setClarify([]); }} onSubmit={answerClarify} />}
    {(phase === "asking" || (phase === "saving" && !legacyDraft)) && <ExamplesTable questions={questions} imageQuestion={recovering ? undefined : analysis?.imageQuestion} busy={phase === "saving"} error={message}
      onRetry={analysis && failedCalls.length && !focus && !recovering ? () => {
        setPending(pendingChecks(issueId, scope));
        const retry = { ...analysis, calls: failedCalls, failures: [] };
        void work(async signal => {
          setPhase("retrying");
          const { asked, failures } = await measureAnalysis(retry, signal, session);
          if (signal.aborted) return;
          const previous = analysis.failures?.filter(f => !failedCalls.some(call => targetLabel(call) === f.label)) ?? [];
          setAnalysis({ ...analysis, failures: [...previous, ...failures] });
          const added = asked.filter(item => !questions.some(q => q.probe.id === item.probe.id));
          setQuestions([...questions, ...added].slice(0, room));
          setPhase("asking");
        });
      } : undefined}
      initial={pending} onDraft={selection => {
        if (focus || recovering || phase !== "asking") return;
        const draft: PendingChecks = { scope, expected, answers, session, questions, analysis, ignoreImages, ...selection };
        window.sessionStorage.setItem(draftKey, JSON.stringify(draft));
        window.sessionStorage.removeItem(storageKey(issueId));
      }}
      onClose={() => { clearDraft(); setAnswers([]); setSession(null); setPhase("idle"); setMessage(""); }} onSubmit={submit} failures={analysis?.failures}
      hasBug={(recovering && stored ? stored.examples.filter((e) => e.id !== recoveryId) : kept).some((e) => e.kind === "bug")}
      criteria={analysis?.criteria} onMissing={recovering ? undefined : (text) => answerClarify([{ question: "What did AI miss?", answer: text }])}
      normalize={(call, text) => graphqlRequest<{ normalizeExpected: string }>(NORMALIZE, { issueId, call: JSON.stringify(call), text }).then((r) => r.normalizeExpected)} />}
    {legacyDraft && (phase === "legacy" || phase === "saving") && <LegacyBriefDialog draft={legacyDraft} busy={phase === "saving"} error={message}
      onClose={() => { setPhase("idle"); setLegacyDraft(null); setMessage(""); }} onSubmit={saveLegacy} />}
  </div>;
}

export function ClarifyDialog({ questions, round, onClose, onSubmit }: { questions: AiQuestion[]; round: number; onClose: () => void; onSubmit: (answers: ClientAnswer[]) => void }) {
  const { t, rich } = useUiPreferences();
  const [picks, setPicks] = useState<Array<{ option: string | null; text: string }>>(() => questions.map(() => ({ option: null, text: "" })));
  const first = useRef<HTMLElement | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const value = (i: number) => {
    const pick = picks[i]!;
    return (pick.option && pick.option !== "__other" ? pick.option : pick.text).trim();
  };
  const reason = questions.map((q, i) => value(i) ? "" : t("Answer question {number}.", { number: i + 1 })).find(Boolean) ?? "";
  const option = (on: boolean) => `flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border px-3 text-sm ${on ? "border-[var(--ink)] bg-[var(--surface-2)]" : "border-[var(--line)] bg-[var(--surface)]"}`;
  const set = (i: number, change: Partial<{ option: string | null; text: string }>) => setPicks((old) => old.map((p, j) => j === i ? { ...p, ...change } : p));
  return <Dialog.Root open onOpenChange={(open) => { if (!open) onClose(); }}><Dialog.Portal>
    <Dialog.Overlay className="fixed inset-0 z-50 bg-black/80" />
    <Dialog.Content aria-describedby={undefined} onOpenAutoFocus={(event) => { opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; if (first.current) { event.preventDefault(); first.current.focus(); } }} onCloseAutoFocus={(event) => { if (opener.current?.isConnected) { event.preventDefault(); opener.current.focus(); } }} onPointerDownOutside={(event) => event.preventDefault()} className="fixed left-1/2 top-1/2 z-50 max-h-[90vh] w-[calc(100%-3rem)] max-w-[620px] -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-xl bg-[var(--surface)] text-[var(--ink)] shadow-xl">
      <div className="border-b border-[var(--line)] px-6 py-5">
        <Dialog.Title className="text-[17px] font-semibold">{rich("AI needs {details}", { details: questions.length === 1 ? t("one more detail") : t("{count} more details", { count: questions.length }) })}</Dialog.Title>
        <p className="mt-1 text-sm text-[var(--ink-2)]">{round > 1 ? t("Thanks. A little more and AI can write the checks.") : t("Your bounty does not say this yet. Your answers are used only to write tests.")}</p>
      </div>
      <div className="px-6 py-2">{questions.map((q, i) => {
        const pick = picks[i]!;
        const typed = !q.options?.length || pick.option === "__other";
        return <fieldset key={q.id} className={`py-4 ${i ? "border-t border-[var(--line)]" : ""}`}>
          <legend className="text-sm font-semibold"><span className="mono mr-1.5 text-[var(--ink-3)]">{i + 1}</span>{q.text}</legend>
          {q.options?.length ? <div className="mt-2.5 flex flex-col gap-1.5">{[...q.options, "__other"].map((choice, oi) => <label key={choice} className={option(pick.option === choice)}>
            <input ref={i === 0 && oi === 0 ? (el) => { first.current = el; } : undefined} type="radio" name={`clarify-${i}`} checked={pick.option === choice} onChange={() => set(i, { option: choice })} className="h-4 w-4 accent-[var(--ink)]" />
            {choice === "__other" ? t("Other, type your own answer") : choice}
          </label>)}</div> : null}
          {typed && <textarea ref={i === 0 && !q.options?.length ? (el) => { first.current = el; } : undefined} rows={2} maxLength={500} aria-label={t("Your answer to question {i}", { i: i + 1 })} value={pick.text} onChange={(e) => set(i, { text: e.target.value })} className={`${field} mt-2.5 py-2.5 leading-6`} />}
        </fieldset>;
      })}</div>
      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[var(--line)] px-6 py-4">
        {reason && <p id="clarify-reason" className="mr-auto text-sm text-[var(--ink-3)]">{reason}</p>}
        <Button type="button" variant="outline" className="h-11" onClick={onClose}>{t("Edit expected result")}</Button>
        <Button type="button" className="h-11 px-5" disabled={!!reason} aria-describedby={reason ? "clarify-reason" : undefined} onClick={() => onSubmit(questions.map((q, i) => ({ question: q.text.slice(0, 300), answer: value(i).slice(0, 500) })))}>{t("Continue")}</Button>
      </div>
    </Dialog.Content>
  </Dialog.Portal></Dialog.Root>;
}

export function LegacyBriefDialog({ draft, busy, error, onClose, onSubmit }: { draft: LegacyDraft; busy: boolean; error: string; onClose: () => void; onSubmit: (brief: BugBrief) => void }) {
  const { t, rich } = useUiPreferences();
  const [actual, setActual] = useState(draft.actual);
  const [expectedText, setExpectedText] = useState(draft.expected);
  const [steps, setSteps] = useState(draft.steps.join("\n"));
  const [examples, setExamples] = useState(draft.examples);
  const [files, setFiles] = useState(draft.focusFiles.slice(0, 3));
  const first = useRef<HTMLElement | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const form = JSON.stringify([actual, expectedText, steps, examples, files]);
  const [shown, setShown] = useState({ error, form });
  if (shown.error !== error) setShown({ error, form });
  const dirty = actual !== draft.actual || expectedText !== draft.expected || steps !== draft.steps.join("\n") || JSON.stringify(examples) !== JSON.stringify(draft.examples) || JSON.stringify(files) !== JSON.stringify(draft.focusFiles.slice(0, 3));
  const stepList = steps.split("\n").map((s) => s.trim()).filter(Boolean);
  const choices = [...new Set([...draft.files, ...draft.focusFiles])];
  const reason = actual.trim().length < 20 ? t("Describe what happens now in at least 20 characters.")
    : expectedText.trim().length < 20 ? t("Describe what should happen in at least 20 characters.")
    : !stepList.length || stepList.some((s) => s.length < 3) ? t("Add at least one step to reproduce.")
    : examples.map((e, i) => !e.input.trim() ? t("Describe the input for example {number}.", { number: i + 1 }) : !e.expected.trim() ? t("Add the correct result for example {number}.", { number: i + 1 }) : !e.actual.trim() ? t("Add what your code returns now for example {number}.", { number: i + 1 }) : e.actual.trim() === e.expected.trim() ? t("Example {number} has the same current and correct result.", { number: i + 1 }) : "").find(Boolean)
    ?? (!files.length ? t("Choose at least one file.") : "");
  const setExample = (i: number, change: Partial<LegacyDraft["examples"][number]>) => setExamples((old) => old.map((e, j) => j === i ? { ...e, ...change } : e));
  const submit = () => onSubmit({
    kind: "BUG", actual: actual.trim(), expected: expectedText.trim(), steps: stepList.slice(0, 10), focusFiles: files,
    examples: examples.map((e, i) => ({ id: `EX-${i + 1}`, input: e.input.trim(), expected: e.expected.trim(), actual: e.actual.trim(), ...(e.criterion ? { criterion: e.criterion } : {}) })),
  });
  return <Dialog.Root open onOpenChange={(open) => { if (!open) onClose(); }}><Dialog.Portal>
    <Dialog.Overlay className="fixed inset-0 z-50 bg-black/80" />
    <Dialog.Content aria-describedby={undefined} onOpenAutoFocus={(event) => { opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; if (first.current) { event.preventDefault(); first.current.focus(); } }} onCloseAutoFocus={(event) => { if (opener.current?.isConnected) { event.preventDefault(); opener.current.focus(); } }} onEscapeKeyDown={(event) => { if (dirty) event.preventDefault(); }} onPointerDownOutside={(event) => { if (dirty) event.preventDefault(); }} className="fixed left-1/2 top-1/2 z-50 max-h-[90vh] w-[calc(100%-3rem)] max-w-[720px] -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-xl bg-[var(--surface)] text-[var(--ink)] shadow-xl">
      <div className="border-b border-[var(--line)] px-6 py-5">
        <Dialog.Title className="text-[17px] font-semibold">{t("Check the brief before AI writes tests")}</Dialog.Title>
        <p className="mt-1 text-sm text-[var(--ink-2)]">{t("AI drafted this from your bounty. Fill in what your code returns now for each example: the test runner checks it on your code before any test is kept.")}</p>
      </div>
      <div className="space-y-4 px-6 py-4">
        <label className="block text-sm font-semibold">{t("What happens now")}<textarea ref={(el) => { first.current = el; }} rows={2} maxLength={2000} value={actual} onChange={(e) => setActual(e.target.value)} className={`${field} mt-1.5 py-2.5 font-normal leading-6`} /></label>
        <label className="block text-sm font-semibold">{t("What should happen")}<textarea rows={2} maxLength={2000} value={expectedText} onChange={(e) => setExpectedText(e.target.value)} className={`${field} mt-1.5 py-2.5 font-normal leading-6`} /></label>
        <label className="block text-sm font-semibold">{t("Steps to reproduce")}<span className="ml-1.5 font-normal text-[var(--ink-3)]">{t("one per line")}</span><textarea rows={3} value={steps} onChange={(e) => setSteps(e.target.value)} className={`${field} mt-1.5 py-2.5 font-normal leading-6`} /></label>
        <div className="space-y-3">
          <p className="text-sm font-semibold">{t("Examples")}</p>
          {examples.map((e, i) => <fieldset key={i} className="space-y-2 rounded-lg border border-[var(--line)] p-3.5">
            <legend className="px-1 text-xs font-semibold text-[var(--ink-3)]">{rich("EX-{value}", { value: i + 1 })}</legend>
            <label className="block text-xs font-medium">{t("Input or scenario")}<input maxLength={500} value={e.input} onChange={(ev) => setExample(i, { input: ev.target.value })} className={`${field} mt-1 h-11`} /></label>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="block text-xs font-medium">{t("Correct result")}<input maxLength={500} value={e.expected} placeholder={t("A code value, e.g. 32 or 'text'")} onChange={(ev) => setExample(i, { expected: ev.target.value })} className={`${field} mt-1 h-11`} /></label>
              <label className="block text-xs font-medium">{t("Your code returns now")}<input maxLength={500} value={e.actual} placeholder={t("Required, e.g. None, null or 0")} onChange={(ev) => setExample(i, { actual: ev.target.value })} className={`${field} mt-1 h-11`} /></label>
            </div>
            {examples.length > 1 && <Button type="button" variant="link" className="h-11 px-0 text-[var(--bad)]" onClick={() => setExamples((old) => old.filter((_, j) => j !== i))}>{t("Remove example")}</Button>}
          </fieldset>)}
          {examples.length < 5 && <Button type="button" variant="outline" className="h-11" onClick={() => setExamples((old) => [...old, { id: `EX-${old.length + 1}`, input: "", expected: "", actual: "" }])}>{t("Add an example")}</Button>}
        </div>
        <fieldset>
          <legend className="text-sm font-semibold">{t("Files AI reads")}{" "}<span className="font-normal text-[var(--ink-3)]">{t("up to 3")}</span></legend>
          <div className="mt-1.5 flex flex-col gap-1">{choices.map((file) => <label key={file} className="flex min-h-11 items-center gap-2.5 text-sm">
            <input type="checkbox" checked={files.includes(file)} disabled={!files.includes(file) && files.length >= 3} onChange={(ev) => setFiles((old) => ev.target.checked ? [...old, file] : old.filter((f) => f !== file))} className="h-4 w-4 accent-[var(--ink)]" />
            <span className="mono text-xs">{file}</span>
          </label>)}</div>
        </fieldset>
      </div>
      {error && shown.form === form && <p role="alert" className="px-6 pb-2 text-sm text-[var(--bad)]">{t(error)}</p>}
      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[var(--line)] px-6 py-4">
        {reason && <p id="legacy-reason" className="mr-auto text-sm text-[var(--ink-3)]">{reason}</p>}
        <Button type="button" variant="outline" className="h-11" onClick={onClose}>{t("Cancel")}</Button>
        <Button type="button" className="h-11 px-5" disabled={busy || !!reason} aria-describedby={reason ? "legacy-reason" : undefined} onClick={submit}>{busy ? t("Saving…") : t("Write tests")}</Button>
      </div>
    </Dialog.Content>
  </Dialog.Portal></Dialog.Root>;
}

function pythonAnswer(text: string) {
  const literal = text.trim().replace(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|\b(?:true|false|null)\b/g, token => {
    if (token === "true") return "True";
    if (token === "false") return "False";
    return token === "null" ? "None" : token;
  });
  return pythonLiteral(literal) ? literal : null;
}

export function ExamplesTable({ initial, onRetry, onDraft, questions, imageQuestion, busy, error, onClose, onSubmit, normalize, onMissing, hasBug = false, criteria = [], failures = [] }: {
  onRetry?: (() => void) | undefined; initial?: Selections | null; onDraft?: (selection: Selections) => void;
  hasBug?: boolean; failures?: Failure[] | undefined; questions: Question[]; imageQuestion?: string | undefined; busy: boolean; error: string; criteria?: string[] | undefined;
  onClose: () => void; onSubmit: (answers: Answer[], image: ImageAnswer | null) => void; normalize: (call: ProbeTarget, text: string) => Promise<string>; onMissing?: ((text: string) => void) | undefined;
}) {
  const { t, rich } = useUiPreferences();
  const framework = (q: Question) => q.framework ?? targetFramework(q.call);
  const same = (a: string, b: string, q: Question) => framework(q) === "PYTEST" ? pythonLiteral(a, true) !== null && pythonLiteral(a, true) === pythonLiteral(b, true) : a.trim() === b.trim();
  const base = (q: Question): Answer["pick"] => !q.suggested ? "keep" : same(q.suggested, q.probe.actual ?? "", q) ? "keep" : "suggested";
  const [answers, setAnswers] = useState<Answer[]>(() => questions.map((q, index) => initial?.picks[index] ?? ({
    pick: q.suggested ? base(q) : "skip", text: q.suggested ?? q.probe.actual ?? "", literal: null, confirmed: false,
  })));
  const [image, setImage] = useState<ImageAnswer | null>(initial?.image ?? (imageQuestion ? { pick: "same", text: "" } : null));
  const [checking, setChecking] = useState<Record<number, boolean>>({});
  const revisions = useRef<number[]>([]);
  const [checkError, setCheckError] = useState<Record<number, string>>({});
  const [editing, setEditing] = useState<Record<number, boolean>>(initial?.editing ?? {});
  useEffect(() => {
    onDraft?.({ picks: answers, image, editing });
  }, [answers, image, editing, onDraft]);
  const [missing, setMissing] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const set = (i: number, change: Partial<Answer>) => setAnswers((old) => old.map((a, j) => j === i ? { ...a, ...change } : a));
  const edit = (i: number, text: string) => {
    revisions.current[i] = (revisions.current[i] ?? 0) + 1;
    setChecking(old => ({ ...old, [i]: false }));
    setCheckError(old => ({ ...old, [i]: "" }));
    const q = questions[i]!;
    const literal = framework(q) === "PYTEST" ? pythonAnswer(text) : null;
    const pick = text === q.suggested ? base(q) : same(literal ?? text, q.probe.actual!, q) ? "keep" : "other";
    set(i, { text, pick, literal, confirmed: !!literal });
  };
  const check = async (i: number) => {
    const revision = revisions.current[i];
    const q = questions[i]!;
    setChecking(old => ({ ...old, [i]: true }));
    setCheckError(old => ({ ...old, [i]: "" }));
    try {
      const literal = await normalize(q.call, answers[i]!.text);
      if (revision === revisions.current[i]) {
        const pick = same(literal, q.probe.actual!, q) ? "keep" : "other";
        set(i, { literal, confirmed: true, pick });
      }
    } catch (error) {
      if (revision === revisions.current[i]) setCheckError(old => ({ ...old, [i]: error instanceof Error ? error.message : "Could not check this value." }));
    } finally {
      if (revision === revisions.current[i]) setChecking(old => ({ ...old, [i]: false }));
    }
  };
  const typeOf = (value: string, q: Question) => literalType(value, framework(q));
  const article = (type: string) => /^[aeiou]/i.test(type) ? "an" : "a";
  const selected = (a: Answer, q: Question) => a.pick === "suggested" ? q.suggested : a.pick === "other" ? a.literal : null;
  const mismatched = (a: Answer, q: Question) => !!selected(a, q) && literalTypesDiffer(q.probe.actual!, selected(a, q)!, framework(q));
  const contracts = answers.map((answer, i) => {
    const q = questions[i]!;
    if (!mismatched(answer, q)) return null;
    if (answer.contract !== undefined) return answer.contract.trim();
    const value = selected(answer, q)!;
    const quote = q.quote?.trim();
    if (quote && quote.length >= 10 && quote.length <= 500 && value === q.suggested) return quote;
    const criterion = q.criterion && criteria[q.criterion - 1]?.trim();
    if (!criterion || criterion.length < 10 || criterion.length > 500) return "";
    if (q.fields?.length && framework(q) === "PYTEST") {
      const actual = JSON.parse(pythonLiteral(q.probe.actual!, true) ?? "null");
      const expected = JSON.parse(pythonLiteral(value, true) ?? "null");
      if (actual && expected && ["l", "t"].includes(actual[0]) && actual[0] === expected[0]
          && actual.length === expected.length && expected.length === q.fields.length + 1) {
        const assignments = Array.from(criterion.matchAll(/\b(\w+)\s*=\s*([+-]?\d+(?:\.\d+)?)(?![\w%]|\.\d|,\d)/g));
        const supported = q.fields.every((field, index) => {
          const before = actual[index + 1], after = expected[index + 1];
          if (JSON.stringify(before) === JSON.stringify(after)) return true;
          if (before[0] === after[0] && ["n", "f"].includes(after[0])) return true;
          return assignments.some(([, name, number]) => name === field && pythonLiteral(number!, true) === JSON.stringify(after));
        });
        return supported ? criterion : "";
      }
    }
    const outputs = criterion.matchAll(/(?:=|→|\breturns?|\bsends?|\bgửi|\btrả về)\s*([+-]?\d+(?:\.\d+)?)(?![\w%]|\.\d|,\d)/giu);
    return Array.from(outputs).some(match => match[1] === value) ? criterion : "";
  });
  const wrong = (a: Answer) => a.pick === "suggested" || a.pick === "other";
  const returned = (q: Question, value = q.probe.actual ?? "") => {
    const py = framework(q) === "PYTEST";
    const parsed = !q.fields ? null : py ? pythonLiteral(value, true) : value;
    const values: unknown = parsed ? (() => { try { return JSON.parse(parsed); } catch { return null; } })() : null;
    const items = Array.isArray(values) ? py ? ["l", "t"].includes(values[0]) ? values.slice(1) : null : values : null;
    return items && items.length === q.fields!.length ? q.fields!.map((name, i) => `${name}=${py ? pyText(items[i]) : JSON.stringify(items[i])}`).join(", ") : value;
  };
  const reanalyze = image?.pick === "ignore" || image?.pick === "other";
  const name = (q: Question) => targetLabel(q.call);
  const reason = image?.pick === "other" && !image.text.trim() ? t("Tell us what the screenshot shows.")
    : reanalyze ? ""
    : answers.map((answer, i) => {
      if (answer.pick !== "other" || answer.confirmed) return "";
      const label = name(questions[i]!);
      if (!answer.text.trim()) return t("Type the right result for {label}.", { label });
      return checking[i] ? t("Checking the value for {label}.", { label }) : t("Check or correct the result for {label}.", { label });
    }).find(Boolean)
    ?? (contracts.some(contract => contract !== null && contract.length < 10) ? t("Explain why the result should change type in at least 10 characters.")
    : !hasBug && !answers.some(wrong) ? t("Mark at least one result as wrong: use Edit to set the right result.") : "");
  const count = answers.filter((a) => a.pick !== "skip").length;
  const covered = [...new Set(questions.flatMap((q, i) => answers[i]!.pick !== "skip" && q.criterion ? [q.criterion] : []))].sort((a, b) => a - b);
  const uncovered = criteria.map((_, i) => i + 1).filter((n) => !covered.includes(n));
  const sure = questions.flatMap((q, i) => q.suggested ? [i] : []);
  const unsure = questions.flatMap((q, i) => q.suggested ? [] : [i]);
  const row = (i: number) => {
    const q = questions[i]!, a = answers[i]!;
    const on = a.pick !== "skip";
    const contract = contracts[i];
    const value = a.pick === "other" ? a.literal ?? a.text : a.pick === "suggested" ? q.suggested! : null;
    return <li key={q.probe.id} className="flex items-start gap-3 border-t border-[var(--line)] py-3">
      <input type="checkbox" aria-label={name(q)} checked={on} disabled={busy} onChange={(e) => {
        if (e.target.checked && editing[i]) return edit(i, a.text);
        revisions.current[i] = (revisions.current[i] ?? 0) + 1;
        setChecking(old => ({ ...old, [i]: false }));
        setCheckError(old => ({ ...old, [i]: "" }));
        set(i, { pick: !e.target.checked ? "skip" : base(q) });
      }} className="mt-1 h-[18px] w-[18px] shrink-0 accent-[var(--ink)]" />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-sm font-semibold">{name(q)}</p>
        <p className="mono break-all text-xs text-[var(--ink-2)]">{value !== null
          ? <>{t("now")}{" "}<span className="text-[var(--bad)]">{returned(q)}</span>{" "}{t("→ should be")}{" "}<span className="text-[var(--ok)]">{returned(q, value)}</span></>
          : <>{t("returns")}{" "}<span>{returned(q)}</span>{on ? t(" · keep it this way") : ""}</>}</p>
        {!isScenario(q.call) && q.call.args.length > 0 && <p className="mono break-all text-xs text-[var(--ink-3)]">{rich("Input: {args}", { args: q.call.args.join(", ") })}</p>}
        <p className="text-xs text-[var(--ink-3)]">{q.suspect ? t(q.suspect) : q.suggested ? t("From your words: {source}", { source: q.source }) : t("AI could not tell from your bounty what this should return.")}</p>
        {editing[i] && <div className="space-y-1 pt-1">
          <input type="text" aria-label={t("Right result for {q}", { q: name(q) })} aria-describedby={checkError[i] ? `check-error-${i}` : undefined} maxLength={500} disabled={busy} placeholder={q.probe.actual ?? ""} value={a.text}
            onChange={(e) => edit(i, e.target.value)}
            onBlur={(event) => { if (a.pick === "other" && a.text.trim() && !a.literal && !checking[i] && event.relatedTarget?.id !== `check-${i}`) void check(i); }} className={`${field} h-11`} />
          {a.pick === "other" && !a.confirmed && <Button id={`check-${i}`} type="button" size="sm" variant="outline" disabled={busy || checking[i] || !a.text.trim()} onClick={() => void check(i)}>{t("Check value")}</Button>}
          {checkError[i] ? <p id={`check-error-${i}`} role="alert" className="text-xs text-[var(--bad)]">{checkError[i]}</p>
            : <p className="text-xs text-[var(--ink-3)]">{framework(q) === "PYTEST" ? t("Enter the expected Python value, e.g. 32, True or None.") : t("Enter the expected value or describe it, then check the value.")}</p>}
        </div>}
        {contract && a.contract === undefined ? <p className="text-xs text-[var(--ink-2)]">{rich("From your requirements “{contract}”", { contract })}{" "}<button type="button" disabled={busy} className="text-[var(--link)]" onClick={() => set(i, { contract })}>{t("Edit reason")}</button>
        </p> : contract != null && <label className="block pt-1 text-xs">{rich("Your code returns {probe} {probe2}; you expect {selected} {selected2}. Why should it change type?", { probe: article(typeOf(q.probe.actual!, q)), probe2: typeOf(q.probe.actual!, q), selected: article(typeOf(selected(a, q)!, q)), selected2: typeOf(selected(a, q)!, q) })}<textarea aria-label={t("Return contract for {q}", { q: name(q) })} maxLength={500} value={a.contract ?? ""} onChange={(e) => set(i, { contract: e.target.value })} className={`${field} mt-1 py-2`} /></label>}
      </div>
      {!editing[i] && <Button type="button" variant="link" className="h-11 shrink-0 px-0" disabled={busy} aria-label={t("Edit {q}", { q: name(q) })} onClick={() => { setEditing((old) => ({ ...old, [i]: true })); if (!on) edit(i, a.text); }}>{t("Edit")}</Button>}
    </li>;
  };

  return <section aria-labelledby="examples-title" className="space-y-2 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-5 py-4">
    <h3 id="examples-title" ref={heading} tabIndex={-1} className="text-[15px] font-semibold outline-none">{t("AI will write a test for each of these")}</h3>
    <p className="text-sm text-[var(--ink-2)]">{rich("{result} Tick correct results to keep them as regression tests. Untick a case to skip it.", { result: hasBug ? t("Use Edit to correct a wrong result.") : t("Use Edit to correct at least one wrong result.") })}</p>
    {failures.length > 0 && <div role="status" className="rounded-md bg-[var(--warn-bg)] p-3 text-sm text-[var(--warn)]"><p>{t("We could not run some checks on your code. The requirements they cover still need a test.")}</p><ul>{failures.map((f, i) => <li key={i}><span className="mono text-xs">{f.label}</span>: {probeError(f.error)}</li>)}</ul>
      {onRetry && <Button type="button" variant="outline" disabled={busy} className="mt-2" onClick={onRetry}>{t("Retry failed checks")}</Button>}
    </div>}
    {imageQuestion && image && <fieldset className="py-2">
      <legend className="text-sm font-semibold">{imageQuestion}</legend>
      <div className="mt-2 flex flex-wrap gap-2">{([["same", "Yes, same bug"], ["ignore", "No, ignore the screenshot"], ["other", "Something else"]] as const).map(([pick, label]) => <label key={pick} className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm ${image.pick === pick ? "border-[var(--ink)] bg-[var(--surface-2)]" : "border-[var(--line)]"}`}>
        <input type="radio" name="image-question" checked={image.pick === pick} onChange={() => setImage({ ...image, pick })} className="h-4 w-4 accent-[var(--ink)]" />{t(label)}
      </label>)}</div>
      {image.pick === "other" && <input type="text" aria-label={t("Your answer about the screenshot")} maxLength={500} placeholder={t("Tell us what the screenshot shows")} value={image.text} onChange={(e) => setImage({ ...image, text: e.target.value })} className={`${field} mt-2 h-11`} />}
    </fieldset>}
    {sure.length > 0 && <ul aria-label={t("Tests AI will write")}>{sure.map(row)}</ul>}
    {unsure.length > 0 && <details open={!sure.length || unsure.some(i => answers[i]!.pick === "other")} className="border-t border-[var(--line)] pt-2">
      <summary className="flex min-h-11 cursor-pointer items-center text-sm text-[var(--ink-2)]">{rich("AI isn't sure about {case}. Tick one if its current result is right, or Edit it.", { case: plural(unsure.length, "case") })}</summary>
      <ul aria-label={t("Cases AI is not sure about")}>{unsure.map(row)}</ul>
    </details>}
    {criteria.length > 0 && <p className="border-t border-[var(--line)] pt-3 text-sm text-[var(--ink-2)]">{covered.length ? t("Covers acceptance criteria {numbers} of {total}.", { numbers: covered.join(", "), total: criteria.length }) : t("No acceptance criterion is covered yet.")}{uncovered.length > 0 && ` ${t("Not covered: {numbers}. Use “Something is missing” to ask AI for more.", { numbers: uncovered.join(", ") })}`}</p>}
    {missing !== null && onMissing && <div className="space-y-2 border-t border-[var(--line)] pt-3">
      <label className="block text-sm font-medium">{t("What did AI miss?")}<textarea rows={2} maxLength={500} value={missing} onChange={(e) => setMissing(e.target.value)} className={`${field} mt-1 py-2`} placeholder={t("e.g. an empty transcript should also be rejected")} /></label>
      <Button type="button" variant="outline" className="h-11" disabled={busy || !missing.trim()} onClick={() => onMissing(missing.trim())}>{t("Ask AI again")}</Button>
    </div>}
    {error && <p role="alert" className="text-sm text-[var(--bad)]">{t(error)}</p>}
    <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[var(--line)] pt-4">
      {reason && <p id="write-tests-reason" className="mr-auto text-sm text-[var(--ink-3)]">{reason}</p>}
      <Button type="button" variant="link" className="h-11 px-0" disabled={busy} onClick={onClose}>{t("Start over")}</Button>
      {onMissing && missing === null && <Button type="button" variant="outline" className="h-11" disabled={busy} onClick={() => setMissing("")}>{t("Something is missing")}</Button>}
      <Button type="button" className="h-11 px-5" disabled={busy || !!reason} aria-describedby={reason ? "write-tests-reason" : undefined} onClick={() => onSubmit(answers.map(({ contract: _, ...answer }, i) => contracts[i] ? { ...answer, contract: contracts[i] } : answer), image)}>{busy ? t("Saving…") : reanalyze ? t("Read the bounty again") : t("Looks right, write {tests}", { tests: t(plural(count, "test")) })}</Button>
    </div>
  </section>;
}
