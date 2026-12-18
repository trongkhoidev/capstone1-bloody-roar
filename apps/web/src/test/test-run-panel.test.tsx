import React from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TestRunPanel } from "../components/issues/test-run-panel";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("../lib/graphql-client", async (original) => ({ ...await original<object>(), graphqlRequest: request }));

type Run = { id: string; kind: string; status: string; progress?: string; results: string | null; flags: string[]; log: string | null; createdAt: string; finishedAt?: string | null };
let runs: Run[];
const baseCases = [{ id: "case-1", title: "Withdraw blocks re-entry", isApproved: true, expectBaseFail: true, testCode: "t" }, { id: "case-2", title: "Normal withdraw empties the balance", isApproved: true, expectBaseFail: false, testCode: "t" }];
let cases: typeof baseCases;
const run = (status: string, results: Array<{ testCaseId: string; status: string; message?: string }> = []): Run => ({
  id: "run", kind: "SUBMISSION", status, results: results.length ? JSON.stringify(results) : null, flags: [], log: null, createdAt: "2026-11-28T00:00:00Z",
});
const runQueries = () => request.mock.calls.filter(([query]) => String(query).includes("query Runs")).length;

async function show(props: { canRun?: boolean; onPassed?: (passed: boolean) => void } = { canRun: true }) {
  await act(async () => { render(<TestRunPanel issueId="issue" submissionId="draft" {...props} />); });
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  request.mockReset();
  cases = baseCases;
  request.mockImplementation(async (query: string) => {
    if (query.includes("query Runs")) return { testRuns: runs };
    if (query.includes("TestCaseTitles")) return { testCases: cases };
    throw new Error(`Unexpected query: ${query}`);
  });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("TestRunPanel (US-39)", () => {
  it("names each criterion by its title and states the result in plain words", async () => {
    runs = [run("FAILED", [{ testCaseId: "case-1", status: "passed" }, { testCaseId: "case-2", status: "failed", message: "expected 0" }])];
    await show();
    expect(await screen.findByText("Withdraw blocks re-entry")).toBeInTheDocument();
    expect(screen.getByText("Normal withdraw empties the balance")).toBeInTheDocument();
    expect(screen.getByText("Some checks failed")).toBeInTheDocument();
    expect(screen.getByText("1 / 2")).toBeInTheDocument();
    expect(screen.getByText("checks passed")).toBeInTheDocument();
    expect(screen.queryByText(/case-1/)).toBeNull();
    expect(screen.queryByText(/SUBMISSION/)).toBeNull();
  });

  it("shows partial results without unlocking the draft", async () => {
    const onPassed = vi.fn();
    const progress = JSON.stringify({ phase: "Running tests", cases: [
      { testCaseId: "case-1", status: "passed" }, { testCaseId: "case-2", status: "running" },
    ] });
    runs = [Object.assign(run("RUNNING"), { progress })];
    await show({ canRun: true, onPassed });
    expect(screen.getByRole("progressbar", { name: "Checks completed" })).toHaveAttribute("aria-valuenow", "1");
    expect(screen.getByText("Passed")).toBeInTheDocument();
    expect(screen.getByText("Running")).toBeInTheDocument();
    expect(onPassed).toHaveBeenLastCalledWith(false);
    expect(screen.queryByText("View test log")).toBeNull();
    runs = [run("PASSED", [{ testCaseId: "case-1", status: "passed" }, { testCaseId: "case-2", status: "passed" }])];
    await act(async () => { window.dispatchEvent(new CustomEvent("test-run:progress", { detail: "run" })); });
    expect(screen.getByText("All checks passed")).toBeInTheDocument();
    expect(onPassed).toHaveBeenLastCalledWith(true);
  });

  it("stops polling once the latest run has finished", async () => {
    runs = [run("PASSED", [{ testCaseId: "case-1", status: "passed" }])];
    await show();
    await screen.findByText("All checks passed");
    const before = runQueries();
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(runQueries()).toBe(before);
  });

  it("keeps polling while a run is queued or running, then stops", async () => {
    runs = [run("QUEUED")];
    await show();
    await screen.findByText("Waiting to start");
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
    runs = [run("RUNNING")];
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
    expect(await screen.findByText("Running checks")).toBeInTheDocument();
    runs = [run("ERROR")];
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
    expect(await screen.findByText("The checks could not run")).toBeInTheDocument();
    const after = runQueries();
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(runQueries()).toBe(after);
  });

  it("keeps polling after a network error while a run is active, then clears the error", async () => {
    runs = [run("RUNNING")];
    await show();
    await screen.findByText("Running checks");
    request.mockImplementationOnce(async () => { throw new Error("Network error"); });
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
    expect(await screen.findByText("Network error")).toBeInTheDocument();
    runs = [run("PASSED", [{ testCaseId: "case-1", status: "passed" }])];
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
    expect(await screen.findByText("All checks passed")).toBeInTheDocument();
    expect(screen.queryByText("Network error")).toBeNull();
  });

  it("lists the risky-API flags of the latest run in plain words", async () => {
    runs = [{ ...run("PASSED", [{ testCaseId: "case-1", status: "passed" }]), flags: ["FORCED_EXIT", "PROC_SELF"] }];
    await show();
    expect(await screen.findByText("Forces the process to exit")).toBeInTheDocument();
    expect(screen.getByText("Reads the process's own memory or files")).toBeInTheDocument();
  });

  it("lets the developer submit when at least half of the checks pass, and says the client will see the failures", async () => {
    const onPassed = vi.fn();
    runs = [run("FAILED", [{ testCaseId: "case-1", status: "passed" }, { testCaseId: "case-2", status: "failed", message: "expected 0" }])];
    await show({ canRun: true, onPassed });
    expect(await screen.findByText("1 check still fails. You can submit; the client will see which one.")).toBeInTheDocument();
    expect(onPassed).toHaveBeenLastCalledWith(true);
  });

  it("keeps submission closed when fewer than half of the checks pass", async () => {
    const onPassed = vi.fn();
    runs = [run("FAILED", [{ testCaseId: "case-1", status: "failed" }, { testCaseId: "case-2", status: "failed" }])];
    await show({ canRun: true, onPassed });
    await screen.findByText("0 / 2");
    expect(onPassed).toHaveBeenLastCalledWith(false);
    expect(screen.queryByText(/You can submit/)).toBeNull();
  });

  it("labels submitted work that still has failing checks", async () => {
    runs = [run("FAILED", [{ testCaseId: "case-1", status: "passed" }, { testCaseId: "case-2", status: "failed" }])];
    await show({});
    expect(await screen.findByText("Submitted with 1 failing check")).toBeInTheDocument();
    expect(screen.getByText("Normal withdraw empties the balance")).toBeInTheDocument();
  });

  it("shows no flag section when the run has no flags", async () => {
    runs = [run("PASSED", [{ testCaseId: "case-1", status: "passed" }])];
    await show();
    await screen.findByText("All checks passed");
    expect(screen.queryByText(/flagged/i)).toBeNull();
  });

  it("shows the current phase, the elapsed time and every approved test as pending while running", async () => {
    const progress = JSON.stringify({ phase: "Installing dependencies", cases: [{ testCaseId: "case-1", status: "pending" }, { testCaseId: "case-2", status: "pending" }] });
    runs = [{ ...run("RUNNING"), progress, createdAt: new Date(Date.now() - 65_000).toISOString() }];
    await show();
    expect(await screen.findByRole("status")).toHaveTextContent("Installing dependencies");
    expect(screen.getByLabelText("Elapsed time")).toHaveTextContent("1:05");
    expect(screen.getAllByText("Pending")).toHaveLength(2);
    expect(screen.getByText("Withdraw blocks re-entry")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Running/ })).toBeDisabled();
  });

  it("lists failures first, groups by kind and splits expected from actual", async () => {
    cases = [...baseCases, { id: "case-3", title: "EX-1 Zero balance", isApproved: true, expectBaseFail: true, testCode: "t" }];
    runs = [run("FAILED", [{ testCaseId: "case-1", status: "passed" }, { testCaseId: "case-3", status: "failed", message: "AssertionError: expected 3.5 to deeply equal 3\n at sum.test.ts:4" }, { testCaseId: "case-2", status: "passed" }])];
    await show();
    const bug = (await screen.findByText(/Reproduces the bug/)).parentElement!;
    const rows = within(bug).getAllByRole("listitem").filter((item) => item.dataset.status);
    expect(rows.map((row) => row.dataset.status)).toEqual(["failed", "passed"]);
    expect(rows[0]).toHaveTextContent("EX-1 Zero balance");
    expect(within(rows[0]!).getByText("3")).toHaveClass("mono");
    expect(within(rows[0]!).getByText("Expected").nextSibling).toHaveTextContent("3");
    expect(within(rows[0]!).getByText("Got").nextSibling).toHaveTextContent("3.5");
    expect(screen.getByText(/Protects working code/)).toBeInTheDocument();
  });

  it("explains a patch that does not apply and suggests the matching source path", async () => {
    runs = [{ ...run("ERROR"), log: "error: src/utils/grading.js: No such file or directory\nPaths in the patch that are not in the source:\n- src/utils/grading.js (did you mean app/utils/grading.js?)\n- src/gone.js\nPatch does not apply" }];
    await show();
    expect(await screen.findByText("Your patch does not apply to this bounty's source.")).toBeInTheDocument();
    const paths = screen.getByRole("list", { name: "Missing paths" });
    expect(within(paths).getAllByRole("listitem")[0]).toHaveTextContent("src/utils/grading.js · did you mean app/utils/grading.js?");
    expect(within(paths).getAllByRole("listitem")[1]).toHaveTextContent("src/gone.js");
  });

  it("hides dependency setup output in the log until asked", async () => {
    runs = [{ ...run("PASSED", [{ testCaseId: "case-1", status: "passed" }]), log: "Collecting pytest\nSuccessfully installed pytest-8\n[notice] A new release of pip\n.... [100%]\n4 passed in 0.2s" }];
    await show();
    fireEvent.click(await screen.findByText("Test log"));
    const pre = document.querySelector("details pre")!;
    expect(pre).toHaveTextContent("4 passed in 0.2s");
    expect(pre).not.toHaveTextContent("Collecting pytest");
    fireEvent.click(screen.getByRole("button", { name: /Show setup output \(\s*3 lines\)/ }));
    expect(pre).toHaveTextContent("Collecting pytest");
  });

  it("shows a spinner on the button while the run is starting", async () => {
    runs = [];
    let start!: () => void;
    request.mockImplementation(async (query: string) => {
      if (query.includes("query Runs")) return { testRuns: runs };
      if (query.includes("TestCaseTitles")) return { testCases: cases };
      if (query.includes("mutation RunTests")) return new Promise((resolve) => { start = () => resolve({ runSubmissionTests: run("QUEUED") }); });
      throw new Error(`Unexpected query: ${query}`);
    });
    await show();
    fireEvent.click(await screen.findByRole("button", { name: /Run tests/ }));
    expect(screen.getByRole("button", { name: /Starting/ })).toBeDisabled();
    runs = [run("QUEUED")];
    await act(async () => { start(); });
    expect(await screen.findByText("Waiting to start")).toBeInTheDocument();
  });

  it("starts the checks by itself on a fresh draft when asked to", async () => {
    runs = [];
    request.mockImplementation(async (query: string) => {
      if (query.includes("query Runs")) return { testRuns: runs };
      if (query.includes("TestCaseTitles")) return { testCases: cases };
      if (query.includes("mutation RunTests")) { runs = [run("QUEUED")]; return { runSubmissionTests: runs[0] }; }
      throw new Error(`Unexpected query: ${query}`);
    });
    await act(async () => { render(<TestRunPanel issueId="issue" submissionId="draft" canRun autoRun />); });
    expect(await screen.findByText("Waiting to start")).toBeInTheDocument();
    expect(request.mock.calls.filter(([query]) => String(query).includes("mutation RunTests"))).toHaveLength(1);
  });

  it("starts a fresh run when saved again over a finished run, but not over an active one", async () => {
    const started = () => request.mock.calls.filter(([query]) => String(query).includes("mutation RunTests")).length;
    request.mockImplementation(async (query: string) => {
      if (query.includes("query Runs")) return { testRuns: runs };
      if (query.includes("TestCaseTitles")) return { testCases: cases };
      if (query.includes("mutation RunTests")) { runs = [run("QUEUED")]; return { runSubmissionTests: runs[0] }; }
      throw new Error(`Unexpected query: ${query}`);
    });
    runs = [run("PASSED", [{ testCaseId: "case-1", status: "passed" }])];
    await act(async () => { render(<TestRunPanel issueId="issue" submissionId="draft" canRun autoRun />); });
    expect(await screen.findByText("Waiting to start")).toBeInTheDocument();
    expect(started()).toBe(1);
    cleanup();
    runs = [run("RUNNING")];
    await act(async () => { render(<TestRunPanel issueId="issue" submissionId="draft" canRun autoRun />); });
    await screen.findByText("Running checks");
    expect(started()).toBe(1);
  });

  it("splits expected from actual at the first matcher when the values contain matcher words", async () => {
    runs = [run("FAILED", [{ testCaseId: "case-1", status: "failed", message: 'AssertionError: expected "a" to deeply equal "b to be c"' }])];
    await show();
    const row = (await screen.findByText("Withdraw blocks re-entry")).closest("li")!;
    expect(within(row).getByText("Got").nextSibling).toHaveTextContent('"a"');
    expect(within(row).getByText("Expected").nextSibling).toHaveTextContent('"b to be c"');
  });
});
