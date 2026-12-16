import React from "react";
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { TestGenerationProgress, type TestGenRun } from "../components/issues/test-generation-progress";

const failed = (reason: string): TestGenRun => ({
  id: "run1", status: "FAILED", stage: "REPAIRING", repairAttempt: 2, needsInfo: "[]", error: "NO_VERIFIED_TESTS",
  examples: JSON.stringify([{ id: "EX-1", status: "dropped", reason }]),
});
const props = { brief: null, busy: false, canRetry: true, onCancel() {}, onRetry() {} };

it("explains which expected values are supported when the brief value was not a literal", () => {
  render(<TestGenerationProgress run={failed("STATIC_LITERAL")} {...props} />);
  expect(screen.getByRole("alert")).toHaveTextContent("The expected value must be one concrete value: a number, a BigInt such as 1000001n, a quoted string, true, false or null, or JSON for Vitest.");
});

it("keeps the general message for other dropped reasons", () => {
  render(<TestGenerationProgress run={failed("STATIC")} {...props} />);
  expect(screen.getByRole("alert")).toHaveTextContent("AI could not produce a verified test. Clarify an example or write the test by hand.");
});

it("keeps the section visible when a budget left planned cases unconfirmed or not run, and says the plan failed", () => {
  const done = (examples: object[]): TestGenRun => ({ id: "run2", status: "DONE", stage: null, repairAttempt: null, needsInfo: "[]", error: null, examples: JSON.stringify(examples) });
  const { unmount } = render(<TestGenerationProgress run={done([{ id: "EX-1", status: "verified" }, { id: "SC-1", status: "unconfirmed", reason: "BUDGET" }, { id: "SC-2", status: "not_run", reason: "BUDGET" }])} {...props} />);
  expect(screen.getByRole("status")).toHaveTextContent("1 planned cases did not run and 1 ran only once");
  unmount();
  render(<TestGenerationProgress run={done([{ id: "EX-1", status: "verified" }, { id: "PLAN", status: "dropped", reason: "PLAN_FAILED" }])} {...props} />);
  expect(screen.getByRole("status")).toHaveTextContent("The coverage plan could not be created");
  expect(screen.queryByText(/No verified test for PLAN/)).not.toBeInTheDocument();
});

it("shows measured oracle blockers with an exact-example recovery action", () => {
  const run: TestGenRun = { id: "r", status: "DONE", stage: null, repairAttempt: null, error: null, examples: JSON.stringify([{ id: "SC-1", status: "needs_info", reason: "ORACLE_TYPE_CONFIRMATION" }]), needsInfo: JSON.stringify([{ exampleId: "SC-1", received: '\"0\"', clientActual: "1" }]) };
  render(<TestGenerationProgress run={run} {...props} />);
  expect(screen.getByText(/Confirm the exact result in your bug brief, then generate again/)).toBeVisible();
});

it("explains a type mismatch without internal planning terms", () => {
  const run: TestGenRun = { id: "r", status: "DONE", stage: null, repairAttempt: null, error: null, examples: JSON.stringify([{ id: "SC-1", status: "needs_info", reason: "ORACLE_TYPE_CONFIRMATION" }]), needsInfo: JSON.stringify([{ exampleId: "SC-1", received: '"0"', clientActual: "1" }]) };
  const { container } = render(<TestGenerationProgress run={run} {...props} />);
  expect(container.textContent).not.toMatch(/hypothesis|oracle|derivation|discrimination|obligation|SC case/i);
  expect(screen.getByText(/Your code returns "0", and you expect 1, which is a different type/)).toBeVisible();
});
