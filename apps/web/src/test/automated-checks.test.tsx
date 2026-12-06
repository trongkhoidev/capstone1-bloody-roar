import React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { TestCasePanel } from "../components/issues/test-case-panel";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("../lib/graphql-client", async (importOriginal) => ({ ...(await importOriginal<object>()), graphqlRequest: request }));

const source = { status: "READY", framework: "VITEST", fileTree: [{ path: "src/fee.ts" }], repoUrl: null, ref: null, commitSha: null, error: null };
const call = { file: "src/fee.ts", export: "fee", args: ["100"] };
const zero = { ...call, args: ["0"] };
const issue = { description: "The checkout fee is rounded down.", imageCount: 1, skills: ["TypeScript"] };
const brief = { version: 2, kind: "BUG", description: issue.description, expectedResult: "fee(100) should return 2.5", examples: [{ id: "EX-1", kind: "bug", call, probeId: "p1", actualSource: "probe", actual: "2", expected: "2.5" }] };
const testCase = { id: "tc1", title: "EX-1 fee return value", description: "", given: "Confirmed arguments: 100", when: "Call fee in src/fee.ts", bddThen: "Returns 2.5", isEdgeCase: false, priority: "NORMAL", source: "AI", isApproved: false, testCode: "it()", testFilePath: "__bloodyroar__/ex_1.test.ts", expectBaseFail: true, baseStatus: "failed", baseFailureKind: "ASSERTION", criterionRef: "EX-1", validation: JSON.stringify({ evidence: "2", rerun: "stable" }), approvalEligible: true };
const primaries = () => screen.queryAllByRole("button").filter((button) => (button.getAttribute("class") ?? "").includes("bg-[hsl(var(--primary))]"));

function mock({ analysis = { calls: [{ ...call, expected: "2.5", quote: "should return 2.5" }, zero], images: { count: 1, status: "READ" } }, run = null as null | Record<string, unknown>, cases = [] as unknown[], stored = null as unknown } = {}) {
  request.mockImplementation(async (query: string, vars: Record<string, unknown>) => {
    if (query.includes("TaskTestCases")) return { testCases: cases };
    if (query.includes("IssueBrief")) return { issueBrief: stored ? JSON.stringify(stored) : null };
    if (query.includes("LatestTestGeneration")) return { testGenRun: run };
    if (query.includes("AnalyzeBugForTests")) return { analyzeBugForTests: JSON.stringify(analysis) };
    if (query.includes("EnqueueBugProbes")) return { enqueueBugProbes: (JSON.parse(String(vars.calls)) as typeof call[]).map((c) => ({ id: c.args[0] === "0" ? "p2" : "p1", call: JSON.stringify(c), status: "DONE", actual: c.args[0] === "0" ? "0" : "2", error: null })) };
    if (query.includes("NormalizeExpected")) return { normalizeExpected: "2.5" };
    if (query.includes("ConfirmBugBriefV2")) return { confirmBugBriefV2: { errors: [], warnings: [], briefHash: "h" } };
    if (query.includes("StartTestGeneration")) return { startTestGeneration: { id: "r", status: "QUEUED", stage: null, repairAttempt: null, error: null, examples: "[]", needsInfo: "[]" } };
    if (query.includes("UpdateTestCase")) return { updateTestCase: { ...testCase, isApproved: true } };
    throw new Error(`Unexpected query: ${query}`);
  });
  render(<TestCasePanel issueId="i" owner issueStatus="OPEN" category="BUG_FIX" source={source} issue={issue} />);
}

beforeEach(() => { request.mockReset(); });

it("asks only for the expected result, lists what AI reads and has one primary action", async () => {
  mock();
  const generate = await screen.findByRole("button", { name: "Generate tests" });
  expect(primaries()).toEqual([generate]);
  expect(generate).toBeDisabled();
  expect(screen.getByText("Write what should happen first.")).toBeVisible();
  for (const text of ["Title and description", "1 screenshot in the description", "Skills: TypeScript", "Your source code (1 file)", "Your expected result"]) expect(screen.getByText(text)).toBeVisible();
  for (const gone of ["Advanced editor", "Describe the bug", "Help me fill this in", "Steps to reproduce"]) expect(screen.queryByText(gone)).toBeNull();
  fireEvent.change(screen.getByLabelText("What should happen instead?"), { target: { value: "fee(100) should return 2.5" } });
  expect(generate).toBeEnabled();
});

it("confirms answers in a modal dialog and sends exactly what the owner chose", async () => {
  mock();
  fireEvent.change(await screen.findByLabelText("What should happen instead?"), { target: { value: "fee(100) should return 2.5" } });
  fireEvent.click(screen.getByRole("button", { name: "Generate tests" }));
  const dialog = await screen.findByRole("dialog");
  expect(dialog).toHaveAttribute("aria-modal", "true");
  expect(within(dialog).getByText("fee(100) → now returns 2")).toBeVisible();
  expect(within(dialog).getByRole("radio", { name: /2\.5.*from your expected result/ })).toBeChecked();
  expect(within(dialog).getAllByRole("radio", { name: "Other, type your own answer" })).toHaveLength(2);
  const write = within(dialog).getByRole("button", { name: "Write tests" });
  expect(primaries()).toEqual([write]);

  const second = within(dialog).getAllByRole("group")[1]!;
  fireEvent.click(within(second).getByRole("radio", { name: "Other, type your own answer" }));
  expect(write).toBeDisabled();
  expect(within(dialog).getByText("Type your answer to question 2.")).toBeVisible();
  fireEvent.change(within(second).getByLabelText("Your answer to question 2"), { target: { value: "zero point zero" } });
  fireEvent.click(within(second).getByRole("button", { name: "Check this value" }));
  expect(await within(second).findByText("We will check: 2.5")).toBeVisible();
  expect(write).toBeDisabled();
  expect(within(dialog).getByText("Confirm the value we will check for question 2.")).toBeVisible();
  fireEvent.click(within(second).getByRole("checkbox", { name: "Use this value" }));
  fireEvent.click(within(second).getByRole("radio", { name: /^Keep current result/ }));
  expect(write).toBeEnabled();
  fireEvent.click(write);

  await waitFor(() => expect(request).toHaveBeenCalledWith(expect.stringContaining("StartTestGeneration"), { issueId: "i" }));
  expect(request.mock.calls.filter(([query]) => String(query).includes("TaskTestCases")).length).toBeGreaterThan(1);
  const confirm = request.mock.calls.find(([query]) => String(query).includes("ConfirmBugBriefV2"))![1];
  expect(confirm.expectedResult).toBe("fee(100) should return 2.5");
  expect(confirm.description).toBe(issue.description);
  expect(JSON.parse(confirm.examples)).toEqual([
    { id: "EX-1", kind: "bug", call, probeId: "p1", expected: "2.5" },
    { id: "EX-2", kind: "guard", call: zero, probeId: "p2", expected: "0" },
  ]);
});

it("closes the dialog with Escape and blocks writing without a bug answer", async () => {
  mock({ analysis: { calls: [call], images: { count: 0, status: "NONE" } } });
  fireEvent.change(await screen.findByLabelText("What should happen instead?"), { target: { value: "fee should be right" } });
  fireEvent.click(screen.getByRole("button", { name: "Generate tests" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.click(within(dialog).getByRole("radio", { name: "Not sure, skip" }));
  expect(within(dialog).getByRole("button", { name: "Write tests" })).toBeDisabled();
  expect(within(dialog).getByText("Choose an expected result for at least one question.")).toBeVisible();
  fireEvent.keyDown(dialog, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(request).not.toHaveBeenCalledWith(expect.stringContaining("ConfirmBugBriefV2"), expect.anything());
});

it("offers a manual test when the code cannot be run directly", async () => {
  mock({ analysis: { calls: [], reason: "NEEDS_SETUP", images: { count: 1, status: "UNAVAILABLE" } } as never });
  fireEvent.change(await screen.findByLabelText("What should happen instead?"), { target: { value: "fee(100) should return 2.5" } });
  fireEvent.click(screen.getByRole("button", { name: "Generate tests" }));
  expect(await screen.findByText("We could not run this code directly.")).toBeVisible();
  expect(screen.getByText("Could not read the screenshot")).toBeVisible();
  expect(screen.getByRole("button", { name: "Add a test manually" })).toBeVisible();
});

it("reviews generated tests with one approve action, then shows the done state", async () => {
  mock({ run: { id: "r", status: "DONE", stage: null, repairAttempt: null, error: null, examples: "[]", needsInfo: "[]" }, cases: [testCase], stored: brief });
  const approve = await screen.findByRole("button", { name: "Approve 1 test" });
  expect(primaries()).toEqual([approve]);
  expect(screen.getByText("fee(100)")).toBeVisible();
  expect(screen.getByText("Now: 2")).toBeVisible();
  expect(screen.getByText("Expected: 2.5")).toBeVisible();
  expect(screen.getByText("Fails now")).toBeVisible();
  fireEvent.click(screen.getByRole("checkbox", { name: "EX-1 fee return value" }));
  expect(screen.getByRole("button", { name: "Approve 0 tests" })).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox", { name: "EX-1 fee return value" }));
  fireEvent.click(screen.getByRole("button", { name: "Approve 1 test" }));
  expect(await screen.findByText("1 check will run on every submission")).toBeVisible();
  expect(primaries()).toEqual([]);
});

it("reopens the dialog for the example a finished run could not verify", async () => {
  mock({ run: { id: "r", status: "NEEDS_INFO", stage: null, repairAttempt: null, error: null, examples: "[]", needsInfo: JSON.stringify([{ exampleId: "EX-1", received: "3", clientActual: "2" }]) }, stored: brief });
  fireEvent.click(await screen.findByRole("button", { name: "Answer 1 question" }));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByText("fee(100) → now returns 2")).toBeVisible();
  expect(request).toHaveBeenCalledWith(expect.stringContaining("EnqueueBugProbes"), expect.objectContaining({ fresh: true }), expect.anything());
});
