import React from "react";
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { TestGenerationProgress, type TestGenRun } from "../components/issues/test-generation-progress";

const failed = (reason: string): TestGenRun => ({
  id: "run1", status: "FAILED", stage: "REPAIRING", repairAttempt: 2, needsInfo: "[]", error: "NO_VERIFIED_TESTS",
  examples: JSON.stringify([{ id: "EX-1", status: "dropped", reason }]),
});
const props = { brief: null, busy: false, canGenerate: true, onCancel() {}, onRetry() {} };

it("explains which expected values are supported when the brief value was not a literal", () => {
  render(<TestGenerationProgress run={failed("STATIC_LITERAL")} {...props} />);
  expect(screen.getByRole("alert")).toHaveTextContent("The expected value must be one concrete value: a number, a BigInt such as 1000001n, a quoted string, true, false or null, or JSON for Vitest.");
});

it("keeps the general message for other dropped reasons", () => {
  render(<TestGenerationProgress run={failed("STATIC")} {...props} />);
  expect(screen.getByRole("alert")).toHaveTextContent("AI could not produce a verified test. Clarify an example or write the test by hand.");
});
