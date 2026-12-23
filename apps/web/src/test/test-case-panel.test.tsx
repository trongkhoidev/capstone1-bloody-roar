import React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GraphQLRequestError } from "../lib/graphql-client";
import { TestCasePanel } from "../components/issues/test-case-panel";
import { Toaster } from "../components/ui/toaster";
import { useToastStore } from "../lib/toast";
import { UiPreferencesProvider } from "../lib/ui-preferences";
import { renderDetailed } from "./helpers/detailed-checks";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("../lib/graphql-client", async (importOriginal) => ({ ...(await importOriginal<object>()), graphqlRequest: request }));

beforeEach(() => { window.localStorage.clear(); useToastStore.setState({ items: [] }); request.mockReset(); });

describe("manual acceptance criteria", () => {
  it("offers manual entry when AI is unavailable and creates, approves and deletes a criterion", async () => {
    const item = { id: "tc1", title: "Login works", description: "Successful login", given: "valid user", when: "user signs in", bddThen: "session opens", isEdgeCase: false, priority: "NORMAL", source: "MANUAL", isApproved: false };
    request.mockImplementation(async (query: string) => {
      if (query.includes("TaskTestCases")) return { testCases: [] };
      if (query.includes("GenerateTestCases")) throw new GraphQLRequestError({ message: "offline", extensions: { code: "AI_UNAVAILABLE" } });
      if (query.includes("CreateTestCase")) return { createTestCase: item };
      if (query.includes("UpdateTestCase")) return { updateTestCase: { ...item, isApproved: true } };
      if (query.includes("DeleteTestCase")) { await new Promise((resolve) => setTimeout(resolve, 20)); return { deleteTestCase: true }; }
      throw new Error(`Unexpected query: ${query}`);
    });
    render(<><TestCasePanel issueId="issue1" owner issueStatus="OPEN" /><Toaster /></>);
    expect(await screen.findByText(/AI drafts suggestions from the description; no code is run/)).toBeVisible();
    fireEvent.click(await screen.findByText("Draft text criteria"));
    expect(await screen.findByText("AI is not enabled. Add criteria manually.")).toBeInTheDocument();
    for (const [label, value] of Object.entries({ title: item.title, description: item.description, given: item.given, when: item.when, then: item.bddThen })) {
      fireEvent.change(screen.getByLabelText(`New criterion ${label}`), { target: { value } });
    }
    fireEvent.click(screen.getByText("Add criterion"));
    expect(await screen.findByText(item.title)).toBeInTheDocument();
    expect(screen.getByText("Expected result: session opens")).toBeInTheDocument();
    expect(screen.getByText("Checked by hand when the work is reviewed.")).toBeInTheDocument();
    expect(screen.queryByText("Given")).toBeNull();
    for (const [query] of request.mock.calls) {
      expect(query).toContain("bddThen");
      expect(query).not.toContain("bddThen: then");
    }
    expect(request).toHaveBeenCalledWith(expect.stringContaining("CreateTestCase"), { input: { issueId: "issue1", title: item.title, description: item.description, given: item.given, when: item.when, then: item.bddThen, priority: "NORMAL", isEdgeCase: false } });
    fireEvent.click(screen.getByText("Approve"));
    expect(await screen.findByText("Approved")).toBeInTheDocument();
    const deleteButton = screen.getByRole("button", { name: "Delete" });
    deleteButton.focus();
    fireEvent.click(deleteButton);
    expect(request.mock.calls.some(([query]) => String(query).includes("DeleteTestCase"))).toBe(false);
    const dialog = screen.getByRole("alertdialog", { name: "Delete “Login works”?" });
    expect(dialog).toHaveTextContent("You approved this one, so deleting it changes the bounty terms.");
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await waitFor(() => expect(deleteButton).toHaveFocus());
    fireEvent.click(deleteButton);
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.queryByText(item.title)).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole("heading", { name: "Acceptance criteria" })).toHaveFocus());
  });
});

it("confirms regeneration when unapproved AI drafts would be deleted", async () => {
  const draft = { id: "draft", title: "Draft criterion", description: "Review this draft", given: "a user", when: "they act", bddThen: "it works", isEdgeCase: false, priority: "NORMAL", source: "AI", isApproved: false, testCode: null };
  request.mockImplementation(async (query: string) => {
    if (query.includes("TaskTestCases")) return { testCases: [draft] };
    if (query.includes("GenerateTestCases")) return { generateTestCases: [draft] };
    throw new Error(`Unexpected query: ${query}`);
  });
  render(<TestCasePanel issueId="issue1" owner issueStatus="OPEN" category="FEATURE" source={{ status: "READY", framework: null, repoUrl: null, ref: null, commitSha: null, error: null }} />);
  fireEvent.click(await screen.findByRole("button", { name: "Regenerate text criteria" }));
  expect(request.mock.calls.some(([query]) => String(query).includes("GenerateTestCases"))).toBe(false);
  expect(screen.getByRole("button", { name: "Go back" })).toHaveFocus();
  fireEvent.click(screen.getByRole("button", { name: "Go back" }));
  expect(request.mock.calls.some(([query]) => String(query).includes("GenerateTestCases"))).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Regenerate text criteria" }));
  fireEvent.click(screen.getByRole("button", { name: "Regenerate" }));
  await waitFor(() => expect(request.mock.calls.some(([query]) => String(query).includes("GenerateTestCases"))).toBe(true));
});

it("shows where each draft result comes from and lets the client keep the source private", async () => {
  const base = { description: "Review this draft", given: "a user", when: "they act", bddThen: "it works", isEdgeCase: false, priority: "NORMAL", source: "AI", isApproved: false, testCode: null };
  const basis = (value: object) => JSON.stringify({ version: 1, draft: { technique: "role", basis: value } });
  const cases = [
    { ...base, id: "a", title: "Assumed limit", validation: basis({ kind: "ASSUMPTION", note: "Files are limited to 5 MB." }) },
    { ...base, id: "b", title: "Stated rule", validation: basis({ kind: "CLIENT", note: "only admins can export" }) },
  ];
  request.mockImplementation(async (query: string) => query.includes("GenerateTestCases") ? { generateTestCases: cases } : { testCases: [] });
  render(<TestCasePanel issueId="issue1" owner issueStatus="OPEN" category="FEATURE" source={{ status: "READY", framework: null, repoUrl: null, ref: null, commitSha: null, error: null }} />);
  const choice = await screen.findByRole("checkbox", { name: /Let AI read the prepared source/ });
  expect(choice).toBeChecked();
  fireEvent.click(choice);
  fireEvent.click(screen.getByRole("button", { name: "Draft text criteria" }));
  expect(await screen.findByText(/Files are limited to 5 MB/)).toBeInTheDocument();
  expect(request).toHaveBeenCalledWith(expect.stringContaining("GenerateTestCases"), { issueId: "issue1", useSource: false });
  expect(screen.getByText("AI based this on your words: “only admins can export”. Check that they really say this result.")).toBeInTheDocument();
  expect(screen.getAllByRole("button", { name: "Agree and approve" })).toHaveLength(1);
  expect(screen.getAllByRole("button", { name: "Approve" })).toHaveLength(1);
});

it("explains rate limiting for text criteria generation", async () => {
  request.mockImplementation(async (query: string) => {
    if (query.includes("TaskTestCases")) return { testCases: [] };
    if (query.includes("GenerateTestCases")) throw new GraphQLRequestError({ message: "limited", extensions: { code: "RATE_LIMITED" } });
    throw new Error(`Unexpected query: ${query}`);
  });
  render(<><TestCasePanel issueId="issue1" owner issueStatus="OPEN" category="FEATURE" /><Toaster /></>);
  fireEvent.click(await screen.findByText("Draft text criteria"));
  expect(await screen.findByText(/AI generation limit reached/)).toBeInTheDocument();
});

it("shows a load error instead of claiming criteria are empty", async () => {
  request.mockRejectedValueOnce(new Error("Unexpected error."));
  render(<><TestCasePanel issueId="issue1" owner issueStatus="OPEN" /><Toaster /></>);
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not load acceptance criteria");
  expect(screen.queryByText("No acceptance criteria have been added yet.")).not.toBeInTheDocument();
});

it("does not report empty checks before criteria load successfully", async () => {
  let finish!: (value: { testCases: unknown[] }) => void;
  request.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  const changed = vi.fn();
  render(<TestCasePanel issueId="loading-checks" owner issueStatus="OPEN" onExecutableChange={changed} />);
  expect(changed).not.toHaveBeenCalled();
  await act(async () => finish({ testCases: [] }));
  await waitFor(() => expect(changed).toHaveBeenCalledWith(false));
});

it("does not change check availability when loading criteria fails", async () => {
  request.mockRejectedValueOnce(new Error("offline"));
  const changed = vi.fn();
  render(<><TestCasePanel issueId="failed-checks" owner issueStatus="OPEN" onExecutableChange={changed} /><Toaster /></>);
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not load acceptance criteria");
  expect(changed).not.toHaveBeenCalled();
});

it("checks scope on request only for the owner of an open issue and shows the result", async () => {
  request.mockResolvedValue({ testCases: [] });
  const { rerender } = render(<TestCasePanel issueId="scope" owner={false} issueStatus="OPEN" scopeRequest={1} />);
  rerender(<TestCasePanel issueId="scope" owner issueStatus="IN_PROGRESS" scopeRequest={2} />);
  await waitFor(() => expect(screen.queryByText("Loading acceptance criteria")).toBeNull());
  expect(request).not.toHaveBeenCalledWith(expect.stringContaining("checkIssueScope"), expect.anything());
  request.mockResolvedValueOnce({ checkIssueScope: { status: "OK", ambiguities: ["Clarify delivery"], openQuestions: ["Which chain?"], difficulty: "HARD" } });
  rerender(<TestCasePanel issueId="scope" owner issueStatus="OPEN" scopeRequest={3} />);
  expect(await screen.findByText("Clarify delivery")).toBeInTheDocument();
  expect(screen.getByText("Which chain?")).toBeInTheDocument();
  expect(screen.getByText("Difficulty: HARD")).toBeInTheDocument();
  expect(request).toHaveBeenCalledWith(expect.stringContaining("checkIssueScope"), { issueId: "scope" });
  expect(screen.queryByRole("button", { name: "Check my scope" })).toBeNull();
  request.mockResolvedValueOnce({ checkIssueScope: { status: "AI_UNAVAILABLE" } });
  rerender(<TestCasePanel issueId="scope" owner issueStatus="OPEN" scopeRequest={4} />);
  expect(await screen.findByText("AI is unavailable, try again later")).toBeInTheDocument();
});

describe("verified bug test generation", () => {
  const source = { status: "READY", framework: "VITEST", fileTree: [{ path: "src/fee.ts" }], repoUrl: null, ref: null, commitSha: null, error: null };
  const brief = { kind: "BUG", actual: "The fee is too low.", expected: "The fee is two and a half.", steps: ["Call fee"], focusFiles: ["src/fee.ts"], examples: [{ id: "EX-1", input: "fee(100)", actual: "1.8", expected: "2.5" }] };
  const criterion = {
    id: "tc1", title: "Fee works", description: "Verify fee", given: "100", when: "calculating fee",
    bddThen: "returns 2.5", isEdgeCase: false, priority: "NORMAL", source: "AI", isApproved: false,
    testCode: "locked test code", testFilePath: "__bloodyroar__/fee.test.ts", baseStatus: "failed", expectBaseFail: true,
    reverifyEligible: true, baseFailureKind: "ASSERTION", criterionRef: "EX-1", validation: JSON.stringify({ evidence: "2", rerun: "stable" }),
  };
  function show(status: string | null, reloadCases?: Promise<{ testCases: typeof criterion[] }>, reverifyCaseId: string | null = null, cases: typeof criterion[] = [criterion], failApprovalId?: string, rateLimitedStart = false) {
    let caseRequests = 0;
    const run = {
      id: "test-run", status, reverifyCaseId, stage: "REPAIRING", repairAttempt: 1, error: null,
      examples: JSON.stringify([{ id: "EX-1", status: status === "DONE" ? "verified" : "checking" }]),
      needsInfo: JSON.stringify(status === "NEEDS_INFO" ? [{ exampleId: "EX-1", received: "2", clientActual: "1.8" }] : []),
    };
    request.mockImplementation(async (query: string, vars?: { input?: { id: string } }) => {
      if (query.includes("TaskTestCases")) return ++caseRequests > 1 && reloadCases ? reloadCases : { testCases: cases };
      if (query.includes("IssueBrief")) return { issueBrief: JSON.stringify(brief) };
      if (query.includes("StartTestGeneration")) {
        if (rateLimitedStart) throw new GraphQLRequestError({ message: "limited", extensions: { code: "RATE_LIMITED" } });
        return { startTestGeneration: { ...run, status: "QUEUED" } };
      }
      if (query.includes("ReverifyTestCase")) return { reverifyTestCase: { ...run, status: "QUEUED" } };
      if (query.includes("CancelTestGeneration")) return { cancelTestGeneration: true };
      if (query.includes("LatestTestGeneration")) return { testGenRun: status ? run : null };
      if (query.includes("UpdateTestCase")) {
        if (vars?.input?.id === failApprovalId) throw new Error("Approval rejected");
        return { updateTestCase: { ...cases.find((item) => item.id === vars?.input?.id), isApproved: true } };
      }
      throw new Error(`Unexpected query: ${query}`);
    });
    renderDetailed(<><TestCasePanel issueId="verified" owner issueStatus="OPEN" category="BUG_FIX" source={source} /><Toaster /></>);
  }

  it("shows the input, the expected value and the wrong behaviour a derived case catches right in the review list", async () => {
    const derived = { ...criterion, id: "tc2", title: "SC-1 VIP rounds to zero", criterionRef: "SC-1", validation: JSON.stringify({
      evidence: "50", rerun: "stable", example: { call: { file: "src/fee.ts", export: "computeFee", args: ["49", '"VIP"'] }, expected: "0", actual: "50" },
      plan: { obligation: "O-1", hypothesis: "applies the minimum fee on top of rounding to zero", reason: "VIP never pays the minimum", basis: "derived" },
    }) };
    show("DONE", undefined, null, [derived]);
    expect(await screen.findByText(/computeFee\(49, "VIP"\)/)).toBeInTheDocument();
    expect(screen.getByText("Expected: 0")).toBeInTheDocument();
    expect(screen.getByText("What it checks: applies the minimum fee on top of rounding to zero")).not.toBeVisible();
    fireEvent.click(screen.getByText("Details"));
    expect(screen.getByText("What it checks: applies the minimum fee on top of rounding to zero")).toBeVisible();
    expect(screen.getByText("locked test code")).toBeVisible();
  });

  it("reports the failed title after approving an earlier selected test", async () => {
    const second = { ...criterion, id: "tc2", title: "Fee rejects negative input" };
    show("DONE", undefined, null, [criterion, second], "tc2");
    fireEvent.click(await screen.findByRole("button", { name: "Approve 2 tests" }));
    expect(await screen.findByText(/Could not approve:/)).toHaveTextContent("Fee rejects negative input");
    fireEvent.click(screen.getByRole("button", { name: "Show full list" }));
    expect(await screen.findByText("Approved")).toBeInTheDocument();
  });

  it("keeps approval disabled when the server marks the generated evidence incomplete", async () => {
    request.mockResolvedValue({ testCases: [{ ...criterion, approvalEligible: false, validation: JSON.stringify({ evidence: "2", rerun: "budget" }) }] });
    render(<TestCasePanel issueId="budget" owner issueStatus="OPEN" />);
    expect(await screen.findByRole("button", { name: "Approve" })).toBeDisabled();
    expect(screen.getByText(/stability check incomplete/i)).toBeInTheDocument();
    expect(screen.queryByText(/fails as expected/i)).toBeNull();
  });

  it("keeps the scenario, evidence and code folded under Details and hides the base rerun once tests are verified", async () => {
    request.mockResolvedValue({ testCases: [{ ...criterion, isApproved: true }] });
    render(<TestCasePanel issueId="folded" owner issueStatus="OPEN" />);
    expect(await screen.findByText("Fee works")).toBeVisible();
    expect(screen.getByText("Automated")).toBeVisible();
    expect(screen.getByText("returns 2.5")).not.toBeVisible();
    expect(screen.queryByRole("button", { name: "Run base check again" })).toBeNull();
    expect(screen.queryByText(/wrong reason|did not match/)).toBeNull();
    fireEvent.click(screen.getByText("Details"));
    expect(screen.getByText("returns 2.5")).toBeVisible();
  });

  it("flags a test whose base run failed for the wrong reason", async () => {
    request.mockResolvedValue({ testCases: [{ ...criterion, baseFailureKind: "IMPORT_ERROR" }] });
    render(<TestCasePanel issueId="wrong" owner issueStatus="OPEN" />);
    expect(await screen.findByText("Fails for the wrong reason: IMPORT_ERROR")).toBeVisible();
    expect(screen.getByRole("button", { name: "Run base check again" })).toBeEnabled();
  });

  it("flags a legacy approved red test for a base recheck", async () => {
    request.mockResolvedValue({
      testCases: [{ ...criterion, isApproved: true, baseFailureKind: null, criterionRef: null, validation: null }],
    });
    renderDetailed(<TestCasePanel issueId="legacy" owner issueStatus="OPEN" />);

    expect(await screen.findByText("Base check needs a rerun")).toBeVisible();
    expect(screen.getByRole("button", { name: "Run base check again" })).toBeEnabled();
  });

  it("shows stages and examples while running, hides approval and cancels the run", async () => {
    show("RUNNING");
    expect(await screen.findByText(/Fixing tests \(1\/2\)/)).toBeVisible();
    expect(screen.getByText(/EX-1.*fee\(100\)/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
    expect(screen.queryByText("locked test code")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel generation" }));
    await waitFor(() => expect(request).toHaveBeenCalledWith(expect.stringContaining("CancelTestGeneration"), { issueId: "verified" }));
  });

  it("shows both observed and declared values when the brief needs clarification", async () => {
    show("NEEDS_INFO");
    expect(await screen.findByText(/EX-1 returns 2, but your brief says 1\.8/)).toBeVisible();
  });

  it("reloads verified cases and shows evidence for approval", async () => {
    let finish!: (value: { testCases: typeof criterion[] }) => void;
    show("DONE", new Promise((resolve) => { finish = resolve; }));
    expect(await screen.findByText("Loading verified tests…")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
    await act(async () => finish({ testCases: [criterion] }));
    fireEvent.click(await screen.findByRole("button", { name: "Show full list" }));
    expect(await screen.findByText(/EX-1 · On current code: 2 · fails as expected/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Approve" })).toBeEnabled();
    await waitFor(() => expect(request.mock.calls.filter(([query]) => String(query).includes("TaskTestCases"))).toHaveLength(2));
  });

  it("labels stable guard evidence as passing", async () => {
    show("DONE", Promise.resolve({ testCases: [{ ...criterion, expectBaseFail: false, baseStatus: "passed" }] }));
    fireEvent.click(await screen.findByRole("button", { name: "Show full list" }));
    expect(await screen.findByText(/EX-1 · On current code: 2 · passes as expected/)).toBeInTheDocument();
  });

  it("guides older budget drafts to regeneration after a failed run", async () => {
    show("FAILED", Promise.resolve({ testCases: [{ ...criterion, reverifyEligible: false, validation: JSON.stringify({ rerun: "budget" }) }] }));
    expect(await screen.findByText(/Generate tests again for the current brief and source/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Verify again" })).toBeNull();
  });

  it("retries a saved failed verification against the same case", async () => {
    show("FAILED", undefined, "tc1");
    await waitFor(() => expect(screen.getByRole("button", { name: "Retry" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(request).toHaveBeenCalledWith(expect.stringContaining("ReverifyTestCase"), { id: "tc1" }));
    expect(request).not.toHaveBeenCalledWith(expect.stringContaining("StartTestGeneration"), expect.anything());
  });

  it("re-verifies a case whose stability check ran out of budget", async () => {
    criterion.validation = JSON.stringify({ evidence: "2", rerun: "budget" });
    try {
      show("DONE");
      await waitFor(() => expect(screen.getByRole("button", { name: "Verify again" })).toBeEnabled());
      fireEvent.click(screen.getByRole("button", { name: "Verify again" }));
      await waitFor(() => expect(request).toHaveBeenCalledWith(expect.stringContaining("ReverifyTestCase"), { id: "tc1" }));
      expect(request).not.toHaveBeenCalledWith(expect.stringContaining("StartTestGeneration"), expect.anything());
    } finally {
      criterion.validation = JSON.stringify({ evidence: "2", rerun: "stable" });
    }
  });

  it("lets a seven-example brief add tests and scrolls to the manual form once the brief is full", async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    const guided = (count: number) => ({ version: 2, kind: "BUG", description: "Fee rounds down", examples: Array.from({ length: count }, (_, i) => ({ id: `EX-${i + 1}`, kind: "bug", criterion: 1, call: { file: "src/fee.ts", export: "fee", args: [String(100 + i)] }, probeId: `p${i}`, actualSource: "probe", actual: "2", expected: "2.5" })) });
    const open = (count: number) => {
      request.mockImplementation(async (query: string) => {
        if (query.includes("TaskTestCases")) return { testCases: [{ ...criterion, isApproved: true }] };
        if (query.includes("IssueBrief")) return { issueBrief: JSON.stringify(guided(count)) };
        if (query.includes("LatestTestGeneration")) return { testGenRun: null };
        return {};
      });
      return render(<TestCasePanel issueId={`full-${count}`} owner issueStatus="OPEN" category="BUG_FIX" source={source} issue={{ description: "Acceptance criteria:\n- Fee is 2.5\n- VIP pays the minimum", imageCount: 0, skills: [] }} />);
    };
    const seven = open(7);
    expect(await screen.findByRole("button", { name: "Add tests" })).toBeInTheDocument();
    seven.unmount();
    open(8);
    fireEvent.click(await screen.findByRole("button", { name: "Add a test manually" }));
    expect(await screen.findByLabelText("New criterion title")).toBeVisible();
    await waitFor(() => expect(scroll).toHaveBeenCalled());
  });

  it("allows generation from a confirmed guided brief", async () => {
    const guided = { version: 2, kind: "BUG", description: "Fee rounds down", examples: [{ id: "EX-1", kind: "bug", call: { file: "src/fee.ts", export: "fee", args: ["100"] }, probeId: "p1", actualSource: "probe", actual: "2", expected: "2.5" }] };
    request.mockImplementation(async (query: string) => {
      if (query.includes("TaskTestCases")) return { testCases: [] };
      if (query.includes("IssueBrief")) return { issueBrief: JSON.stringify(guided) };
      if (query.includes("LatestTestGeneration")) return { testGenRun: null };
      if (query.includes("StartTestGeneration")) return { startTestGeneration: { id: "r", status: "QUEUED", stage: null, repairAttempt: null, error: null, examples: "[]", needsInfo: "[]" } };
      throw new Error(`Unexpected query: ${query}`);
    });
    render(<TestCasePanel issueId="verified" owner issueStatus="OPEN" category="BUG_FIX" source={source} />);
    expect(await screen.findByRole("button", { name: "Use the saved brief" })).toBeEnabled();
  });

  it("starts verified generation after a brief is saved", async () => {
    show(null);
    fireEvent.click(await screen.findByRole("button", { name: "Use the saved brief" }));
    await waitFor(() => expect(request).toHaveBeenCalledWith(expect.stringContaining("StartTestGeneration"), { issueId: "verified" }));
  });

  it("explains rate limiting when verified generation starts", async () => {
    show(null, undefined, null, [criterion], undefined, true);
    fireEvent.click(await screen.findByRole("button", { name: "Use the saved brief" }));
    expect(await screen.findByText(/AI generation limit reached/)).toBeInTheDocument();
  });
});

it("asks for a bug brief before generating from a ready source", async () => {
  request.mockImplementation(async (query: string) => {
    if (query.includes("TaskTestCases")) return { testCases: [] };
    if (query.includes("IssueBrief")) return { issueBrief: null };
    return { testGenRun: null };
  });
  render(<TestCasePanel issueId="i" owner issueStatus="OPEN" category="BUG_FIX" source={{ status: "READY", framework: "PYTEST", fileTree: [], repoUrl: null, commitSha: null, ref: null, error: null }} />);
  expect(await screen.findByRole("button", { name: "Generate tests" })).toBeDisabled();
  expect(screen.getByRole("heading", { name: "Generate and verify executable tests" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Use the saved brief" })).toBeNull();
  expect(screen.queryByText("Draft text criteria")).toBeNull();
});

it("keeps the panel on screen while criteria reload after the source changes", async () => {
  request.mockResolvedValueOnce({ testCases: [] }).mockImplementation(() => new Promise(() => undefined));
  const source = { status: "PENDING", framework: null, repoUrl: null, ref: null, commitSha: null, error: null };
  const view = render(<TestCasePanel issueId="reload" owner issueStatus="OPEN" source={source} sourceSlot={<p>slot</p>} />);
  expect(await screen.findByText("slot")).toBeInTheDocument();
  view.rerender(<TestCasePanel issueId="reload" owner issueStatus="OPEN" source={{ ...source, status: "FAILED" }} sourceSlot={<p>slot</p>} />);
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  expect(screen.queryByLabelText("Loading acceptance criteria")).toBeNull();
  expect(screen.getByText("slot")).toBeInTheDocument();
});

it("keeps a bug bounty at source setup when a ready snapshot has no test framework", async () => {
  request.mockResolvedValue({ testCases: [] });
  render(<TestCasePanel issueId="i" owner issueStatus="OPEN" category="BUG_FIX" source={{ status: "READY", framework: null, repoUrl: null, ref: null, commitSha: null, error: null }} />);
  expect(await screen.findByRole("status")).toHaveTextContent(/Automated tests need a supported Vitest or Python manifest/);
  expect(screen.getByRole("button", { name: "Draft text criteria" })).not.toBeVisible();
  expect(screen.getByText("Source").closest("li")).toHaveAttribute("aria-current", "step");
});

describe("BUG_FIX setup flow", () => {
  const src = (over: Record<string, unknown>) => ({ status: "FAILED", framework: null, repoUrl: null, ref: null, commitSha: null, error: null, ...over });
  const draft = { id: "d", title: "Draft", description: "", given: "", when: "", bddThen: "", isEdgeCase: false, priority: "NORMAL", source: "AI", isApproved: false, testCode: null };
  const open = (source: ReturnType<typeof src> | undefined, category = "BUG_FIX") => {
    request.mockImplementation(async (query: string) => {
      if (query.includes("TaskTestCases")) return { testCases: [] };
      if (query.includes("GenerateTestCases")) return { generateTestCases: [draft] };
      throw new Error(`Unexpected query: ${query}`);
    });
    render(<TestCasePanel issueId="issue1" owner issueStatus="OPEN" category={category} {...(source ? { source } : {})} />);
  };

  it("hides text-only criteria behind a details block for BUG_FIX", async () => {
    open(src({}));
    await screen.findByRole("list", { name: "Setup steps" });
    expect(screen.getByRole("button", { name: "Draft text criteria" })).not.toBeVisible();
    expect(screen.queryByText(/AI drafts suggestions from the description/)).toBeNull();
    fireEvent.click(screen.getByText("Only need written acceptance criteria? Draft them without running code"));
    expect(screen.getByText(/developers will get no executable tests/i)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Draft text criteria" }));
    await waitFor(() => expect(request.mock.calls.some(([query]) => String(query).includes("GenerateTestCases"))).toBe(true));
  });

  it("keeps the header button for other categories", async () => {
    open(undefined, "FEATURE");
    expect(await screen.findByRole("button", { name: "Draft text criteria" })).toBeVisible();
    expect(screen.queryByText("Only need written acceptance criteria? Draft them without running code")).toBeNull();
  });

  it.each([
    ["no source", undefined, "Add a zip or GitHub repo to continue."],
    ["preparing", src({ status: "PROCESSING" }), "Waiting for the source check."],
    ["failed", src({}), "Fix the source to continue."],
    ["no framework", src({ status: "READY" }), "Automated tests need a supported Vitest or Python manifest. Source upload and security checks do not require one."],
  ])("tells the owner why the next step is locked: %s", async (_name, source, text) => {
    open(source);
    expect(await screen.findByRole("status")).toHaveTextContent(text);
  });
});

it("shows automated checks in plain words first and the code only in the detailed view", async () => {
  window.localStorage.clear();
  const check = { id: "c1", title: "VIP fee is rounded", description: "Fee for a VIP order", given: "a VIP order", when: "the fee is computed", bddThen: "it returns 50", isEdgeCase: true, priority: "CRITICAL", source: "AI", isApproved: true, testCode: "expect(fee(1)).toBe(50)", testFilePath: "fee.test.ts", expectBaseFail: true, baseStatus: "failed", baseFailureKind: "assertion", criterionRef: "EX-1" };
  request.mockImplementation(async (query: string) => { if (query.includes("TaskTestCases")) return { testCases: [check] }; throw new Error(`Unexpected query: ${query}`); });
  render(<UiPreferencesProvider><TestCasePanel issueId="simple" owner={false} issueStatus="IN_PROGRESS" /></UiPreferencesProvider>);
  expect(await screen.findByText("Expected result: it returns 50")).toBeVisible();
  expect(screen.getByText("Runs automatically on every submission.")).toBeVisible();
  for (const text of [check.testCode, "a VIP order", /edge case/, /Executable test/]) expect(screen.queryByText(text)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Detailed" }));
  expect(screen.getByText(check.testCode)).toBeInTheDocument();
  expect(screen.getByText("a VIP order")).toBeVisible();
  expect(window.localStorage.getItem("bloody-roar-checks-detail")).toBe("detailed");
  window.localStorage.clear();
});
