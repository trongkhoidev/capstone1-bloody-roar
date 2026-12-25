"use client";

import { confirmAction } from "@/lib/confirm";
import { useUiPreferences } from "@/lib/ui-preferences";
import { useToastState } from "@/lib/toast";
import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Pencil, Sparkles, X, RefreshCw, RotateCw, Plus, Play, Save } from "lucide-react";
import { graphqlRequest, GraphQLRequestError } from "@/lib/graphql-client";
import { baseVerified } from "@bloody-roar/shared/test-verdict";
import { Button } from "@/components/ui/button";
import type { CriteriaDraft, StoredBugBrief } from "@bloody-roar/shared/testgen";
import { MAX_EXAMPLES, targetFiles, targetLabel } from "@bloody-roar/shared/testgen/target";
import { ExpectedResultStep, pendingChecks, type IssueSummary, type NeedsInfo } from "./automated-checks";
import { acceptanceCriteria } from "@bloody-roar/shared/testgen/focus";
import { readGenerationJson, TestGenerationProgress, type TestGenRun } from "./test-generation-progress";
import type { Source } from "./source-panel";
import { CoveragePlanCard, PlanDetails, obligationOf, readPlan, type PlanPayload, type PlanView } from "./coverage-plan";

type ScopeCheck = { status: "OK" | "AI_UNAVAILABLE"; ambiguities: string[]; openQuestions: string[]; difficulty: string | null };
const CHECK_SCOPE = `mutation CheckIssueScope($issueId: String!) {
  checkIssueScope(issueId: $issueId) { status ambiguities openQuestions difficulty }
}`;

type TestCase = {
  testCode?: string | null;
  testFilePath?: string | null;
  expectBaseFail: boolean;
  baseStatus: string | null;
  baseFailureKind: string | null;
  criterionRef?: string | null;
  approvalEligible?: boolean;
  reverifyEligible?: boolean;
  looseComparison?: boolean;
  validation?: string | null;
  id: string;
  title: string;
  description: string;
  given: string;
  when: string;
  bddThen: string;
  isEdgeCase: boolean;
  priority: "CRITICAL" | "NORMAL" | "LOW";
  source?: "AI" | "MANUAL" | null;
  isApproved: boolean;
  clientNotes?: string | null;
};

type TestCaseDraft = Pick<TestCase, "title" | "description" | "given" | "when" | "isEdgeCase" | "priority"> & { then: string };

const TEST_CASE_FIELDS = "id title description given when bddThen isEdgeCase priority source isApproved clientNotes testCode testFilePath expectBaseFail baseStatus baseFailureKind criterionRef validation approvalEligible reverifyEligible looseComparison";
const TEST_CASES_QUERY = `query TaskTestCases($issueId: String!) { testCases(issueId: $issueId) { ${TEST_CASE_FIELDS} } }`;
const GENERATE_TEST_CASES = `mutation GenerateTestCases($issueId: String!, $useSource: Boolean) { generateTestCases(issueId: $issueId, useSource: $useSource) { ${TEST_CASE_FIELDS} } }`;
const UPDATE_TEST_CASE = `mutation UpdateTestCase($input: UpdateTestCaseInput!) { updateTestCase(input: $input) { ${TEST_CASE_FIELDS} } }`;
const CREATE_TEST_CASE = `mutation CreateTestCase($input: CreateTestCaseInput!) { createTestCase(input: $input) { ${TEST_CASE_FIELDS} } }`;
const GENERATION_FIELDS = "id reverifyCaseId status stage repairAttempt examples needsInfo error createdAt finishedAt";
const LATEST_GENERATION = `query LatestTestGeneration($issueId: String!) { testGenRun(issueId: $issueId) { ${GENERATION_FIELDS} } }`;
const START_GENERATION = `mutation StartTestGeneration($issueId: String!) { startTestGeneration(issueId: $issueId) { ${GENERATION_FIELDS} } }`;
const REVERIFY = `mutation ReverifyTestCase($id: String!) { reverifyTestCase(id: $id) { ${GENERATION_FIELDS} } }`;
const CANCEL_GENERATION = `mutation CancelTestGeneration($issueId: String!) { cancelTestGeneration(issueId: $issueId) }`;
const PLAN_FIELDS = "id plan review report confirmations";
const PLAN_QUERY = `query CoveragePlan($issueId: String!) { testPlan(issueId: $issueId) { ${PLAN_FIELDS} } }`;
const CONFIRM_PLAN = `mutation ConfirmPlanExpected($issueId: String!, $planId: String!, $candidateId: String!, $expected: String!) { confirmPlanExpected(issueId: $issueId, planId: $planId, candidateId: $candidateId, expected: $expected) { ${PLAN_FIELDS} } }`;
const DELETE_TEST_CASE = `mutation DeleteTestCase($id: ID!) { deleteTestCase(id: $id) }`;
const BRIEF_QUERY = `query IssueBrief($issueId: String!) { issueBrief(issueId: $issueId) }`;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const STEP_LABELS = { given: "Starting state", when: "Action taken", then: "Expected result" };
const emptyDraft: TestCaseDraft = { title: "", description: "", given: "", when: "", then: "", priority: "NORMAL", isEdgeCase: false };
const fieldClass = "w-full rounded-md border border-[hsl(var(--input))] bg-[hsl(var(--background))] px-2.5 py-2 text-xs leading-5 outline-none focus:border-[hsl(var(--primary)/0.5)]";

export function TestCasePanel({ issueId, owner, issueStatus, category, source, issue, sourceSlot, scopeRequest = 0, onExecutableChange, onApprovedCountChange, onNextStep }: { onNextStep?: (text: string | null) => void; onExecutableChange?: (value: boolean) => void; onApprovedCountChange?: (count: number | null, drafts?: number) => void; issueId: string; owner: boolean; issueStatus: string; category?: string; source?: Source | null; issue?: IssueSummary; sourceSlot?: ReactNode; scopeRequest?: number }) {
  const { rich, t } = useUiPreferences();
  const [codeDrafts, setCodeDrafts] = useState<Record<string, { code: string; path: string; expectBaseFail: boolean }>>({});
  const [testCases, setTestCases] = useState<TestCase[]>([]);
  const [loading, setLoading] = useState(true);
  const [scope, setScope] = useState<ScopeCheck | null>(null);
  const canCheckScope = owner && issueStatus === "OPEN";
  const [generating, setGenerating] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<TestCaseDraft | null>(null);
  const [manual, setManual] = useState<TestCaseDraft>(emptyDraft);
  const [creating, setCreating] = useState(false);
  const [, setError] = useToastState("error");
  const [loadFailed, setLoadFailed] = useState(false);
  const [readSource, setReadSource] = useState(true);

  const [savedBrief, setSavedBrief] = useState<StoredBugBrief | null>(null);
  const [briefLoaded, setBriefLoaded] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const onPreparation = useCallback((status: string | null) => {
    setPreparing(!!status);
    onNextStep?.(status);
  }, [onNextStep]);
  const [showDetails, setShowDetails] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const manualForm = useRef<HTMLDetailsElement>(null);
  useEffect(() => { if (manualOpen) manualForm.current?.scrollIntoView?.({ behavior: "smooth", block: "center" }); }, [manualOpen]);
  const [editingChecks, setEditingChecks] = useState(false);
  const [focus, setFocus] = useState<{ index: number; text: string } | null>(null);
  const [unchecked, setUnchecked] = useState<Record<string, boolean>>({});
  const [run, setRun] = useState<TestGenRun | null>(null);
  const [runLoaded, setRunLoaded] = useState(false);
  const [runLoadFailed, setRunLoadFailed] = useState(false);
  const [runReload, setRunReload] = useState(0);
  const [cancelling, setCancelling] = useState(false);
  const [planView, setPlanView] = useState<PlanView | null>(null);
  const isBugWithSource = category === "BUG_FIX" && source?.status === "READY" && Boolean(source.framework);
  const verifiedFlow = owner && issueStatus === "OPEN" && isBugWithSource;
  const activeRun = verifiedFlow && (run?.status === "QUEUED" || run?.status === "RUNNING");
  const canGenerate = Boolean(savedBrief && ("version" in savedBrief ? savedBrief.examples.flatMap((example) => targetFiles(example.call)) : savedBrief.focusFiles).every((path) => source?.fileTree?.some((file) => file.path === path)));
  const completedRunId = verifiedFlow && (run?.status === "DONE" || run?.status === "NEEDS_INFO" || run?.status === "FAILED") ? run.id : null;
  const [loadedCompletedRunId, setLoadedCompletedRunId] = useState<string | null>(null);
  const [verifiedCasesLoadFailed, setVerifiedCasesLoadFailed] = useState(false);
  const [verifiedCasesReload, setVerifiedCasesReload] = useState(0);
  const loadingVerifiedCases = Boolean(completedRunId && completedRunId !== loadedCompletedRunId);
  const hideCriteria = verifiedFlow && (activeRun || !runLoaded || loadingVerifiedCases);
  const [casesReload, setCasesReload] = useState(0);
  const onBriefConfirmed = useCallback(async () => {
    const { issueBrief } = await graphqlRequest<{ issueBrief: string | null }>(BRIEF_QUERY, { issueId });
    setSavedBrief(issueBrief ? JSON.parse(issueBrief) as StoredBugBrief : null);
    setCasesReload((count) => count + 1);
    setEditingChecks(false);
    setFocus(null);
    await graphqlRequest<{ startTestGeneration: TestGenRun }>(START_GENERATION, { issueId }).then(({ startTestGeneration }) => {
      setRun(startTestGeneration);
      setRunLoaded(true);
    }, (reason: unknown) => setError(reason instanceof GraphQLRequestError && reason.code === "RATE_LIMITED" ? "AI generation limit reached. Try again later or add criteria manually." : reason instanceof Error ? reason.message : "Could not start test generation."));
  }, [issueId, setError]);

  useEffect(() => {
    setBriefLoaded(false);
    if (!verifiedFlow) return;
    const controller = new AbortController();
    void graphqlRequest<{ issueBrief: string | null }>(BRIEF_QUERY, { issueId }, controller.signal)
      .then(({ issueBrief }) => { if (!controller.signal.aborted) setSavedBrief(issueBrief ? JSON.parse(issueBrief) as StoredBugBrief : null); })
      .catch(() => { if (!controller.signal.aborted) setError("Could not load the saved test brief."); })
      .finally(() => { if (!controller.signal.aborted) setBriefLoaded(true); });
    return () => controller.abort();
  }, [issueId, verifiedFlow, setError]);

  useEffect(() => {
    if (!verifiedFlow) { setRun(null); setRunLoaded(false); setRunLoadFailed(false); return; }
    const controller = new AbortController();
    setRunLoadFailed(false);
    void graphqlRequest<{ testGenRun: TestGenRun | null }>(LATEST_GENERATION, { issueId }, controller.signal)
      .then(({ testGenRun }) => { if (!controller.signal.aborted) { setRun(testGenRun); setRunLoaded(true); } })
      .catch(() => { if (!controller.signal.aborted) setRunLoadFailed(true); });
    return () => controller.abort();
  }, [issueId, verifiedFlow, runReload]);

  useEffect(() => {
    if (!activeRun || cancelling) return;
    const controller = new AbortController();
    let pending = false;
    const timer = setInterval(() => {
      if (pending) return;
      pending = true;
      void graphqlRequest<{ testGenRun: TestGenRun | null }>(LATEST_GENERATION, { issueId }, controller.signal)
        .then(({ testGenRun }) => { if (!controller.signal.aborted) { setRun(testGenRun); setRunLoadFailed(false); } })
        .catch(() => { if (!controller.signal.aborted) setRunLoadFailed(true); })
        .finally(() => { pending = false; });
    }, 5000);
    return () => { clearInterval(timer); controller.abort(); };
  }, [issueId, activeRun, cancelling]);

  useEffect(() => {
    if (!completedRunId) { setLoadedCompletedRunId(null); return; }
    setVerifiedCasesLoadFailed(false);
    const controller = new AbortController();
    void graphqlRequest<{ testCases: TestCase[] }>(TEST_CASES_QUERY, { issueId }, controller.signal)
      .then(({ testCases }) => {
        if (!controller.signal.aborted) { setTestCases(testCases); setLoadedCompletedRunId(completedRunId); }
      })
      .catch(() => { if (!controller.signal.aborted) setVerifiedCasesLoadFailed(true); });
    return () => controller.abort();
  }, [issueId, completedRunId, verifiedCasesReload]);

  const cancelGeneration = async () => {
    setCancelling(true);
    try {
      const result = await graphqlRequest<{ cancelTestGeneration: boolean }>(CANCEL_GENERATION, { issueId });
      if (result.cancelTestGeneration) {
        setRun((current) => current ? { ...current, status: "CANCELLED" } : null);
      } else {
        setRunReload((count) => count + 1);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not cancel test generation.");
    } finally {
      setCancelling(false);
    }
  };

  useEffect(() => {
    let active = true;
    setLoadFailed(false);
    void graphqlRequest<{ testCases: TestCase[] }>(TEST_CASES_QUERY, { issueId })
      .then((result) => { if (active) setTestCases(result.testCases); })
      .catch(() => { if (active) { setLoadFailed(true); setError("Could not load acceptance criteria. Please refresh and try again."); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [issueId, owner, source?.status, setError, casesReload]);

  useEffect(() => {
    if (loading || loadFailed) {
      onApprovedCountChange?.(null);
      return;
    }
    const approved = testCases.filter((testCase) => testCase.isApproved);
    onApprovedCountChange?.(approved.length, testCases.length - approved.length);
    onExecutableChange?.(approved.some((testCase) => Boolean(testCase.testCode)));
  }, [testCases, onExecutableChange, onApprovedCountChange, loading, loadFailed]);
  useEffect(() => {
    if (!testCases.some((c) => c.testCode && !c.baseStatus)) return;
    const timer = setInterval(() => { void graphqlRequest<{ testCases: TestCase[] }>(TEST_CASES_QUERY, { issueId }).then((r) => setTestCases(r.testCases)).catch(() => undefined); }, 5000);
    return () => clearInterval(timer);
  }, [issueId, testCases]);
  const rerun = async () => {
    try { await graphqlRequest(`mutation BaseCheck($id: ID!) { rerunBaseCheck(issueId: $id) { id } }`, { id: issueId }); setTestCases((cases) => cases.map((c) => c.testCode ? { ...c, baseStatus: null, baseFailureKind: null } : c)); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not queue base check"); }
  };
  const saveCode = async (testCase: TestCase) => {
    const draft = codeDrafts[testCase.id]; if (!draft) return;
    setSavingId(testCase.id);
    try { const result = await graphqlRequest<{ updateTestCase: TestCase }>(UPDATE_TEST_CASE, { input: { id: testCase.id, testCode: draft.code, testFilePath: draft.path, expectBaseFail: draft.expectBaseFail } }); setTestCases((cases) => cases.map((c) => c.id === testCase.id ? result.updateTestCase : c)); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not save test code"); }
    finally { setSavingId(null); }
  };

  const checkScope = useCallback(async () => {
    setError(null); setScope(null);
    await graphqlRequest<{ checkIssueScope: ScopeCheck }>(CHECK_SCOPE, { issueId })
      .then((result) => setScope(result.checkIssueScope))
      .catch((error: unknown) => setError(error instanceof Error ? error.message : "Could not check scope"));
  }, [issueId, setError]);
  useEffect(() => { if (scopeRequest && canCheckScope) void checkScope(); }, [scopeRequest, canCheckScope, checkScope]);

  useEffect(() => {
    if (!verifiedFlow || activeRun) return;
    const controller = new AbortController();
    void graphqlRequest<{ testPlan: PlanPayload | null }>(PLAN_QUERY, { issueId }, controller.signal)
      .then(({ testPlan }) => { if (!controller.signal.aborted) setPlanView(readPlan(testPlan)); }, () => undefined);
    return () => controller.abort();
  }, [issueId, verifiedFlow, activeRun, run?.id, run?.status]);
  const confirmExpected = async (candidateId: string, expected: string) => {
    setGenerating(true); setError(null);
    try {
      const { confirmPlanExpected } = await graphqlRequest<{ confirmPlanExpected: PlanPayload }>(CONFIRM_PLAN, { issueId, planId: planView?.id, candidateId, expected });
      setPlanView(readPlan(confirmPlanExpected));
      return true;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save the expected value.");
      return false;
    } finally { setGenerating(false); }
  };
  const recoveryId = run?.status === "NEEDS_INFO" && savedBrief && "version" in savedBrief ? readGenerationJson<Array<{ exampleId: string }>>(run.needsInfo)?.find((item) => savedBrief.examples.some((example) => example.id === item.exampleId))?.exampleId : undefined;
  const snapshot = source?.id ? `${source.id}:${source.attempt ?? 0}` : undefined;
  const scopeKey = JSON.stringify([snapshot, run?.id, issue?.description, savedBrief]);
  useEffect(() => {
    if (verifiedFlow && briefLoaded && runLoaded && !activeRun && !recoveryId && pendingChecks(issueId, scopeKey)) {
      setEditingChecks(true);
    }
  }, [verifiedFlow, briefLoaded, runLoaded, activeRun, recoveryId, issueId, scopeKey]);
  const reverify = async (id: string) => {
    setGenerating(true); setError(null);
    try {
      const { reverifyTestCase } = await graphqlRequest<{ reverifyTestCase: TestGenRun }>(REVERIFY, { id });
      setRun(reverifyTestCase);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not verify this test again.");
    } finally { setGenerating(false); }
  };
  const generate = async () => {
    setGenerating(true); setError(null);
    try {
      if (verifiedFlow) {
        const { startTestGeneration } = await graphqlRequest<{ startTestGeneration: TestGenRun }>(START_GENERATION, { issueId });
        setRun(startTestGeneration);
        setEditingChecks(false);
        return;
      }
      const result = await graphqlRequest<{ generateTestCases: TestCase[] }>(GENERATE_TEST_CASES, { issueId, useSource: source?.status === "READY" && readSource });
      setTestCases(result.generateTestCases);
    } catch (reason) {
      if (reason instanceof GraphQLRequestError && reason.code === "RATE_LIMITED") {
        setError("AI generation limit reached. Try again later or add criteria manually.");
        return;
      }
      setError(reason instanceof GraphQLRequestError && reason.code === "AI_UNAVAILABLE" ? "AI is not enabled. Add criteria manually." : reason instanceof Error ? reason.message : "Could not generate acceptance criteria.");
    } finally { setGenerating(false); }
  };

  const create = async () => {
    setCreating(true); setError(null);
    try {
      const result = await graphqlRequest<{ createTestCase: TestCase }>(CREATE_TEST_CASE, { input: { issueId, ...manual } });
      setTestCases((current) => [...current, result.createTestCase]); setManual(emptyDraft);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not create criterion."); }
    finally { setCreating(false); }
  };

  const remove = async (id: string) => {
    setSavingId(id); setError(null);
    try {
      await graphqlRequest(DELETE_TEST_CASE, { id });
      setTestCases((current) => current.filter((item) => item.id !== id));
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not delete criterion."); }
    finally { setSavingId(null); }
  };

  const approve = async (testCase: TestCase, reportError = true) => {
    setSavingId(testCase.id); setError(null);
    try {
      const result = await graphqlRequest<{ updateTestCase: TestCase }>(UPDATE_TEST_CASE, { input: { id: testCase.id, isApproved: true } });
      setTestCases((current) => current.map((item) => item.id === testCase.id ? result.updateTestCase : item));
      return null;
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "Could not approve this criterion.";
      if (reportError) setError(message);
      return message;
    } finally { setSavingId(null); }
  };

  const save = async (testCaseId: string) => {
    if (!draft) return;
    setSavingId(testCaseId); setError(null);
    try {
      const result = await graphqlRequest<{ updateTestCase: TestCase }>(UPDATE_TEST_CASE, { input: { id: testCaseId, ...draft } });
      setTestCases((current) => current.map((item) => item.id === testCaseId ? result.updateTestCase : item));
      setEditingId(null); setDraft(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save this criterion.");
    } finally { setSavingId(null); }
  };

  const approvedCount = testCases.filter((c) => c.isApproved).length;
  const approvedExecutableCount = testCases.filter((c) => c.isApproved && c.testCode && c.testFilePath && c.approvalEligible !== false).length;
  const obligationOrder = (c: TestCase) => planView ? planView.plan.obligations.findIndex((item) => item.id === obligationOf(c.validation)) : -1;
  const shown = planView ? [...testCases].sort((a, b) => obligationOrder(a) - obligationOrder(b)) : testCases;
  const drafts = verifiedFlow && completedRunId && !hideCriteria ? testCases.filter((c) => c.testCode && !c.isApproved && c.approvalEligible !== false && baseVerified(c) && readGenerationJson<{ rerun?: string }>(c.validation)?.rerun !== "budget") : [];
  const stage = !verifiedFlow || hideCriteria || editingChecks ? null : drafts.length ? "review" : approvedCount && !recoveryId ? "done" : null;
  const selected = drafts.filter((c) => !unchecked[c.id]);
  const showList = (!stage && !editingChecks) || showDetails;
  const stepAt = !isBugWithSource ? 0 : stage === "done" ? 3 : stage === "review" ? 2 : 1;
  const exampleFor = (ref: string | null | undefined) => savedBrief?.examples.find((e) => e.id === ref);
  const legacyBrief = savedBrief && !("version" in savedBrief) ? savedBrief : null;
  const runNeedsInfo = run?.status === "NEEDS_INFO" ? readGenerationJson<NeedsInfo[]>(run.needsInfo) ?? [] : [];
  const criteria = stage ? acceptanceCriteria(issue?.description ?? "") : [];
  const coverage = criteria.map((text, i) => {
    const ids = new Set(savedBrief?.examples.filter((e) => e.criterion === i + 1).map((e) => e.id));
    const tests = testCases.filter((c) => c.criterionRef && ids.has(c.criterionRef) && (c.isApproved || drafts.includes(c)));
    return { index: i + 1, text, tests };
  });
  const canExtendBrief = savedBrief && "version" in savedBrief && savedBrief.examples.length < MAX_EXAMPLES;
  const addForCriterion = ({ index, text }: { index: number; text: string }) => {
    if (canExtendBrief) {
      setFocus({ index, text });
      setEditingChecks(true);
    } else {
      setManualOpen(true);
      setShowDetails(true);
    }
  };
  const approveSelected = async () => {
    const failed: string[] = [];
    for (const c of selected) {
      const reason = await approve(c, false);
      if (reason) failed.push(`${c.title} (${reason})`);
    }
    if (failed.length) setError(t("Could not approve: {tests}. Review those tests and try again.", { tests: failed.join(", ") }));
  };

  const textOnlyOpen = owner && issueStatus === "OPEN" && !verifiedFlow;
  const askGenerate = async () => {
    if (!testCases.some((item) => item.source === "AI" && !item.isApproved) || await confirmAction({ title: t("Regenerate the drafts?"), description: t("All AI drafts you have not approved are replaced."), confirmLabel: t("Regenerate"), tone: "danger" })) await generate();
  };
  const askRemove = async (testCase: TestCase) => {
    if (!await confirmAction({ title: t("Delete “{title}”?", { title: testCase.title }), description: testCase.isApproved ? t("You approved this one, so deleting it changes the bounty terms.") : t("This cannot be undone."), confirmLabel: t("Delete"), tone: "danger" })) return;
    await remove(testCase.id);
    document.getElementById("test-case-heading")?.focus();
  };
  const sourceChoice = source?.status === "READY" && <label className="mt-2 flex min-h-11 cursor-pointer items-center gap-2 text-xs text-[var(--ink-2)]"><input type="checkbox" checked={readSource} onChange={(event) => setReadSource(event.target.checked)} className="h-4 w-4 accent-[var(--ink)]" />{t("Let AI read the prepared source to write more exact drafts. Files that contain secrets are left out.")}</label>;
  const draftButton = () => <Button size="sm" variant="outline" disabled={generating} onClick={() => void askGenerate()}><Sparkles className="mr-2 h-4 w-4" />{generating ? t("Generating…") : t(testCases.length ? "regenerateTextCriteria" : "draftTextCriteria")}</Button>;
  const lockedReason = () => !source ? t("stepNoSource") : source.status === "FAILED" ? t("stepFixSource") : source.status !== "READY" ? t("stepWaitSource") : t("sourceFramework");

  if (loading) return <section className="h-24 animate-pulse rounded-xl bg-[hsl(var(--muted))]" aria-label={t("Loading acceptance criteria")} />;
  if (!owner && testCases.length === 0 && !loadFailed) return null;

  return (
    <section className="rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] p-5 sm:p-6" aria-labelledby="test-case-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 id="test-case-heading" tabIndex={-1} className="font-semibold">{category === "BUG_FIX" ? t("Automated checks") : t("Acceptance criteria")}</h2><p className="mt-1 text-xs leading-5 text-[hsl(var(--foreground-muted))]">{category === "BUG_FIX" ? t("Runs on every submission before you pay.") : t("Specific checks help both sides agree on what counts as complete.")}</p></div>
        <div className="flex flex-wrap gap-2">
          {textOnlyOpen && category !== "BUG_FIX" && draftButton()}
        </div>
      </div>
      {owner && issueStatus === "OPEN" && category === "BUG_FIX" && <ol className="mt-3 flex flex-wrap gap-2" aria-label={t("Setup steps")}>
        {["Source", "Confirm", "Approve"].map((label, i) => <li key={label} aria-current={i === stepAt ? "step" : undefined} className={`flex items-center gap-2 rounded-full py-1.5 pl-1.5 pr-3 text-[13px] ${i === stepAt ? "bg-[var(--sunk)] font-semibold text-[var(--ink)]" : i < stepAt ? "text-[var(--ok)]" : "text-[var(--ink-3)]"}`}>
          <span className={`mono inline-flex h-[22px] w-[22px] items-center justify-center rounded-full text-xs ${i === stepAt ? "bg-[var(--cta)] text-[var(--cta-ink)]" : i < stepAt ? "bg-[var(--ok-bg)]" : "border border-[var(--line-2)]"}`}>{i < stepAt ? "✓" : i + 1}</span>{t(label)}
        </li>)}
      </ol>}
      {owner && issueStatus === "OPEN" && category === "BUG_FIX" && stepAt === 0 && <p role="status" className="mt-2 text-sm text-[var(--ink-2)]">{lockedReason()}</p>}
      {sourceSlot && (source?.status === "READY" ? <details className="mt-4 rounded-lg bg-[var(--ok-bg)] text-sm text-[var(--ok)]">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2.5 px-3.5 [&::-webkit-details-marker]:hidden"><Check aria-hidden className="h-4 w-4" /><span><b>{t("Source is ready")}</b>{source.framework && ` · ${source.framework.toLowerCase()}`} · {t(plural(source.fileTree?.length ?? 0, "file"))}</span><span className="ml-auto underline">{t("Replace")}</span></summary>
        <div className="border-t border-[var(--line)] bg-[var(--surface)] p-3.5 text-[var(--ink)]">{sourceSlot}</div>
      </details> : <div data-setup="source" className="mt-4">{sourceSlot}</div>)}
      {textOnlyOpen && category !== "BUG_FIX" && <p className="mt-2 text-xs text-[var(--ink-3)]">{t("textOnlyExplanation")}</p>}
      {textOnlyOpen && category !== "BUG_FIX" && sourceChoice}
      {canCheckScope && scope && <div className="space-y-1 p-4 text-xs" aria-live="polite">
        {scope.status === "AI_UNAVAILABLE" ? <p>{t("AI is unavailable, try again later")}</p> : <>
          {scope.difficulty && <p>{rich("Difficulty: {difficulty}", { difficulty: scope.difficulty })}</p>}
          <p className="font-medium">{t("Ambiguities")}</p>
          <ul className="list-disc pl-5">{scope.ambiguities.map((item, index) => <li key={index}>{item}</li>)}</ul>
          <p className="font-medium">{t("Open questions")}</p>
          <ul className="list-disc pl-5">{scope.openQuestions.map((item, index) => <li key={index}>{item}</li>)}</ul>
        </>}
      </div>}

      {verifiedFlow && briefLoaded && runLoaded && !activeRun && !loadingVerifiedCases && !stage && <div className="mt-5">
        <h3 className="mb-1 text-[15px] font-semibold">{t("Generate and verify executable tests")}</h3>
        <p className="mb-3 text-[13px] text-[var(--ink-2)]">{t("AI reads your bounty, runs your code and lists the tests it will write. You confirm the list, then approve the tests.")}</p>
        {editingChecks && (drafts.length > 0 || approvedCount > 0) && !focus && !preparing && <Button type="button" variant="link" onClick={() => setEditingChecks(false)}>{t("Back to tests")}</Button>}
        <ExpectedResultStep scope={scopeKey} key={`${issueId}:${source.id}:${source.attempt}:${run?.id}:${savedBrief && "version" in savedBrief ? savedBrief.expectedResult ?? "" : legacyBrief?.expected ?? ""}:${focus?.index ?? ""}`} issueId={issueId} issue={issue ?? { description: "", imageCount: 0, skills: [] }} fileCount={source.fileTree?.length ?? 0}
          stored={savedBrief && "version" in savedBrief ? savedBrief : null} legacy={legacyBrief} needsInfo={runNeedsInfo} recoveryId={recoveryId} focus={focus} autoStart={snapshot} onConfirmed={onBriefConfirmed} onStatus={onPreparation}
          onCancelFocus={() => { setFocus(null); setEditingChecks(false); }}
          onManual={() => { setManualOpen(true); setShowDetails(true); }} onUseSaved={canGenerate && savedBrief && !generating ? () => void generate() : undefined} />
      </div>}
      {stage === "review" && <div className="mt-5 space-y-3.5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div><h3 className="text-[15px] font-semibold">{t(drafts.length === 1 ? "{count} is ready for your review" : "{count} are ready for your review", { count: t(plural(drafts.length, "test")) })}</h3><p className="text-[13px] text-[var(--ink-2)]">{t("A correct fix must pass all of them.")}</p></div>
          <Button type="button" variant="link" className="h-11 px-0" disabled={savingId !== null} onClick={() => { setEditingChecks(true); setShowDetails(false); }}>{t("Regenerate tests")}</Button>
          <Button type="button" variant="link" className="h-11 px-0" onClick={() => { setManualOpen(true); setShowDetails(true); }}>{t("Add a test manually")}</Button>
        </div>
        <ul className="divide-y divide-[var(--line)] rounded-lg border border-[var(--line)]">{drafts.map((c) => {
          const seed = exampleFor(c.criterionRef);
          const derived = readGenerationJson<{ example?: { call: Parameters<typeof targetLabel>[0]; expected: string }; plan?: { hypothesis?: string } }>(c.validation);
          const example = seed ?? derived?.example;
          const callText = example && ("call" in example ? targetLabel(example.call) : example.input);
          return <li key={c.id} className="flex items-start gap-3.5 px-4 py-3.5">
            <label className="-m-3 flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center"><input type="checkbox" aria-label={c.title} checked={!unchecked[c.id]} onChange={() => setUnchecked((old) => ({ ...old, [c.id]: !old[c.id] }))} className="h-[18px] w-[18px] accent-[var(--ink)]" /></label>
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2"><span className="font-semibold">{c.title}</span><span className="whitespace-nowrap rounded-full bg-[var(--sunk)] px-2 py-0.5 text-[10px] text-[var(--ink-2)]">{c.expectBaseFail ? t("Reproduces the bug") : t("Protects working code")}</span></p>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                {callText && <span className="mono text-[var(--ink-2)]">{callText}</span>}
                {example && <span className="text-[var(--ok)]">{rich("Expected: {expected}", { expected: example.expected })}</span>}
                <span className="text-[var(--bad)]">{rich("Now: {evidence}", { evidence: readGenerationJson<{ evidence?: string }>(c.validation)?.evidence ?? "—" })}</span>
              </p>
              <details className="mt-1 text-xs">
                <summary className="min-h-8 cursor-pointer py-1 text-[var(--link)]">{t("Details")}</summary>
                {derived?.plan?.hypothesis && <p className="mb-2 text-[var(--ink-2)]">{rich("What it checks: {hypothesis}", { hypothesis: derived.plan.hypothesis })}</p>}
                {c.testCode && <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded border border-[var(--line)] p-2">{c.testCode}</pre>}
              </details>
            </div>
          </li>;
        })}</ul>
        <div className="flex flex-wrap items-center gap-4">
          <Button type="button" className="h-11 px-5" disabled={!selected.length || savingId !== null} aria-describedby="approve-hint" onClick={() => void approveSelected()}>{t("Approve {count}", { count: t(plural(selected.length, "test")) })}</Button>
          <span id="approve-hint" className="text-[13px] text-[var(--ink-3)]">{selected.length ? t("Developers see approved tests before they apply.") : t("Select at least one test to approve.")}</span>
          <button type="button" className="ml-auto min-h-11 text-[13px] text-[var(--link)] hover:underline" onClick={() => setShowDetails((open) => !open)}>{showDetails ? t("Hide full list") : t("Show full list")}</button>
        </div>
      </div>}
      {stage === "done" && <div className="mt-5 flex items-start gap-4">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--ok-bg)]"><Check aria-hidden className="h-5 w-5 text-[var(--ok)]" /></span>
        <div>
          <h3 className="text-[15px] font-semibold">{approvedExecutableCount ? t(approvedExecutableCount === 1 ? "{count} check will run on every submission" : "{count} checks will run on every submission", { count: approvedExecutableCount }) : t("Approved criteria require manual review")}</h3>
          {!approvedExecutableCount && <p className="text-sm text-[var(--ink-2)]">{t("No automated checks are approved. Manual criteria need human review.")}</p>}
          <p className="mb-1 text-sm text-[var(--ink-2)]">{t("You can now review applicants. Checks lock when you select a developer.")}</p>
          <p className="flex gap-4 text-[13px]"><button type="button" className="min-h-11 text-[var(--link)] hover:underline" onClick={() => setShowDetails((open) => !open)}>{t("View checks")}</button><button type="button" className="min-h-11 text-[var(--link)] hover:underline" onClick={() => { setEditingChecks(true); setShowDetails(false); }}>{t("Edit")}</button></p>
        </div>
      </div>}

      {stage && coverage.length > 0 && !planView?.report.criteria?.length && (() => {
        const covered = coverage.filter((row) => row.tests.length).length;
        const rows = <ul className="divide-y divide-[var(--line)] rounded-lg border border-[var(--line)]">{coverage.map((row) => <li key={row.index} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
          {row.tests.length ? <Check aria-label={t("Has a test")} className="h-4 w-4 shrink-0 text-[var(--ok)]" /> : <span aria-label={t("No test yet")} className="inline-flex h-4 w-4 shrink-0 items-center justify-center"><span className="h-2 w-2 rounded-full bg-[var(--warn)]" /></span>}
          <span className="min-w-0 flex-1"><span className="mono mr-1.5 text-[var(--ink-3)]">{row.index}</span>{row.text}</span>
          {row.tests.length ? <span className="mono text-xs text-[var(--ink-3)]">{row.tests.map((c) => c.criterionRef).join(", ")}</span>
            : <Button type="button" variant={canExtendBrief ? "outline" : "link"} size="sm" className="h-11" onClick={() => addForCriterion(row)}>{canExtendBrief ? t("Add tests") : t("Add a test manually")}</Button>}
        </li>)}</ul>;
        return <section aria-labelledby="coverage-heading" className="mt-5">
          <div className="mb-2 flex items-baseline justify-between gap-3"><h3 id="coverage-heading" className="text-[15px] font-semibold">{t("Acceptance criteria")}</h3><span className="mono text-xs text-[var(--ink-3)]">{rich("{covered}/{count} covered", { covered, count: coverage.length })}</span></div>
          {covered === coverage.length ? <details><summary className="min-h-8 cursor-pointer py-1 text-[13px] text-[var(--ok)]">{t("Every requirement has a test")}</summary>{rows}</details> : rows}
        </section>;
      })()}

      {verifiedFlow && runLoadFailed && <div className="mt-3 flex items-center gap-2 text-sm text-[var(--bad)]" role="alert">{t("Could not load test generation progress.")}{" "}<Button type="button" variant="outline" size="sm" onClick={() => setRunReload((count) => count + 1)}><RefreshCw />{t("Reload progress")}</Button>
      </div>}
      {verifiedFlow && !runLoaded && !runLoadFailed && <p role="status" className="mt-3 text-sm text-[var(--ink-3)]">{t("Loading test generation progress…")}</p>}
      {verifiedFlow && run && (activeRun || (!preparing && !editingChecks)) && <TestGenerationProgress run={run} brief={savedBrief} busy={cancelling || generating} canRetry={run.reverifyCaseId ? !loadingVerifiedCases && testCases.some(item => item.id === run.reverifyCaseId && item.reverifyEligible) : canGenerate} onCancel={() => void cancelGeneration()} onRetry={() => void (run.reverifyCaseId ? reverify(run.reverifyCaseId) : generate())} onManual={(exampleId) => {
        const candidate = planView?.plan.candidates.find((item) => item.id === exampleId);
        const measured = readGenerationJson<NeedsInfo[]>(run.needsInfo)?.find((item) => item.exampleId === exampleId);
        setManual({ ...emptyDraft, title: t("{id} expected result", { id: exampleId }), description: t("Check the expected result for {id}. Your code returns {value}. This note does not create a runnable test or approve the expected result.", { id: exampleId, value: measured?.received ?? t("an unknown value") }), given: candidate?.condition ?? t("The local setup for {id}", { id: exampleId }), when: candidate ? targetLabel(candidate.target) : t("Run the reported steps for {id}", { id: exampleId }), then: t("Expected {value}. Check the required type and value.", { value: measured?.clientActual ?? t("the confirmed result") }) });
        setManualOpen(true); setShowDetails(true);
      }} />}
      {verifiedFlow && planView && !preparing && !editingChecks && !activeRun && <CoveragePlanCard key={planView.id} view={planView} onAdd={addForCriterion} busy={generating || cancelling} onConfirm={confirmExpected} onGenerate={canGenerate ? () => void generate() : undefined} />}

      {loadingVerifiedCases && (verifiedCasesLoadFailed
        ? <div className="mt-3 flex items-center gap-2 text-sm text-[var(--bad)]" role="alert">{t("Could not load the verified tests.")}{" "}<Button type="button" variant="outline" size="sm" onClick={() => setVerifiedCasesReload((count) => count + 1)}><RotateCw />{t("Retry loading tests")}</Button>
        </div>
        : <p role="status" className="mt-3 text-sm text-[var(--ink-3)]">{t("Loading verified tests…")}</p>)}
      {!hideCriteria && showList && <>

      {owner && issueStatus === "OPEN" && (!verifiedFlow ? category !== "BUG_FIX" : manualOpen) && <details ref={manualForm} className="group mt-4 rounded-lg border border-[hsl(var(--border))]" open={verifiedFlow}>
        <summary className="cursor-pointer select-none px-3.5 py-2.5 text-sm font-medium">{t("+ Add a criterion")}</summary>
        <form className="space-y-3 border-t border-[hsl(var(--border))] p-3.5" onSubmit={(event) => { event.preventDefault(); void create(); }}>
          <label className="block text-xs font-medium">{t("Title")}<input className={`${fieldClass} mt-1`} aria-label={t("New criterion title")} placeholder={t("e.g. Wallet connects on mobile")} required minLength={4} maxLength={160} value={manual.title} onChange={(event) => setManual({ ...manual, title: event.target.value })} /></label>
          <label className="block text-xs font-medium">{t("What should be true?")}<textarea rows={2} className={`${fieldClass} mt-1`} aria-label={t("New criterion description")} placeholder={t("One or two sentences")} required minLength={8} maxLength={1000} value={manual.description} onChange={(event) => setManual({ ...manual, description: event.target.value })} /></label>
          <div className="grid gap-3 sm:grid-cols-3">{(["given", "when", "then"] as const).map((field) => <label key={field} className="block text-xs font-medium">{t(STEP_LABELS[field])}<textarea rows={3} className={`${fieldClass} mt-1 font-normal normal-case`} aria-label={t(`New criterion ${field}`)} required minLength={4} maxLength={1000} value={manual[field]} onChange={(event) => setManual({ ...manual, [field]: event.target.value })} /></label>)}</div>
          <div className="flex items-center justify-between gap-3"><label className="flex items-center gap-2 text-xs font-medium">{t("Priority")}<select className={`${fieldClass} w-auto`} aria-label={t("New criterion priority")} value={manual.priority} onChange={(event) => setManual({ ...manual, priority: event.target.value as TestCaseDraft["priority"] })}><option value="CRITICAL">{t("Critical")}</option><option value="NORMAL">{t("Normal")}</option><option value="LOW">{t("Low")}</option></select></label><Button type="submit" size="sm" disabled={creating}><Plus />{t("Add criterion")}</Button></div>
        </form>
      </details>}
      {owner && issueStatus === "OPEN" && testCases.some((c) => c.testCode && c.baseStatus && (!baseVerified(c) || (c.expectBaseFail && c.baseFailureKind == null))) && <Button type="button" variant="outline" className="mt-3" onClick={() => void rerun()}><Play />{t("Run base check again")}</Button>}
      {testCases.length === 0 && !loadFailed ? verifiedFlow || category === "BUG_FIX" ? null : <p className="mt-4 rounded-lg bg-[hsl(var(--background-secondary))] p-4 text-sm text-[hsl(var(--foreground-muted))]">{t("No acceptance criteria have been added yet.")}</p> : testCases.length > 0 ? <div className="mt-4 divide-y divide-[hsl(var(--border))]">
        {shown.map((testCase, position) => {
          const editing = editingId === testCase.id && draft;
          const validation = readGenerationJson<{ evidence?: string; rerun?: string; example?: { expected: string } }>(testCase.validation);
          const evidence = validation?.evidence;
          const needsBaseRecheck = testCase.expectBaseFail && testCase.baseStatus === "failed" && testCase.baseFailureKind == null;
          const group = obligationOf(testCase.validation);
          const heading = planView && position > 0 && group !== obligationOf(shown[position - 1]!.validation) && <h4 className="pb-1 pt-4 text-xs font-semibold uppercase tracking-wide text-[var(--ink-3)]">{planView.plan.obligations.find((item) => item.id === group)?.text ?? t("Your confirmed examples")}</h4>;
          return <Fragment key={testCase.id}>{position === 0 && planView && <h4 className="pb-1 text-xs font-semibold uppercase tracking-wide text-[var(--ink-3)]">{planView.plan.obligations.find((item) => item.id === group)?.text ?? t("Your confirmed examples")}</h4>}{heading}<article className="py-3 first:pt-0 last:pb-0">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h3 className="text-sm font-semibold">{testCase.title}</h3><span className={`rounded-full px-2 py-0.5 text-[10px] ${testCase.isApproved ? "bg-[var(--ok-bg)] text-[var(--ok)]" : "bg-[var(--warn-bg)] text-[var(--warn)]"}`}>{testCase.isApproved ? t("Approved") : t("Draft")}</span>{testCase.testCode && <span className="rounded-full bg-[var(--sunk)] px-2 py-0.5 text-[10px] text-[var(--ink-2)]">{t("Automated")}</span>}{(testCase.priority === "CRITICAL" || testCase.isEdgeCase) && <span className="rounded-full bg-[var(--sunk)] px-2 py-0.5 text-[10px] text-[var(--ink-2)]">{[testCase.priority === "CRITICAL" && t("critical"), testCase.isEdgeCase && t("edge case")].filter(Boolean).join(" · ")}</span>}</div>
                {!editing && <p className="mt-1 line-clamp-2 text-xs leading-5 text-[var(--ink-2)]">{testCase.description}</p>}
                {!editing && <DraftBasis validation={testCase.validation} />}
                {!editing && <div className="mt-1 text-xs leading-5 text-[var(--ink-2)]">
                  <p>{t("Expected result")}: {validation?.example?.expected ?? testCase.bddThen}</p>
                  <p>{testCase.testCode ? t("Runs automatically on every submission.") : t("Checked by hand when the work is reviewed.")}</p>
                </div>}
                {needsBaseRecheck && <p className="mt-1 text-xs text-[var(--warn)]">{t("Base check needs a rerun")}</p>}
                {testCase.testCode && testCase.baseStatus && !needsBaseRecheck && !baseVerified(testCase) && <p className="mt-1 text-xs text-[var(--warn)]">{testCase.expectBaseFail && testCase.baseFailureKind ? t("Fails for the wrong reason: {baseFailureKind}", { baseFailureKind: testCase.baseFailureKind }) : t("Base check did not match the expected result")}</p>}
              </div>
              {owner && issueStatus === "OPEN" && !editing && <div className="flex shrink-0 gap-1"><Button type="button" size="sm" variant="ghost" aria-label={t("Edit {title}", { title: testCase.title })} onClick={() => { setEditingId(testCase.id); setDraft({ title: testCase.title, description: testCase.description, given: testCase.given, when: testCase.when, then: testCase.bddThen, isEdgeCase: testCase.isEdgeCase, priority: testCase.priority }); }}><Pencil className="h-3.5 w-3.5" /></Button><Button type="button" size="sm" variant="ghost" disabled={savingId === testCase.id} onClick={() => void askRemove(testCase)}>{t("Delete")}</Button>{!testCase.isApproved && <Button type="button" size="sm" variant="outline" disabled={savingId === testCase.id || testCase.approvalEligible === false || Boolean(testCase.testCode && !baseVerified(testCase))} title={testCase.testCode && !baseVerified(testCase) ? (testCase.expectBaseFail && testCase.baseFailureKind ? t("Fails for the wrong reason: {baseFailureKind}", { baseFailureKind: testCase.baseFailureKind }) : t("Base verification required before approval")) : undefined} onClick={() => void approve(testCase)}><Check className="mr-1 h-3.5 w-3.5" />{draftBasis(testCase.validation)?.kind === "ASSUMPTION" ? t("Agree and approve") : t("Approve")}</Button>}</div>}
            </div>

            {!editing && <details className="mt-2 text-xs">
              <summary className="min-h-8 cursor-pointer py-1 text-[var(--link)]">{t("Details")}</summary>
              <PlanDetails validation={testCase.validation} expectBaseFail={testCase.expectBaseFail} />
              <dl className="mt-2 grid gap-2 sm:grid-cols-3"><Criterion label={t("Given")} value={testCase.given} /><Criterion label={t("When")} value={testCase.when} /><Criterion label={t("Then")} value={testCase.bddThen} /></dl>
              {testCase.criterionRef && evidence && testCase.approvalEligible !== false && validation?.rerun !== "budget" && <p className="mt-2 break-words rounded-md bg-[var(--ok-bg)] p-2 text-[var(--ok)]">
                {rich("{criterionRef} · On current code: {evidence} · {expected}", { criterionRef: testCase.criterionRef, evidence, expected: testCase.expectBaseFail ? t("fails as expected") : t("passes as expected") })}
              </p>}
            {testCase.testCode && <details className="mt-2 rounded border border-[var(--line)] p-3"><summary>{rich("Executable test · base: {verified}", { verified: needsBaseRecheck ? t("needs recheck") : t(testCase.baseStatus ?? "not verified") })}{testCase.baseFailureKind && ` (${testCase.baseFailureKind})`}{" "}{rich("· expected: {passed}", { passed: testCase.expectBaseFail ? t("failed") : t("passed") })}{testCase.looseComparison && ` · ${t("loose comparison")}`}</summary>
              {owner && issueStatus === "OPEN" ? <div className="mt-2 space-y-2">
                <input aria-label={t("Test path {title}", { title: testCase.title })} className={fieldClass} value={codeDrafts[testCase.id]?.path ?? testCase.testFilePath ?? ""} onChange={(e) => setCodeDrafts((d) => ({ ...d, [testCase.id]: { code: d[testCase.id]?.code ?? testCase.testCode!, path: e.target.value, expectBaseFail: d[testCase.id]?.expectBaseFail ?? testCase.expectBaseFail ?? true } }))} />
                <textarea aria-label={t("Test code {title}", { title: testCase.title })} rows={12} className={`${fieldClass} font-mono`} value={codeDrafts[testCase.id]?.code ?? testCase.testCode} onChange={(e) => setCodeDrafts((d) => ({ ...d, [testCase.id]: { code: e.target.value, path: d[testCase.id]?.path ?? testCase.testFilePath!, expectBaseFail: d[testCase.id]?.expectBaseFail ?? testCase.expectBaseFail ?? true } }))} />
                <Button type="button" disabled={savingId === testCase.id || !codeDrafts[testCase.id]} onClick={() => void saveCode(testCase)}><Save />{t("Save test code")}</Button>
              </div> : <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap text-xs">{testCase.testCode}</pre>}
            </details>}
            </details>}
            {validation?.rerun === "budget" && <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[var(--warn)]">{testCase.reverifyEligible ? t("incompleteStability") : t("Stability check incomplete. Generate tests again for the current brief and source.")}{verifiedFlow && testCase.reverifyEligible && !testCase.isApproved && <Button type="button" size="sm" variant="outline" disabled={generating || Boolean(activeRun)} onClick={() => void reverify(testCase.id)}>{t("verifyAgain")}</Button>}</p>}
            {editing ? <div className="mt-3 space-y-2">
              <input className={fieldClass} aria-label={t("Criterion title")} value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
              <textarea className={fieldClass} aria-label={t("Criterion description")} rows={2} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} />
              <div className="grid gap-2 sm:grid-cols-3"><textarea className={fieldClass} aria-label={t("Given")} placeholder={t("Given")} rows={3} value={draft.given} onChange={(event) => setDraft({ ...draft, given: event.target.value })} /><textarea className={fieldClass} aria-label={t("When")} placeholder={t("When")} rows={3} value={draft.when} onChange={(event) => setDraft({ ...draft, when: event.target.value })} /><textarea className={fieldClass} aria-label={t("Then")} placeholder={t("Then")} rows={3} value={draft.then} onChange={(event) => setDraft({ ...draft, then: event.target.value })} /></div>
              <div className="flex flex-wrap items-center justify-between gap-3"><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={draft.isEdgeCase} onChange={(event) => setDraft({ ...draft, isEdgeCase: event.target.checked })} />{t("Edge case")}</label><div className="flex gap-2"><select className={fieldClass} aria-label={t("Priority")} value={draft.priority} onChange={(event) => setDraft({ ...draft, priority: event.target.value as TestCaseDraft["priority"] })}><option value="CRITICAL">{t("Critical")}</option><option value="NORMAL">{t("Normal")}</option><option value="LOW">{t("Low")}</option></select><Button type="button" size="sm" variant="ghost" onClick={() => { setEditingId(null); setDraft(null); }}><X />{t("Cancel")}</Button><Button type="button" size="sm" disabled={savingId === testCase.id} onClick={() => void save(testCase.id)}><Save />{t("Save review")}</Button></div></div>
            </div> : null}
          </article></Fragment>;
        })}
      </div> : null}
      {run?.status === "DONE" && completedRunId && <p className="mt-4 border-t border-[var(--line)] pt-3 text-xs text-[var(--ink-3)]">{t("AI tests were run on your current code and checked against your brief. You approve the final set.")}</p>}
      {owner && !completedRunId && testCases.some((item) => item.source === "AI") && <p className="mt-4 border-t border-[hsl(var(--border))] pt-3 text-[10px] leading-4 text-[hsl(var(--foreground-subtle))]">{t("AI-generated drafts are suggestions, not verified tests. Review and approve them before sharing as agreed scope.")}</p>}
      </>}
      {textOnlyOpen && category === "BUG_FIX" && <details className="mt-5 text-sm">
        <summary className="min-h-11 cursor-pointer py-2.5 text-[var(--ink-2)]">{t("Only need written acceptance criteria? Draft them without running code")}</summary>
        <div className="space-y-2 pb-2">
          <p className="text-xs text-[var(--ink-3)]">{t("Developers will get no executable tests, only written criteria that people review by hand.")}</p>
          {draftButton()}
        </div>
      </details>}
    </section>
  );
}

function Criterion({ label, value }: { label: string; value: string }) {
  const { t } = useUiPreferences();
  return <div className="rounded-md bg-[hsl(var(--background-secondary))] p-2.5"><dt className="text-[10px] font-semibold uppercase tracking-wide text-[hsl(var(--foreground-subtle))]">{t(label)}</dt><dd className="mt-1 whitespace-pre-wrap break-words text-xs leading-5 text-[hsl(var(--foreground-muted))]">{value}</dd></div>;
}

const draftBasis = (validation: string | null | undefined) => readGenerationJson<{ draft?: CriteriaDraft }>(validation)?.draft?.basis;

function DraftBasis({ validation }: { validation: string | null | undefined }) {
  const { t } = useUiPreferences();
  const basis = draftBasis(validation);
  if (!basis) return null;
  if (basis.kind === "ASSUMPTION") return <p className="mt-1 text-xs text-[var(--warn)]"><b>{t("Assumption:")}</b>{" "}{basis.note ?? t("the bounty does not state this result.")} {t("Approve only if you agree.")}</p>;
  return <p className="mt-1 text-xs text-[var(--ink-3)]">{basis.kind === "CLIENT" ? t("AI based this on your words: “{note}”. Check that they really say this result.", { note: basis.note }) : t("Based on how the current source behaves.")}</p>;
}
