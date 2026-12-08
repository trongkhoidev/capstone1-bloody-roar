import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GraphQLRequestError } from "../lib/graphql-client";
import { TestCasePanel } from "../components/issues/test-case-panel";
import { Toaster } from "../components/ui/toaster";
import { useToastStore } from "../lib/toast";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("../lib/graphql-client", async (importOriginal) => ({ ...(await importOriginal<object>()), graphqlRequest: request }));

beforeEach(() => { useToastStore.setState({ items: [] }); request.mockReset(); });

describe("manual acceptance criteria", () => {
  it("offers manual entry when AI is unavailable and creates, approves and deletes a criterion", async () => {
    const item = { id: "tc1", title: "Login works", description: "Successful login", given: "valid user", when: "user signs in", bddThen: "session opens", isEdgeCase: false, priority: "NORMAL", source: "MANUAL", isApproved: false };
    request.mockImplementation(async (query: string) => {
      if (query.includes("TaskTestCases")) return { testCases: [] };
      if (query.includes("GenerateTestCases")) throw new GraphQLRequestError({ message: "offline", extensions: { code: "AI_UNAVAILABLE" } });
      if (query.includes("CreateTestCase")) return { createTestCase: item };
      if (query.includes("UpdateTestCase")) return { updateTestCase: { ...item, isApproved: true } };
      if (query.includes("DeleteTestCase")) return { deleteTestCase: true };
      throw new Error(`Unexpected query: ${query}`);
    });
    render(<><TestCasePanel issueId="issue1" owner issueStatus="OPEN" /><Toaster /></>);
    fireEvent.click(await screen.findByText("Generate with AI"));
    expect(await screen.findByText("AI is not enabled. Add criteria manually.")).toBeInTheDocument();
    for (const [label, value] of Object.entries({ title: item.title, description: item.description, given: item.given, when: item.when, then: item.bddThen })) {
      fireEvent.change(screen.getByLabelText(`New criterion ${label}`), { target: { value } });
    }
    fireEvent.click(screen.getByText("Add criterion"));
    expect(await screen.findByText(item.title)).toBeInTheDocument();
    expect(screen.getByText(item.bddThen)).toBeInTheDocument();
    for (const [query] of request.mock.calls) {
      expect(query).toContain("bddThen");
      expect(query).not.toContain("bddThen: then");
    }
    expect(request).toHaveBeenCalledWith(expect.stringContaining("CreateTestCase"), { input: { issueId: "issue1", title: item.title, description: item.description, given: item.given, when: item.when, then: item.bddThen, priority: "NORMAL", isEdgeCase: false } });
    fireEvent.click(screen.getByText("Approve"));
    expect(await screen.findByText("Approved")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Delete"));
    await waitFor(() => expect(screen.queryByText(item.title)).not.toBeInTheDocument());
  });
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

it("lets only the owner of an open issue check scope and shows the result", async () => {
  request.mockResolvedValue({ testCases: [] });
  const { rerender } = render(<TestCasePanel issueId="scope" owner={false} issueStatus="OPEN" />);
  expect(screen.queryByRole("button", { name: "Check my scope" })).toBeNull();
  rerender(<TestCasePanel issueId="scope" owner issueStatus="IN_PROGRESS" />);
  expect(screen.queryByRole("button", { name: "Check my scope" })).toBeNull();
  rerender(<TestCasePanel issueId="scope" owner issueStatus="OPEN" />);
  request.mockResolvedValueOnce({ checkIssueScope: { status: "OK", ambiguities: ["Clarify delivery"], openQuestions: ["Which chain?"], difficulty: "HARD" } });
  fireEvent.click(await screen.findByRole("button", { name: "Check my scope" }));
  expect(await screen.findByText("Clarify delivery")).toBeInTheDocument();
  expect(screen.getByText("Which chain?")).toBeInTheDocument();
  expect(screen.getByText("Difficulty: HARD")).toBeInTheDocument();
  expect(request).toHaveBeenCalledWith(expect.stringContaining("checkIssueScope"), { issueId: "scope" });
  request.mockResolvedValueOnce({ checkIssueScope: { status: "AI_UNAVAILABLE" } });
  fireEvent.click(screen.getByRole("button", { name: "Check my scope" }));
  expect(await screen.findByText("AI is unavailable, try again later")).toBeInTheDocument();
});

describe("verified bug test generation", () => {
  const source = { status: "READY", framework: "VITEST", fileTree: [{ path: "src/fee.ts" }], repoUrl: null, ref: null, commitSha: null, error: null };
  const brief = { kind: "BUG", actual: "The fee is too low.", expected: "The fee is two and a half.", steps: ["Call fee"], focusFiles: ["src/fee.ts"], examples: [{ id: "EX-1", input: "fee(100)", actual: "1.8", expected: "2.5" }] };
  const criterion = {
    id: "tc1", title: "Fee works", description: "Verify fee", given: "100", when: "calculating fee",
    bddThen: "returns 2.5", isEdgeCase: false, priority: "NORMAL", source: "AI", isApproved: false,
    testCode: "locked test code", testFilePath: "__bloodyroar__/fee.test.ts", baseStatus: "failed", expectBaseFail: true,
    baseFailureKind: "ASSERTION", criterionRef: "EX-1", validation: JSON.stringify({ evidence: "2", rerun: "stable" }),
  };
  function show(status: string | null, reloadCases?: Promise<{ testCases: typeof criterion[] }>) {
    let caseRequests = 0;
    const run = {
      id: "test-run", status, stage: "REPAIRING", repairAttempt: 1, error: null,
      examples: JSON.stringify([{ id: "EX-1", status: status === "DONE" ? "verified" : "checking" }]),
      needsInfo: JSON.stringify(status === "NEEDS_INFO" ? [{ exampleId: "EX-1", received: "2", clientActual: "1.8" }] : []),
    };
    request.mockImplementation(async (query: string) => {
      if (query.includes("TaskTestCases")) return ++caseRequests > 1 && reloadCases ? reloadCases : { testCases: [criterion] };
      if (query.includes("IssueBrief")) return { issueBrief: JSON.stringify(brief) };
      if (query.includes("StartTestGeneration")) return { startTestGeneration: { ...run, status: "QUEUED" } };
      if (query.includes("CancelTestGeneration")) return { cancelTestGeneration: true };
      if (query.includes("LatestTestGeneration")) return { testGenRun: status ? run : null };
      throw new Error(`Unexpected query: ${query}`);
    });
    render(<TestCasePanel issueId="verified" owner issueStatus="OPEN" category="BUG_FIX" source={source} />);
  }

  it("flags a legacy approved red test for a base recheck", async () => {
    request.mockResolvedValue({
      testCases: [{ ...criterion, isApproved: true, baseFailureKind: null, criterionRef: null, validation: null }],
    });
    render(<TestCasePanel issueId="legacy" owner issueStatus="OPEN" />);

    expect(await screen.findByText(/base: needs recheck/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Run base check again" })).toBeEnabled();
  });

  it("shows stages and examples while running, hides approval and cancels the run", async () => {
    show("RUNNING");
    expect(await screen.findByText("Fixing tests (1/2)")).toBeVisible();
    expect(screen.getByText(/EX-1.*fee\(100\)/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
    expect(screen.queryByText("locked test code")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel generation" }));
    await waitFor(() => expect(request).toHaveBeenCalledWith(expect.stringContaining("CancelTestGeneration"), { issueId: "verified" }));
  });

  it("shows both observed and declared values when the brief needs clarification", async () => {
    show("NEEDS_INFO");
    expect(await screen.findByText(/EX-1 returns 2, but your brief says 1\.8/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Edit brief" })).toBeVisible();
  });

  it("reloads verified cases and shows evidence for approval", async () => {
    let finish!: (value: { testCases: typeof criterion[] }) => void;
    show("DONE", new Promise((resolve) => { finish = resolve; }));
    expect(await screen.findByText("Loading verified tests…")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
    await act(async () => finish({ testCases: [criterion] }));
    expect(await screen.findByText(/EX-1 · On current code: 2 · fails as expected/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Approve" })).toBeEnabled();
    await waitFor(() => expect(request.mock.calls.filter(([query]) => String(query).includes("TaskTestCases"))).toHaveLength(2));
  });

  it("reloads criteria and the approved count after the brief changes", async () => {
    let saved = false;
    const approvedCount = vi.fn();
    request.mockImplementation(async (query: string) => {
      if (query.includes("TaskTestCases")) return { testCases: [{ ...criterion, isApproved: !saved }] };
      if (query.includes("SaveIssueBrief")) { saved = true; return { saveIssueBrief: { errors: [], warnings: [], briefHash: "new" } }; }
      if (query.includes("IssueBrief")) return { issueBrief: JSON.stringify({ ...brief, actual: "The fee for 100 is 1.8 today.", expected: "The fee for 100 should be 2.5." }) };
      if (query.includes("LatestTestGeneration")) return { testGenRun: saved ? null : { id: "old-run", status: "DONE", stage: null, repairAttempt: null, error: null, examples: "[]", needsInfo: "[]" } };
      throw new Error(`Unexpected query: ${query}`);
    });
    render(<TestCasePanel issueId="verified" owner issueStatus="OPEN" category="BUG_FIX" source={source} onApprovedCountChange={approvedCount} />);
    const save = await screen.findByRole("button", { name: "Save brief" });
    await waitFor(() => expect(save).toBeEnabled());
    await waitFor(() => expect(screen.getByText("Approved")).toBeInTheDocument());
    expect(approvedCount).toHaveBeenLastCalledWith(1);
    fireEvent.click(save);
    await waitFor(() => expect(screen.queryByText("Approved")).not.toBeInTheDocument());
    expect(approvedCount).toHaveBeenLastCalledWith(0);
  });

  it("starts verified generation after a brief is saved", async () => {
    show(null);
    const generate = await screen.findByRole("button", { name: "Generate with AI" });
    await waitFor(() => expect(generate).toBeEnabled());
    fireEvent.click(generate);
    await waitFor(() => expect(request).toHaveBeenCalledWith(expect.stringContaining("StartTestGeneration"), { issueId: "verified" }));
  });
});
