"use client";

import { useEffect, useState } from "react";
import { Trash2, Plus, Sparkles, ListPlus, Save } from "lucide-react";
import { briefGaps } from "@bloody-roar/shared/testgen/gaps";
import type { BugBrief, ClarifyQuestion } from "@bloody-roar/shared/testgen";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { graphqlRequest } from "@/lib/graphql-client";

const BRIEF_QUERY = `query IssueBrief($issueId: String!) { issueBrief(issueId: $issueId) }`;
const SAVE_BRIEF = `mutation SaveIssueBrief($issueId: String!, $brief: String!) {
  saveIssueBrief(issueId: $issueId, brief: $brief) { errors warnings briefHash }
}`;
const CLARIFY = `mutation ClarifyBugBrief($issueId: String!, $brief: String!) { clarifyBugBrief(issueId: $issueId, brief: $brief) }`;
type Pick = { option: number } | { custom: string };
const nextExampleId = (examples: BugBrief["examples"]) => ["EX-1", "EX-2", "EX-3", "EX-4", "EX-5"].find((id) => !examples.some((example) => example.id === id));
function applyAnswers(draft: BugBrief, questions: ClarifyQuestion[], picks: Record<number, Pick>): BugBrief {
  return questions.reduce((next, question, index) => {
    const pick = picks[index];
    if (!pick) return next;
    const option = "option" in pick ? question.options[pick.option] : undefined;
    const text = ("custom" in pick ? pick.custom : option?.label ?? "").trim();
    if (!text) return next;
    switch (question.target) {
      case "actual": case "expected": return { ...next, [question.target]: text };
      case "step": return { ...next, steps: [...next.steps.filter((step) => step.trim()), text].slice(0, 10) };
      case "focusFile": return next.focusFiles.includes(text) || next.focusFiles.length >= 3 ? next : { ...next, focusFiles: [...next.focusFiles, text] };
      case "outOfScope": return { ...next, outOfScope: [next.outOfScope, text].filter(Boolean).join("\n") };
      case "example": {
        const example = option?.example;
        const kept = next.examples.filter(({ input, expected, actual }) => input.trim() || expected.trim() || actual.trim());
        const id = nextExampleId(kept);
        return example && id ? { ...next, examples: [...kept, { id, ...example }] } : next;
      }
    }
  }, draft);
}
const emptyBrief: BugBrief = { kind: "BUG", actual: "", expected: "", steps: [""], examples: [], focusFiles: [] };
const fields = { input: "Input", expected: "Expected result", actual: "Actual result" } as const;
const control = "mt-1 block w-full rounded-md border border-[var(--line-2)] bg-[var(--surface)] p-2 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--link)]";

export function BugBriefForm({ issueId, fileTree, onSaved }: {
  issueId: string;
  fileTree: { path: string }[];
  onSaved?: (brief: BugBrief | null, changed?: boolean) => void;
}) {
  const [draft, setDraft] = useState(emptyBrief);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void graphqlRequest<{ issueBrief: string | null }>(BRIEF_QUERY, { issueId })
      .then(({ issueBrief }) => {
        if (!active) return;
        const brief = issueBrief ? JSON.parse(issueBrief) as BugBrief : null;
        setDraft(brief ?? emptyBrief);
        onSaved?.(brief);
      })
      .catch(() => { if (active) setErrors(["Could not load the bug brief."]); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [issueId, onSaved]);

  const update = (changes: Partial<BugBrief>) => {
    setSaved(false);
    setDraft((current) => ({ ...current, ...changes }));
  };
  const gaps = briefGaps(draft, fileTree.map(({ path }) => path));
  const canSave = gaps.length === 0;
  const [questions, setQuestions] = useState<ClarifyQuestion[] | null>(null);
  const [picks, setPicks] = useState<Record<number, Pick>>({});
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const ask = async () => {
    setAsking(true); setAskError(null);
    try {
      const { clarifyBugBrief } = await graphqlRequest<{ clarifyBugBrief: string }>(CLARIFY, { issueId, brief: JSON.stringify(draft) });
      setQuestions(JSON.parse(clarifyBugBrief) as ClarifyQuestion[]);
      setPicks({});
    } catch (error) {
      setAskError(error instanceof Error ? error.message : "Could not get questions.");
    } finally { setAsking(false); }
  };
  const apply = () => { update(applyAnswers(draft, questions ?? [], picks)); setQuestions(null); setPicks({}); };
  const save = async () => {
    setSaving(true);
    setErrors([]);
    setWarnings([]);
    try {
      const { saveIssueBrief: result } = await graphqlRequest<{ saveIssueBrief: { errors: string[]; warnings: string[]; briefHash: string | null } }>(SAVE_BRIEF, { issueId, brief: JSON.stringify(draft) });
      setErrors(result.errors);
      setWarnings(result.warnings);
      setSaved(Boolean(result.briefHash));
      if (result.briefHash && onSaved) {
        const { issueBrief } = await graphqlRequest<{ issueBrief: string | null }>(BRIEF_QUERY, { issueId });
        onSaved(issueBrief ? JSON.parse(issueBrief) as BugBrief : null, true);
      }
    } catch (error) {
      setErrors([error instanceof Error ? error.message : "Could not save the bug brief."]);
    } finally {
      setSaving(false);
    }
  };

  return <section id="bug-brief" tabIndex={-1} aria-labelledby="bug-brief-heading" className="mt-4 rounded-lg border border-[var(--line)] bg-[var(--surface-2)] p-4 text-[var(--ink)]">
    <h3 id="bug-brief-heading" className="text-sm font-semibold">Bug brief</h3>
    <p className="mt-1 text-xs leading-5 text-[var(--ink-3)]">AI writes the tests from this brief and runs them on your code. A concrete example (what you call, what you get, what you expect) matters most.</p>
    {loading ? <p role="status" className="mt-2 text-sm text-[var(--ink-3)]">Loading bug brief…</p> :
      <form className="mt-3 space-y-4" onSubmit={(event) => { event.preventDefault(); if (canSave && !saving) void save(); }}>
        <fieldset disabled={saving} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            {(["actual", "expected"] as const).map((key) => <label key={key} className="block text-sm font-medium">
              {key === "actual" ? "Current behavior" : "Expected behavior"}
              <textarea className={control} rows={3} maxLength={2000} value={draft[key]} onChange={(event) => update({ [key]: event.target.value })} />
            </label>)}
          </div>
          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-medium">Steps to reproduce</legend>
            {draft.steps.map((step, index) => <div className="flex items-center gap-2" key={index}>
              <Input aria-label={`Step ${index + 1}`} maxLength={500} value={step} onChange={(event) => update({ steps: draft.steps.map((value, at) => at === index ? event.target.value : value) })} />
              <Button type="button" variant="ghost" size="sm" aria-label={`Remove step ${index + 1}`} onClick={() => update({ steps: draft.steps.filter((_value, at) => at !== index) })}><Trash2 />Remove</Button>
            </div>)}
            <Button type="button" variant="outline" size="sm" disabled={draft.steps.length >= 10} onClick={() => update({ steps: [...draft.steps, ""] })}><Plus />Add step</Button>
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-medium">Examples</legend>
            {draft.examples.map((example) => <div key={example.id} className="rounded-md border border-[var(--line)] bg-[var(--surface)] p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="mono text-xs text-[var(--ink-2)]">{example.id}</span>
                <Button type="button" variant="ghost" size="sm" aria-label={`Remove ${example.id}`} onClick={() => update({ examples: draft.examples.filter(({ id }) => id !== example.id) })}><Trash2 />Remove</Button>
              </div>
              <div className="grid gap-2 sm:grid-cols-3">{(Object.keys(fields) as Array<keyof typeof fields>).map((key) => <label key={key} className="text-xs text-[var(--ink-2)]">
                {fields[key]}<Input aria-label={`${example.id} ${fields[key]}`} className="mono mt-1" maxLength={500} value={example[key]} onChange={(event) => update({
                  examples: draft.examples.map((value) => value.id === example.id ? { ...value, [key]: event.target.value } : value),
                })} />
              </label>)}</div>
            </div>)}
            <Button type="button" variant="outline" size="sm" disabled={draft.examples.length >= 5} onClick={() => {
              const id = ["EX-1", "EX-2", "EX-3", "EX-4", "EX-5"].find((value) => !draft.examples.some((example) => example.id === value));
              if (id) update({ examples: [...draft.examples, { id, input: "", expected: "", actual: "" }] });
            }}><Plus />Add example</Button>
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-medium">Focus files</legend>
            <select aria-label="Add a source file" className={control} value="" disabled={draft.focusFiles.length >= 3} onChange={(event) => {
              if (event.target.value) update({ focusFiles: [...draft.focusFiles, event.target.value] });
            }}>
              <option value="">Select a source file</option>
              {fileTree.filter(({ path }) => !draft.focusFiles.includes(path)).map(({ path }) => <option key={path}>{path}</option>)}
            </select>
            {draft.focusFiles.length > 0 && <ul className="space-y-1">{draft.focusFiles.map((path) => <li key={path} className="flex items-center justify-between gap-2 text-sm">
              <span className="mono break-all">{path}</span>
              <Button type="button" variant="ghost" size="sm" aria-label={`Remove ${path}`} onClick={() => update({ focusFiles: draft.focusFiles.filter((file) => file !== path) })}><Trash2 />Remove</Button>
            </li>)}</ul>}
          </fieldset>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm font-medium">Logs (optional)<textarea className={`${control} mono`} rows={2} maxLength={4000} value={draft.logs ?? ""} onChange={(event) => update({ logs: event.target.value })} /></label>
            <label className="block text-sm font-medium">Out of scope (optional)<textarea className={control} rows={2} maxLength={1000} value={draft.outOfScope ?? ""} onChange={(event) => update({ outOfScope: event.target.value })} /></label>
          </div>
        </fieldset>
        {gaps.length > 0 && <div className="rounded-md border border-[var(--line)] bg-[var(--surface)] p-3 text-sm">
          <p className="font-medium">Still needed before you can save</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[var(--ink-2)]">{gaps.map((gap) => <li key={gap}>{gap}</li>)}</ul>
        </div>}
        <div className="rounded-md border border-dashed border-[var(--line-2)] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm"><span className="font-medium">Not sure what to write?</span> <span className="text-[var(--ink-3)]">AI asks a few questions about your code and you pick answers.</span></p>
            <Button type="button" variant="outline" size="sm" disabled={asking || saving} isLoading={asking} onClick={() => void ask()}><Sparkles />{questions ? "Ask again" : "Help me fill this in"}</Button>
          </div>
          {askError && <p role="alert" className="mt-2 text-sm text-[var(--bad)]">{askError}</p>}
          {questions && (questions.length === 0 ? <p role="status" className="mt-2 text-sm text-[var(--ok)]">Nothing else to clarify. The brief looks specific enough.</p> : <div className="mt-3 space-y-4">
            {questions.map((question, index) => {
              const pick = picks[index];
              return <fieldset key={index} className="space-y-2">
                <legend className="text-sm font-medium">{index + 1}. {question.question}</legend>
                <div className="flex flex-wrap gap-2">{question.options.map((option, at) => <Button key={at} type="button" size="sm" variant={pick && "option" in pick && pick.option === at ? "default" : "outline"} aria-pressed={Boolean(pick && "option" in pick && pick.option === at)} onClick={() => setPicks({ ...picks, [index]: { option: at } })}>{option.label}</Button>)}</div>
                {question.target !== "example" && <Input aria-label={`Other answer to question ${index + 1}`} placeholder="Or write your own answer" maxLength={500} value={pick && "custom" in pick ? pick.custom : ""} onChange={(event) => setPicks({ ...picks, [index]: { custom: event.target.value } })} />}
              </fieldset>;
            })}
            <Button type="button" size="sm" disabled={!Object.keys(picks).length} onClick={apply}><ListPlus />Add answers to the brief</Button>
          </div>)}
        </div>
        <Button type="submit" size="sm" disabled={!canSave || saving} isLoading={saving}><Save />Save brief</Button>
        {saved && <p role="status" className="text-sm text-[var(--ok)]">Bug brief saved.</p>}
        {errors.length > 0 && <ul role="alert" className="space-y-1 rounded-md bg-[var(--bad-bg)] p-2.5 text-sm text-[var(--bad)]">{errors.map((error, index) => <li key={index}>{error}</li>)}</ul>}
        {warnings.length > 0 && <ul role="status" className="space-y-1 rounded-md bg-[var(--warn-bg)] p-2.5 text-sm text-[var(--warn)]">{warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>}
      </form>}
  </section>;
}
