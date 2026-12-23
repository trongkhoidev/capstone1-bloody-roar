import React from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TestRunPanel } from "../components/issues/test-run-panel";
import { renderDetailed } from "./helpers/detailed-checks";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("../lib/graphql-client", async (original) => ({ ...await original<object>(), graphqlRequest: request }));

type Run = { id: string; kind: string; status: string; results: string | null; flags: string[]; log: string | null; createdAt: string };
let runs: Run[];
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
  request.mockImplementation(async (query: string) => {
    if (query.includes("query Runs")) return { testRuns: runs };
    if (query.includes("TestCaseTitles")) return { testCases: [{ id: "case-1", title: "Withdraw blocks re-entry" }, { id: "case-2", title: "Normal withdraw empties the balance" }] };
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
    expect(screen.getByText("1 of 2 checks passed")).toBeInTheDocument();
    expect(screen.queryByText(/case-1/)).toBeNull();
    expect(screen.queryByText(/SUBMISSION/)).toBeNull();
    expect(screen.queryByText("expected 0")).toBeNull();
    expect(screen.getByText("Switch to Detailed to see why.")).toBeInTheDocument();
  });

  it("shows the failure message and the log in the detailed view", async () => {
    runs = [run("FAILED", [{ testCaseId: "case-2", status: "failed", message: "expected 0" }])];
    await act(async () => { renderDetailed(<TestRunPanel issueId="issue" submissionId="draft" canRun />); });
    expect(await screen.findByText("expected 0")).toBeInTheDocument();
    expect(screen.getByText("View test log")).toBeInTheDocument();
    window.localStorage.clear();
  });

  it("shows partial results without unlocking the draft", async () => {
    const onPassed = vi.fn();
    const progress = JSON.stringify({ phase: "Running tests", cases: [
      { testCaseId: "case-1", status: "passed" }, { testCaseId: "case-2", status: "running" },
    ] });
    runs = [Object.assign(run("RUNNING"), { progress })];
    await show({ canRun: true, onPassed });
    expect(screen.getByRole("progressbar")).toHaveAttribute("value", "1");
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
    await screen.findByText("0 of 2 checks passed");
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
});
