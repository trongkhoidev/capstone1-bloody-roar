import { ClarifyDialog, ExamplesTable, LegacyBriefDialog } from "../components/issues/automated-checks";
import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TestCasePanel } from "../components/issues/test-case-panel";
import { Toaster } from "../components/ui/toaster";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("../lib/graphql-client", async (importOriginal) => ({ ...(await importOriginal<object>()), graphqlRequest: request }));

const source = { status: "READY", framework: "VITEST", fileTree: [{ path: "src/fee.ts" }], repoUrl: null, ref: null, commitSha: null, error: null };
const call = { file: "src/fee.ts", export: "fee", args: ["100"] };
const zero = { ...call, args: ["0"] };
const issue = { description: "The checkout fee is rounded down.", imageCount: 1, skills: ["TypeScript"] };
const brief = { version: 2, kind: "BUG", description: issue.description, expectedResult: "fee(100) should return 2.5", examples: [{ id: "EX-1", kind: "bug", call, probeId: "p1", actualSource: "probe", actual: "2", expected: "2.5" }] };
const testCase = { id: "tc1", title: "EX-1 fee return value", description: "", given: "Confirmed arguments: 100", when: "Call fee in src/fee.ts", bddThen: "Returns 2.5", isEdgeCase: false, priority: "NORMAL", source: "AI", isApproved: false, testCode: "it()", testFilePath: "__bloodyroar__/ex_1.test.ts", expectBaseFail: true, baseStatus: "failed", baseFailureKind: "ASSERTION", criterionRef: "EX-1", validation: JSON.stringify({ evidence: "2", rerun: "stable" }), approvalEligible: true };
const primaries = () => screen.queryAllByRole("button").filter((button) => (button.getAttribute("class") ?? "").includes("bg-[hsl(var(--primary))]"));

function mock({ analysis = { calls: [{ ...call, expected: "2.5", quote: "should return 2.5" }, zero], images: { count: 1, status: "READ" } } as Record<string, unknown>, run = null as null | Record<string, unknown>, cases = [] as unknown[], stored = null as unknown, override = {} as Record<string, (vars: Record<string, unknown>) => unknown> } = {}) {
  request.mockImplementation(async (query: string, vars: Record<string, unknown>) => {
    const custom = Object.keys(override).find((name) => query.includes(name));
    if (custom) return override[custom]!(vars);
    if (query.includes("TaskTestCases")) return { testCases: cases };
    if (query.includes("IssueBrief")) return { issueBrief: stored ? JSON.stringify(stored) : null };
    if (query.includes("LatestTestGeneration")) return { testGenRun: run };
    if (query.includes("AnalyzeBugForTests")) return { analyzeBugForTests: JSON.stringify(analysis) };
    if (query.includes("EnqueueBugProbes")) return { enqueueBugProbes: (JSON.parse(String(vars.calls)) as typeof call[]).map((c) => ({ id: c.args[0] === "0" ? "p2" : "p1", call: JSON.stringify({ ...c, args: c.args.map((a) => String(Number(a))) }), status: "DONE", actual: c.args[0] === "0" ? "0" : "2", error: null })) };
    if (query.includes("NormalizeExpected")) return { normalizeExpected: "2.5" };
    if (query.includes("ConfirmBugBriefV2")) stored = brief;
    if (query.includes("ConfirmBugBriefV2")) return { confirmBugBriefV2: { errors: [], warnings: [], briefHash: "h" } };
    if (query.includes("StartTestGeneration")) return { startTestGeneration: { id: "r", status: "QUEUED", stage: null, repairAttempt: null, error: null, examples: "[]", needsInfo: "[]" } };
    if (query.includes("UpdateTestCase")) return { updateTestCase: { ...testCase, isApproved: true } };
    throw new Error(`Unexpected query: ${query}`);
  });
  render(<><Toaster /><TestCasePanel issueId="i" owner issueStatus="OPEN" category="BUG_FIX" source={source} issue={issue} /></>);
}
const cleanupPanel = () => cleanup();
const examples = (timeout = 1000) => screen.findByRole("heading", { name: "AI will write a test for each of these" }, { timeout }).then((heading) => heading.closest("section")!);
const write = (scope: HTMLElement = document.body) => within(scope).getByRole("button", { name: /^(Looks right, write|Read the bounty again)/ });
const generate = async (text = "fee(100) should return 2.5") => {
  fireEvent.change(await screen.findByLabelText("What should happen instead?"), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Generate tests" }));
  return examples();
};

beforeEach(() => { request.mockReset(); window.localStorage.clear(); window.sessionStorage.clear(); });
afterEach(() => { vi.restoreAllMocks(); });

it("starts from the bounty description, lists what AI reads and has one primary action", async () => {
  mock();
  const generate = await screen.findByRole("button", { name: "Generate tests" });
  expect(primaries()).toEqual([generate]);
  expect(generate).toBeEnabled();
  expect(screen.getByLabelText("What should happen instead?")).toHaveValue(issue.description);
  for (const text of ["Title and description", "1 screenshot in the description", "Skills: TypeScript", "Your source code (1 file)", "Acceptance criteria and your details"]) expect(screen.getByText(text)).toBeVisible();
  for (const gone of ["Advanced editor", "Describe the bug", "Help me fill this in", "Steps to reproduce"]) expect(screen.queryByText(gone)).toBeNull();
  fireEvent.change(screen.getByLabelText("What should happen instead?"), { target: { value: "" } });
  expect(generate).toBeDisabled();
  expect(screen.getByText("Write what should happen first.")).toBeVisible();
});

it("lists what AI will test, ticked when AI has a reason, and sends exactly what the owner kept", async () => {
  mock();
  const dialog = await generate();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(within(dialog).getByRole("checkbox", { name: "fee(100)" })).toBeChecked();
  expect(within(dialog).getByText(/From your words: “should return 2.5”/)).toBeVisible();
  expect(within(dialog).getByRole("checkbox", { name: "fee(0)" })).not.toBeChecked();
  expect(primaries()).toEqual([write(dialog)]);
  expect(write(dialog)).toHaveTextContent("Looks right, write 1 test");
  fireEvent.click(within(dialog).getByRole("checkbox", { name: "fee(0)" }));
  expect(write(dialog)).toHaveTextContent("Looks right, write 2 tests");
  fireEvent.click(write(dialog));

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

it("returns to the start and blocks writing when no result is marked wrong", async () => {
  mock({ analysis: { calls: [call], images: { count: 0, status: "NONE" } } });
  const dialog = await generate("fee should be right");
  fireEvent.click(within(dialog).getByRole("checkbox", { name: "fee(100)" }));
  expect(write(dialog)).toBeDisabled();
  expect(within(dialog).getByText("Mark at least one result as wrong: use Edit to set the right result.")).toBeVisible();
  fireEvent.click(within(dialog).getByRole("button", { name: "Start over" }));
  await waitFor(() => expect(screen.queryByRole("heading", { name: "AI will write a test for each of these" })).toBeNull());
  expect(request).not.toHaveBeenCalledWith(expect.stringContaining("ConfirmBugBriefV2"), expect.anything());
});

it("explains why the code could not run, names the files AI read and offers one next action", async () => {
  mock({ analysis: { calls: [], reason: "NEEDS_SETUP", files: ["src/fee.ts"], images: { count: 1, status: "UNAVAILABLE" } } as never });
  fireEvent.change(await screen.findByLabelText("What should happen instead?"), { target: { value: "fee(100) should return 2.5" } });
  fireEvent.click(screen.getByRole("button", { name: "Generate tests" }));
  expect(await screen.findByRole("heading", { name: "AI could not run your code directly" })).toBeVisible();
  expect(screen.getByText(/needs objects or several steps set up first/)).toBeVisible();
  expect(screen.getByText("Could not read the screenshot")).toBeVisible();
  expect(screen.getByText("src/fee.ts")).toBeVisible();
  const write = screen.getByRole("button", { name: "Let AI write the tests" });
  expect(primaries()).toEqual([write]);
  expect(screen.getByRole("button", { name: "Add a test manually" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Generate tests" })).toBeDisabled();
  expect(screen.getByText("Add details to the expected result to try again.")).toBeVisible();
  fireEvent.change(screen.getByLabelText("What should happen instead?"), { target: { value: "fee(100) should return 2.5 for a 100 USDC order" } });
  expect(screen.getByRole("button", { name: "Generate tests" })).toBeEnabled();
});

it("reviews generated tests with one approve action, then shows the done state", async () => {
  mock({ run: { id: "r", status: "DONE", stage: null, repairAttempt: null, error: null, examples: "[]", needsInfo: "[]" }, cases: [testCase], stored: brief });
  const approve = await screen.findByRole("button", { name: "Approve 1 test" });
  expect(primaries()).toEqual([approve]);
  expect(screen.getByText("fee(100)")).toBeVisible();
  expect(screen.getByText("Now: 2")).toBeVisible();
  expect(screen.getByText("Expected: 2.5")).toBeVisible();
  expect(screen.getByText("Reproduces the bug")).toBeVisible();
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
  const dialog = await examples();
  expect(within(dialog).getByText("fee(100)")).toBeVisible();
  expect(request).toHaveBeenCalledWith(expect.stringContaining("EnqueueBugProbes"), expect.objectContaining({ fresh: true }), expect.anything());
});

it("keeps the suggestion for a call the server normalised and explains a failed start", async () => {
  mock({ analysis: { calls: [{ ...call, args: ["100.0"], expected: "2.5", quote: "should return 2.5" }], images: { count: 0, status: "NONE" } }, override: { StartTestGeneration: () => { throw new Error("Daily limit reached (5 per issue)"); } } });
  const dialog = await generate();
  expect(within(dialog).getByRole("checkbox", { name: "fee(100)" })).toBeChecked();
  expect(within(dialog).getByText("2.5")).toBeVisible();
  fireEvent.click(write(dialog));
  expect(await screen.findByText("Daily limit reached (5 per issue)")).toBeVisible();
  const confirm = request.mock.calls.find(([query]) => String(query).includes("ConfirmBugBriefV2"))![1];
  expect(JSON.parse(confirm.examples)).toEqual([{ id: "EX-1", kind: "bug", call, probeId: "p1", expected: "2.5" }]);
});

it("stops waiting when the test runner never picks up the call", async () => {
  const queued = (vars: Record<string, unknown>) => (JSON.parse(String(vars.calls ?? "[]")) as typeof call[]).map(() => ({ id: "p1", call: JSON.stringify(call), status: "QUEUED", actual: null, error: null }));
  mock({ override: { EnqueueBugProbes: (vars) => ({ enqueueBugProbes: queued(vars) }), BugProbes: () => {
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 301_000);
    return { bugProbes: [{ id: "p1", call: JSON.stringify(call), status: "QUEUED", actual: null, error: null }] };
  } } });
  fireEvent.change(await screen.findByLabelText("What should happen instead?"), { target: { value: "fee(100) should return 2.5" } });
  fireEvent.click(screen.getByRole("button", { name: "Generate tests" }));
  expect(await screen.findByText("The test runner did not answer. Try again in a few minutes.", {}, { timeout: 4000 })).toBeVisible();
});

it("re-reads the bounty without the screenshot when the owner explains it, without answering the other questions", async () => {
  mock({ analysis: { calls: [call], images: { count: 1, status: "READ" }, imageQuestion: "Your screenshot shows a fee of 2. Same bug?" } });
  const dialog = await generate("x".repeat(2000));
  const image = within(dialog).getAllByRole("group")[0]!;
  fireEvent.click(within(image).getByRole("radio", { name: "Something else" }));
  fireEvent.change(within(image).getByLabelText("Your answer about the screenshot"), { target: { value: "It shows another ticket" } });
  expect(write(dialog)).toBeEnabled();
  fireEvent.click(write(dialog));
  await waitFor(() => expect(request.mock.calls.filter(([query]) => String(query).includes("AnalyzeBugForTests"))).toHaveLength(2));
  const vars = request.mock.calls.filter(([query]) => String(query).includes("AnalyzeBugForTests"))[1]![1];
  expect(vars.ignoreImages).toBe(true);
  expect(vars.expectedResult).toBe("x".repeat(2000));
  expect(JSON.parse(vars.answers)).toContainEqual({ question: "What does the screenshot show?", answer: "It shows another ticket" });
});

it("ignores a checked value once the owner has changed the answer", async () => {
  let resolve = (_value: unknown) => undefined as unknown;
  mock({ analysis: { calls: [call], images: { count: 0, status: "NONE" } }, override: { NormalizeExpected: () => new Promise((done) => { resolve = done; }) } });
  const dialog = await generate();
  fireEvent.click(within(dialog).getByRole("button", { name: "Edit fee(100)" }));
  const input = within(dialog).getByLabelText("Right result for fee(100)");
  fireEvent.change(input, { target: { value: "two" } });
  fireEvent.blur(input);
  fireEvent.change(input, { target: { value: "three" } });
  await act(async () => { resolve({ normalizeExpected: "2" }); });
  expect(write(dialog)).toBeDisabled();
  expect(within(dialog).getByRole("button", { name: "Check value" })).toBeEnabled();
});

it("rebuilds the brief from the kept examples and the re-measured one in recovery", async () => {
  const guard = { id: "EX-1", kind: "guard", call: zero, probeId: "p2", actualSource: "probe", actual: "0", expected: "0" };
  const recovering = { ...brief, examples: [guard, { ...brief.examples[0]!, id: "EX-2" }] };
  mock({ run: { id: "r", status: "NEEDS_INFO", stage: null, repairAttempt: null, error: null, examples: "[]", needsInfo: JSON.stringify([{ exampleId: "EX-2", received: "3", clientActual: "2" }]) }, stored: recovering });
  fireEvent.click(await screen.findByRole("button", { name: "Answer 1 question" }));
  const dialog = await examples();
  expect(within(dialog).getByRole("checkbox", { name: "fee(100)" })).toBeChecked();
  expect(within(dialog).getByText("From your words: your earlier answer")).toBeVisible();
  fireEvent.click(write(dialog));
  await waitFor(() => expect(request).toHaveBeenCalledWith(expect.stringContaining("ConfirmBugBriefV2"), expect.anything(), expect.anything()));
  const confirm = request.mock.calls.find(([query]) => String(query).includes("ConfirmBugBriefV2"))![1];
  expect(JSON.parse(confirm.examples)).toEqual([
    { id: "EX-1", kind: "guard", call: zero, probeId: "p2", expected: "0" },
    { id: "EX-2", kind: "bug", call, probeId: "p1", expected: "2.5" },
  ]);
  expect(confirm.expectedResult).toBe(brief.expectedResult);
});

it("keeps the dialog and the answers when the server refuses them", async () => {
  mock({ override: { ConfirmBugBriefV2: () => ({ confirmBugBriefV2: { errors: ["EX-1 needs a different value"], warnings: [], briefHash: null } }) } });
  const dialog = await generate();
  fireEvent.click(within(dialog).getByRole("checkbox", { name: "fee(0)" }));
  fireEvent.click(write(dialog));
  expect(await within(dialog).findByText("EX-1 needs a different value")).toBeVisible();
  expect(within(dialog).getByRole("checkbox", { name: "fee(0)" })).toBeChecked();
  expect(request).not.toHaveBeenCalledWith(expect.stringContaining("StartTestGeneration"), expect.anything());
});

it("returns to the form on Cancel and when no call could be measured", async () => {
  mock({ override: { AnalyzeBugForTests: () => new Promise(() => undefined) } });
  fireEvent.change(await screen.findByLabelText("What should happen instead?"), { target: { value: "fee(100) should return 2.5" } });
  fireEvent.click(screen.getByRole("button", { name: "Generate tests" }));
  fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
  expect(await screen.findByRole("button", { name: "Generate tests" })).toBeEnabled();
  expect(screen.getByLabelText("What should happen instead?")).toHaveValue("fee(100) should return 2.5");
});

it("lists each check that could not run when every probe fails", async () => {
  mock({ override: { EnqueueBugProbes: () => ({ enqueueBugProbes: [{ id: "p1", call: JSON.stringify(call), status: "ERROR", actual: null, error: "TypeError" }, { id: "p2", call: JSON.stringify(zero), status: "ERROR", actual: null, error: "TypeError" }] }) } });
  fireEvent.change(await screen.findByLabelText("What should happen instead?"), { target: { value: "fee(100) should return 2.5" } });
  fireEvent.click(screen.getByRole("button", { name: "Generate tests" }));
  expect(await screen.findByRole("heading", { name: "AI's checks could not run on your code" })).toBeVisible();
  expect(screen.getByText("fee(100)")).toBeVisible();
  expect(screen.getByText("fee(0)")).toBeVisible();
  expect(screen.getAllByText(/could not run/)).not.toHaveLength(0);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(request.mock.calls.filter(([query]) => String(query).includes("AnalyzeBugForTests"))).toHaveLength(1);
});

it("re-reads without screenshots when the owner says to ignore them and asks once per measured call", async () => {
  mock({ analysis: { calls: [call, { ...call, args: ["100.0"] }], images: { count: 1, status: "READ" }, imageQuestion: "Same bug?" } });
  const dialog = await generate();
  expect(within(dialog).getAllByRole("checkbox")).toHaveLength(1);
  fireEvent.click(within(dialog).getByRole("radio", { name: "No, ignore the screenshot" }));
  fireEvent.click(write(dialog));
  await waitFor(() => expect(request.mock.calls.filter(([query]) => String(query).includes("AnalyzeBugForTests"))).toHaveLength(2));
  expect(request.mock.calls.filter(([query]) => String(query).includes("AnalyzeBugForTests"))[1]![1]).toMatchObject({ expectedResult: "fee(100) should return 2.5", ignoreImages: true });
});

it("keeps ignoring the screenshot through a clarification round", async () => {
  const replies = [
    { session: "s1", calls: [call], images: { count: 1, status: "READ" }, imageQuestion: "Same bug?" },
    { session: "s1", calls: [], questions: [{ id: "Q1", text: "What amount shows the bug?" }], images: { count: 0, status: "IGNORED" } },
    { session: "s1", calls: [{ ...call, expected: "2.5" }], images: { count: 0, status: "IGNORED" } },
  ];
  mock({ override: { AnalyzeBugForTests: () => ({ analyzeBugForTests: JSON.stringify(replies.shift()) }) } });
  const dialog = await generate();
  fireEvent.click(within(dialog).getByRole("radio", { name: "No, ignore the screenshot" }));
  fireEvent.click(write(dialog));
  const clarify = await screen.findByRole("dialog", { name: "AI needs one more detail" });
  fireEvent.change(within(clarify).getByLabelText("Your answer to question 1"), { target: { value: "100 USDC" } });
  fireEvent.click(within(clarify).getByRole("button", { name: "Continue" }));
  await examples();
  expect(analyses()).toHaveLength(3);
  expect(analyses()[1]).toMatchObject({ ignoreImages: true });
  expect(analyses()[2]).toMatchObject({ ignoreImages: true, session: "s1" });
});

it("keeps waiting past three minutes while the runner works through the calls one by one", async () => {
  const start = Date.now();
  let reads = 0;
  const probes = (done: number) => [call, zero].map((c, i) => ({ id: `p${i + 1}`, call: JSON.stringify(c), status: i < done ? "DONE" : "RUNNING", actual: i < done ? "2" : null, error: null }));
  mock({ override: { EnqueueBugProbes: () => ({ enqueueBugProbes: probes(0) }), BugProbes: () => {
    reads += 1;
    vi.spyOn(Date, "now").mockReturnValue(start + reads * 200_000);
    return { bugProbes: probes(reads) };
  } } });
  fireEvent.change(await screen.findByLabelText("What should happen instead?"), { target: { value: "fee(100) should return 2.5" } });
  fireEvent.click(screen.getByRole("button", { name: "Generate tests" }));
  expect(await examples(6000)).toBeVisible();
}, 10_000);

const analyses = () => request.mock.calls.filter(([query]) => String(query).includes("AnalyzeBugForTests")).map(([, vars]) => vars as Record<string, unknown>);
const scenario = { title: "Rebuild after a duplicate event", imports: [{ file: "src/fee.ts", names: ["fee"] }], body: "return fee(100);" };

it("asks the owner what AI is missing, then analyzes again with the answers in the same session", async () => {
  const replies = [
    { session: "s1", round: 0, calls: [], reason: "NEEDS_INFO", questions: [{ id: "Q1", text: "Which function holds the bug?", options: ["fee in src/fee.ts", "total in src/cart.ts"] }, { id: "Q2", text: "What amount shows the bug?" }], files: ["src/fee.ts"], images: { count: 0, status: "NONE" } },
    { session: "s1", round: 1, calls: [{ ...call, expected: "2.5", quote: "2.5" }], files: ["src/fee.ts"], images: { count: 0, status: "NONE" } },
  ];
  mock({ override: { AnalyzeBugForTests: () => ({ analyzeBugForTests: JSON.stringify(replies.shift()) }) } });
  fireEvent.change(await screen.findByLabelText("What should happen instead?"), { target: { value: "The fee should be right" } });
  fireEvent.click(screen.getByRole("button", { name: "Generate tests" }));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByRole("heading", { name: "AI needs 2 more details" })).toBeVisible();
  const next = within(dialog).getByRole("button", { name: "Continue" });
  expect(next).toBeDisabled();
  expect(within(dialog).getByText("Answer question 1.")).toBeVisible();
  fireEvent.click(within(dialog).getByRole("radio", { name: "fee in src/fee.ts" }));
  fireEvent.change(within(dialog).getByLabelText("Your answer to question 2"), { target: { value: "An order of 100 USDC" } });
  fireEvent.click(next);
  const confirm = await examples();
  expect(within(confirm).getByText("fee(100)")).toBeVisible();
  const [first, second] = analyses();
  expect(first).toMatchObject({ session: null, answers: null });
  expect(second).toMatchObject({ session: "s1", expectedResult: "The fee should be right" });
  expect(JSON.parse(String(second!.answers))).toEqual([
    { question: "Which function holds the bug?", answer: "fee in src/fee.ts" },
    { question: "What amount shows the bug?", answer: "An order of 100 USDC" },
  ]);
});

it("runs a scenario, lets AI fix it once when it fails, and shows the scenario in the questions", async () => {
  const fixed = { ...scenario, body: "return fee(100) ;" };
  const replies = [
    { session: "s1", calls: [scenario], files: ["src/fee.ts"], images: { count: 0, status: "NONE" } },
    { session: "s1", calls: [{ ...fixed, expected: "2.5", quote: "2.5", criterion: 2 }], files: ["src/fee.ts"], images: { count: 0, status: "NONE" } },
  ];
  mock({ override: {
    AnalyzeBugForTests: () => ({ analyzeBugForTests: JSON.stringify(replies.shift()) }),
    EnqueueBugProbes: (vars) => {
      const [target] = JSON.parse(String(vars.calls)) as typeof scenario[];
      return { enqueueBugProbes: [target!.body === scenario.body
        ? { id: "s-bad", call: JSON.stringify(target), status: "FAILED", actual: null, error: "SCENARIO_FAILED: ReferenceError: store is not defined" }
        : { id: "s-ok", call: JSON.stringify(target), status: "DONE", actual: "2", error: null }] };
    },
  } });
  const dialog = await generate("fee should be 2.5");
  expect(within(dialog).getByText("Rebuild after a duplicate event")).toBeVisible();
  const second = analyses()[1]!;
  expect(second.session).toBe("s1");
  expect(JSON.parse(String(second.attempts))).toEqual([{ label: "Rebuild after a duplicate event", error: "failed to run (ReferenceError: store is not defined)" }]);
  expect(request.mock.calls.filter(([query]) => String(query).includes("EnqueueBugProbes")).map(([, vars]) => vars.session)).toEqual(["s1", "s1"]);
  fireEvent.click(write(dialog));
  await waitFor(() => expect(request).toHaveBeenCalledWith(expect.stringContaining("ConfirmBugBriefV2"), expect.anything(), expect.anything()));
  const confirm = request.mock.calls.find(([query]) => String(query).includes("ConfirmBugBriefV2"))![1];
  expect(JSON.parse(confirm.examples)).toEqual([{ id: "EX-1", kind: "bug", call: fixed, probeId: "s-ok", expected: "2.5", criterion: 2 }]);
});

it("retries failed measurements from a saved list and keeps the selected case", async () => {
  let retry = false;
  const enqueue = vi.fn((vars: Record<string, unknown>) => ({
    enqueueBugProbes: (JSON.parse(String(vars.calls)) as typeof call[]).map(target => {
      const failed = target.args[0] === "100" && !retry;
      return { id: target.args[0], call: JSON.stringify(target), status: failed ? "FAILED" : "DONE", actual: failed ? null : "0", error: failed ? "EXCEPTION: measurement" : null };
    }),
  }));
  mock({ override: { EnqueueBugProbes: enqueue } });
  const dialog = await generate();
  fireEvent.click(within(dialog).getByRole("checkbox", { name: "fee(0)" }));
  cleanupPanel();
  retry = true;
  mock({ override: { EnqueueBugProbes: enqueue } });
  fireEvent.click(await screen.findByRole("button", { name: "Retry failed checks" }));
  expect(await screen.findByRole("checkbox", { name: "fee(100)" })).toBeChecked();
  expect(screen.getByRole("checkbox", { name: "fee(0)" })).toBeChecked();
  expect(write()).toBeEnabled();
  expect(screen.queryByText(/We could not run some checks/)).toBeNull();
  expect(JSON.parse(String(enqueue.mock.lastCall?.[0].calls))).toEqual([call]);
  expect(analyses()).toHaveLength(1);
});

it("stops after one automatic fix and lists why each scenario failed", async () => {
  mock({ override: {
    AnalyzeBugForTests: () => ({ analyzeBugForTests: JSON.stringify({ session: "s1", calls: [scenario], files: ["src/fee.ts"], images: { count: 0, status: "NONE" } }) }),
    EnqueueBugProbes: (vars) => ({ enqueueBugProbes: [{ id: "s-bad", call: String(vars.calls).slice(1, -1), status: "FAILED", actual: null, error: "EXCEPTION" }] }),
  } });
  fireEvent.change(await screen.findByLabelText("What should happen instead?"), { target: { value: "fee should be 2.5" } });
  fireEvent.click(screen.getByRole("button", { name: "Generate tests" }));
  expect(await screen.findByRole("heading", { name: "AI's checks could not run on your code" })).toBeVisible();
  expect(screen.getByText("threw an error")).toBeVisible();
  expect(analyses()).toHaveLength(2);
});

it("resumes measuring after a reload mid-run without asking AI to read the bounty again", async () => {
  window.localStorage.setItem("br:testgen:i", JSON.stringify({ expected: "fee(100) should return 2.5", answers: [], session: "s1", analysis: { session: "s1", calls: [{ ...call, expected: "2.5", quote: "should return 2.5" }, zero], images: { count: 1, status: "READ" } } }));
  mock();
  await examples();
  expect(request.mock.calls.some(([query]) => String(query).includes("EnqueueBugProbes"))).toBe(true);
  expect(request.mock.calls.some(([query]) => String(query).includes("AnalyzeBugForTests"))).toBe(false);
});

it("keeps the result after a reload and tells the side panel what to do next", async () => {
  const hints: Array<string | null> = [];
  mock({ analysis: { session: "s1", calls: [], reason: "NEEDS_INFO", files: ["src/fee.ts"], images: { count: 0, status: "NONE" } } });
  cleanupPanel();
  const view = render(<TestCasePanel issueId="i" owner issueStatus="OPEN" category="BUG_FIX" source={source} issue={issue} onNextStep={(text) => hints.push(text)} />);
  fireEvent.change(await screen.findByLabelText("What should happen instead?"), { target: { value: "fee should be right" } });
  fireEvent.click(screen.getByRole("button", { name: "Generate tests" }));
  expect(await screen.findByRole("heading", { name: "More reproduction details are needed" })).toBeVisible();
  expect(hints).toContain("AI is reading your bounty and code. Keep this page open.");
  expect(hints.at(-1)).toBe("AI could not run your code directly. Let AI write the tests, or add one manually.");
  view.unmount();
  render(<TestCasePanel issueId="i" owner issueStatus="OPEN" category="BUG_FIX" source={source} issue={issue} />);
  expect(await screen.findByRole("heading", { name: "More reproduction details are needed" })).toBeVisible();
  expect(screen.getByLabelText("What should happen instead?")).toHaveValue("fee should be right");
  expect(screen.getByRole("button", { name: "Generate tests" })).toBeDisabled();
});

it("keeps the session after a reload so the next step is not charged to the AI quota", async () => {
  const draft = { actual: "The fee is rounded down to a whole number.", expected: "The fee keeps its decimals, 2.5 for 100.", steps: ["Call fee with 100"], examples: [], focusFiles: ["src/fee.ts"], files: ["src/fee.ts"] };
  mock({ analysis: { session: "s1", calls: [], reason: "NEEDS_SETUP", files: ["src/fee.ts"], images: { count: 0, status: "NONE" } }, override: { DraftBugBrief: () => ({ draftBugBrief: JSON.stringify(draft) }) } });
  fireEvent.change(await screen.findByLabelText("What should happen instead?"), { target: { value: "fee should be right" } });
  fireEvent.click(screen.getByRole("button", { name: "Generate tests" }));
  expect(await screen.findByRole("heading", { name: "AI could not run your code directly" })).toBeVisible();
  cleanupPanel();
  render(<TestCasePanel issueId="i" owner issueStatus="OPEN" category="BUG_FIX" source={source} issue={issue} />);
  fireEvent.click(await screen.findByRole("button", { name: "Let AI write the tests" }));
  await screen.findByRole("dialog", { name: "Check the brief before AI writes tests" });
  expect(request).toHaveBeenCalledWith(expect.stringContaining("DraftBugBrief"), expect.objectContaining({ session: "s1" }), expect.anything());
});

it("lists why the server rejected every check, in its own words", async () => {
  const error = 'an argument is not a source literal; quote strings as "..."';
  mock({ analysis: { session: "s1", calls: [], reason: "PROBES_REJECTED", failures: [{ label: "fee(2027-02-01)", error }], files: ["src/fee.ts"], images: { count: 0, status: "NONE" } } });
  fireEvent.change(await screen.findByLabelText("What should happen instead?"), { target: { value: "fee should be right" } });
  fireEvent.click(screen.getByRole("button", { name: "Generate tests" }));
  expect(await screen.findByRole("heading", { name: "AI's checks did not follow the rules for your code" })).toBeVisible();
  expect(screen.getByText("fee(2027-02-01)")).toBeVisible();
  expect(screen.getByText(error)).toBeVisible();
  expect(screen.getByRole("button", { name: "Generate tests" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "Let AI write the tests" })).toBeVisible();
});

it("lists every argument of the call", async () => {
  const typed = { file: "src/fee.ts", export: "fee", args: ["1.5", "\"abc\"", "true", "null", "10n", "[1]", "{\"a\":1}"] };
  mock({ analysis: { session: "s1", calls: [typed], images: { count: 0, status: "NONE" } }, override: { EnqueueBugProbes: () => ({ enqueueBugProbes: [{ id: "p9", call: JSON.stringify(typed), status: "DONE", actual: "2", error: null }] }) } });
  const dialog = await generate("fee should be right");
  expect(within(dialog).getByText('Input: 1.5, "abc", true, null, 10n, [1], {"a":1}')).toBeVisible();
});

it("lets AI write the tests from a drafted brief once the owner adds the current results", async () => {
  const draft = { actual: "The fee is rounded down to a whole number.", expected: "The fee keeps its decimals, 2.5 for 100.", steps: ["Call fee with 100"], examples: [{ id: "EX-1", input: "fee(100)", expected: "2.5", actual: "", criterion: 1 }], focusFiles: ["src/fee.ts"], files: ["src/fee.ts"] };
  mock({ analysis: { session: "s1", calls: [], reason: "NEEDS_SETUP", files: ["src/fee.ts"], images: { count: 0, status: "NONE" } }, override: {
    DraftBugBrief: () => ({ draftBugBrief: JSON.stringify(draft) }),
    SaveIssueBrief: () => ({ saveIssueBrief: { errors: [], warnings: [], briefHash: "h1" } }),
  } });
  fireEvent.change(await screen.findByLabelText("What should happen instead?"), { target: { value: "fee(100) should return 2.5" } });
  fireEvent.click(screen.getByRole("button", { name: "Generate tests" }));
  fireEvent.click(await screen.findByRole("button", { name: "Let AI write the tests" }));
  const dialog = await screen.findByRole("dialog", { name: "Check the brief before AI writes tests" });
  expect(request).toHaveBeenCalledWith(expect.stringContaining("DraftBugBrief"), { issueId: "i", expectedResult: "fee(100) should return 2.5", answers: null, session: "s1" }, expect.anything());
  const write = within(dialog).getByRole("button", { name: "Write tests" });
  expect(write).toBeDisabled();
  expect(within(dialog).getByText("Add what your code returns now for example 1.")).toBeVisible();
  fireEvent.change(within(dialog).getByLabelText("Your code returns now"), { target: { value: "2" } });
  fireEvent.click(write);
  await waitFor(() => expect(request).toHaveBeenCalledWith(expect.stringContaining("StartTestGeneration"), { issueId: "i" }));
  const saved = request.mock.calls.find(([query]) => String(query).includes("SaveIssueBrief"))![1];
  expect(JSON.parse(saved.brief)).toEqual({ kind: "BUG", actual: draft.actual, expected: draft.expected, steps: draft.steps, focusFiles: ["src/fee.ts"], examples: [{ id: "EX-1", input: "fee(100)", expected: "2.5", actual: "2", criterion: 1 }] });
});

it("offers to fix the current results when a run cannot reproduce the ones in a written brief", async () => {
  const legacy = { kind: "BUG", actual: "The fee is rounded down to a whole number.", expected: "The fee keeps its decimals, 2.5 for 100.", steps: ["Call fee with 100"], examples: [{ id: "EX-1", input: "fee(100)", expected: "2.5", actual: "3" }], focusFiles: ["src/fee.ts"] };
  mock({ stored: legacy, run: { id: "r", status: "NEEDS_INFO", stage: null, repairAttempt: null, error: null, examples: "[]", needsInfo: JSON.stringify([{ exampleId: "EX-1", received: "2", clientActual: "3" }]) } });
  expect(await screen.findByText("EX-1: your code returns 2, the brief says 3")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Fix current results" }));
  const dialog = await screen.findByRole("dialog", { name: "Check the brief before AI writes tests" });
  expect(within(dialog).getByLabelText("Your code returns now")).toHaveValue("2");
});

it("folds the acceptance criteria table once every requirement has a test", async () => {
  const described = { ...issue, description: "Fee bug.\n\n### Acceptance criteria\n\n- fee(100) returns 2.5" };
  const covered = { ...brief, examples: [{ ...brief.examples[0]!, criterion: 1 }] };
  mock({ run: { id: "r", status: "DONE", stage: null, repairAttempt: null, error: null, examples: "[]", needsInfo: "[]" }, cases: [{ ...testCase, isApproved: true }], stored: covered });
  cleanupPanel();
  render(<TestCasePanel issueId="i" owner issueStatus="OPEN" category="BUG_FIX" source={source} issue={described} />);
  const table = await screen.findByRole("region", { name: "Acceptance criteria" });
  expect(within(table).getByText("1/1 covered")).toBeVisible();
  expect(within(table).getByText("Every requirement has a test")).toBeVisible();
  expect(within(table).getByText("fee(100) returns 2.5")).not.toBeVisible();
});

it("shows which acceptance criteria have a test and adds tests for one that has none", async () => {
  const described = { ...issue, description: "Fee bug.\n\n### Acceptance criteria\n\n- fee(100) returns 2.5\n- fee(0) returns 0" };
  const covered = { ...brief, examples: [{ ...brief.examples[0]!, criterion: 1 }] };
  const approved = { ...testCase, isApproved: true };
  mock({ run: { id: "r", status: "DONE", stage: null, repairAttempt: null, error: null, examples: "[]", needsInfo: "[]" }, cases: [approved], stored: covered,
    analysis: { session: "s2", calls: [{ ...zero, expected: "0", quote: "fee(0) returns 0", criterion: 2 }], images: { count: 0, status: "NONE" } } });
  cleanupPanel();
  render(<TestCasePanel issueId="i" owner issueStatus="OPEN" category="BUG_FIX" source={source} issue={described} />);
  const table = await screen.findByRole("region", { name: "Acceptance criteria" });
  const rows = within(table).getAllByRole("listitem");
  expect(within(table).getByText("1/2 covered")).toBeVisible();
  expect(within(rows[0]!).getByLabelText("Has a test")).toBeInTheDocument();
  expect(within(rows[0]!).getByText("EX-1")).toBeVisible();
  expect(within(rows[1]!).getByLabelText("No test yet")).toBeInTheDocument();
  fireEvent.click(within(rows[1]!).getByRole("button", { name: "Add tests" }));
  expect(await screen.findByText(/Adding tests for requirement 2/)).toBeVisible();
  expect(screen.getByLabelText("What should happen instead?")).toHaveValue("Requirement 2: fee(0) returns 0");
  fireEvent.click(screen.getByRole("button", { name: "Generate tests" }));
  const dialog = await examples();
  expect(analyses()[0]).toMatchObject({ criterion: 2 });
  fireEvent.click(write(dialog));
  await waitFor(() => expect(request).toHaveBeenCalledWith(expect.stringContaining("ConfirmBugBriefV2"), expect.anything(), expect.anything()));
  const confirm = request.mock.calls.find(([query]) => String(query).includes("ConfirmBugBriefV2"))![1];
  expect(confirm.expectedResult).toBe(brief.expectedResult);
  expect(JSON.parse(confirm.examples)).toEqual([
    { id: "EX-1", kind: "bug", call, probeId: "p1", expected: "2.5", criterion: 1 },
    { id: "EX-2", kind: "guard", call: zero, probeId: "p2", expected: "0", criterion: 2 },
  ]);
});

it("shows how long AI has been running and which files it reads", async () => {
  let finish = (_value: unknown) => undefined as unknown;
  mock({ override: { AnalyzeBugForTests: () => new Promise((done) => { finish = done; }) } });
  fireEvent.change(await screen.findByLabelText("What should happen instead?"), { target: { value: "fee(100) should return 2.5" } });
  fireEvent.click(screen.getByRole("button", { name: "Generate tests" }));
  expect(await screen.findByRole("heading", { name: "AI is reading your bounty and code" })).toBeVisible();
  expect(screen.getByText(/Running for/)).toHaveTextContent(/Running for \d+s/);
  expect(screen.getAllByLabelText("Working")).toHaveLength(1);
  await act(async () => { finish({ analyzeBugForTests: JSON.stringify({ session: "s", calls: [], reason: "NEEDS_SETUP", files: ["src/fee.ts"], images: { count: 0, status: "NONE" } }) }); });
  expect(await screen.findByText("src/fee.ts")).toBeVisible();
});

it("keeps rejected probes visible beside successful measurements", async () => {
  mock({ analysis: { calls: [{ ...call, expected: "2.5" }], failures: [{ label: "dtype probe", error: "unsupported import; dtype criterion remains unmeasured" }], images: { count: 0, status: "NONE" } } });
  const dialog = await generate();
  expect(within(dialog).getByText("dtype probe")).toHaveClass("mono");
  expect(within(dialog).getAllByText(/could not run/).length).toBeGreaterThan(0);
});

it("explains failed checks without showing probe codes", () => {
  render(<ExamplesTable questions={[]} failures={[{ label: "fee(1)", error: "IMPORT_ERROR" }]} busy={false} error="" onClose={() => undefined} onSubmit={() => undefined} normalize={async () => ""} />);
  const dialog = screen.getByRole("region", { name: "AI will write a test for each of these" });
  expect(within(dialog).queryByText("IMPORT_ERROR")).toBeNull();
  expect(within(dialog).getByText(/needs a missing dependency or import fixed/)).toBeVisible();
  expect(within(dialog).getByText("fee(1)")).toHaveClass("mono");
});

it("keeps edits in the legacy brief when Escape is pressed", () => {
  const close = vi.fn();
  render(<LegacyBriefDialog draft={{ actual: "Current result", expected: "Expected result", steps: [], examples: [], focusFiles: [], files: [] }} busy={false} error="" onClose={close} onSubmit={() => undefined} />);
  const dialog = screen.getByRole("dialog", { name: "Check the brief before AI writes tests" });
  expect(dialog).toHaveAttribute("data-state", "open");
  fireEvent.change(within(dialog).getByLabelText("What happens now"), { target: { value: "An edited current result" } });
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(close).not.toHaveBeenCalled();
  expect(screen.getByRole("dialog")).toBeVisible();
});

it("hides a server error in the legacy brief once the user edits it", () => {
  const draft = { actual: "Current result", expected: "Expected result", steps: [], examples: [{ id: "EX-1", input: "a 30 second clip", expected: "thirty two", actual: "None" }], focusFiles: [], files: [] };
  const { rerender } = render(<LegacyBriefDialog draft={draft} busy={false} error="EX-1: Correct result must be a code value" onClose={() => undefined} onSubmit={() => undefined} />);
  expect(screen.getByRole("alert")).toHaveTextContent("EX-1: Correct result must be a code value");
  fireEvent.change(screen.getByLabelText("Correct result"), { target: { value: "32" } });
  expect(screen.queryByRole("alert")).toBeNull();
  rerender(<LegacyBriefDialog draft={draft} busy={false} error="EX-1: Your code returns now must be a code value" onClose={() => undefined} onSubmit={() => undefined} />);
  expect(screen.getByRole("alert")).toHaveTextContent("Your code returns now");
});

it("closes an untouched legacy brief with Escape", () => {
  const close = vi.fn();
  render(<LegacyBriefDialog draft={{ actual: "Current result", expected: "Expected result", steps: [], examples: [], focusFiles: [], files: [] }} busy={false} error="" onClose={close} onSubmit={() => undefined} />);
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  expect(close).toHaveBeenCalledOnce();
});

it("keeps a typed clarification when clicking outside", async () => {
  let closed = false;
  render(<ClarifyDialog questions={[{ id: "q1", text: "What should happen?" }]} round={1} onClose={() => { closed = true; }} onSubmit={() => undefined} />);
  const answer = screen.getByRole("textbox", { name: "Your answer to question 1" });
  fireEvent.change(answer, { target: { value: "The fee should be 2.5" } });
  await new Promise((resolve) => setTimeout(resolve, 0));
  fireEvent.pointerDown(document.body);
  expect(closed).toBe(false);
  expect(answer).toHaveValue("The fee should be 2.5");
});

it("keeps a typed test answer when clicking outside", async () => {
  let closed = false;
  render(<ExamplesTable questions={[]} imageQuestion="What does the screenshot show?" busy={false} error="" onClose={() => { closed = true; }} onSubmit={() => undefined} normalize={async () => ""} />);
  fireEvent.click(screen.getByRole("radio", { name: "Something else" }));
  const answer = screen.getByRole("textbox", { name: "Your answer about the screenshot" });
  fireEvent.change(answer, { target: { value: "The checkout failed" } });
  await new Promise((resolve) => setTimeout(resolve, 0));
  fireEvent.pointerDown(document.body);
  expect(closed).toBe(false);
  expect(answer).toHaveValue("The checkout failed");
});

it("requires a return contract when measured and expected types differ", async () => {
  mock({ analysis: { calls: [{ ...call, expected: '\"2.5\"' }], images: { count: 0, status: "NONE" } } });
  const dialog = await generate();
  expect(within(dialog).getByText(/Your code returns a number; you expect a string/)).toBeVisible();
  expect(write(dialog)).toBeDisabled();
  fireEvent.change(within(dialog).getByLabelText("Return contract for fee(100)"), { target: { value: "The public API must return decimal text." } });
  expect(write(dialog)).toBeEnabled();
  fireEvent.click(write(dialog));
  await waitFor(() => expect(request.mock.calls.some(([q]) => q.includes("ConfirmBugBriefV2"))).toBe(true));
  const variables = request.mock.calls.find(([q]) => q.includes("ConfirmBugBriefV2"))![1];
  expect(JSON.parse(variables.examples)[0].oracleConfirmation).toEqual({ actual: "2", expected: '\"2.5\"', contract: "The public API must return decimal text." });
});

it("lets a draft with a stale offline provider warning generate tests without editing the brief", async () => {
  const expected = "LocalWhisperService should send 32 tokens.";
  const failures = [{ label: "Missing capability: http_provider", error: "No external setup is needed for an offline injected model; the probes run locally." }];
  window.localStorage.setItem("br:testgen:i", JSON.stringify({ expected, answers: [], outcome: { reason: "NEEDS_SETUP", failures, tried: JSON.stringify([expected, []]), files: [] } }));
  mock();
  await waitFor(() => expect(screen.getByLabelText("What should happen instead?")).toHaveValue(expected));
  expect(screen.queryByText(/Missing capability/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Generate tests" }));
  fireEvent.click(write(await examples()));
  await waitFor(() => expect(request).toHaveBeenCalledWith(expect.stringContaining("StartTestGeneration"), { issueId: "i" }));
});

it("shows missing capability setup and the required local recovery action", async () => {
  mock({ analysis: { calls: [], reason: "NEEDS_SETUP", setup: { capability: "browser_storage", action: "Provide an isolated browser storage fixture and local session." }, images: { count: 0, status: "NONE" } } });
  fireEvent.change(await screen.findByLabelText("What should happen instead?"), { target: { value: "Login persists after reload" } });
  fireEvent.click(screen.getByRole("button", { name: "Generate tests" }));
  expect(await screen.findByText("Missing capability: browser_storage")).toBeVisible();
  expect(screen.getByText(/Provide an isolated browser storage fixture/)).toBeVisible();
});

it("keeps a runtime dependency failure visible beside a successful probe", async () => {
  mock({ override: { EnqueueBugProbes: () => ({ enqueueBugProbes: [
    { id: "p1", call: JSON.stringify(call), status: "DONE", actual: "2", error: null },
    { id: "p2", call: JSON.stringify(zero), status: "FAILED", actual: null, error: "IMPORT_ERROR: collection: Cannot find module consola" },
  ] }) } });
  const dialog = await generate();
  expect(within(dialog).getByText(/needs a missing dependency or import fixed.*Cannot find module consola/)).toBeVisible();
});

it("confirms Python int to float in stdlib-first scenario recovery", () => {
  const call = { title: "Measure date calculation", imports: [{ file: "python:datetime", names: ["datetime"] }, { file: "src/fee.py", names: ["fee"] }], body: "return fee(datetime(2026, 1, 1))" };
  const submit = vi.fn();
  render(<ExamplesTable questions={[{ call, source: "earlier answer", suggested: "1.0", probe: { id: "p", call: JSON.stringify(call), status: "DONE", actual: "1", error: null } }]} busy={false} error="" onClose={() => {}} onSubmit={submit} normalize={async () => "1.0"} />);
  expect(screen.getByText(/Your code returns an int; you expect a float/)).toBeVisible();
  expect(write()).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Return contract for Measure date calculation"), { target: { value: "This API returns a float for this calculation." } });
  fireEvent.click(write());
  expect(submit).toHaveBeenCalled();
});

it.each(["NEEDS_INFO", "DONE"])("recovers a derived oracle blocker in %s through a real manual criterion with five existing seeds", async (status) => {
  const manual = { ...testCase, id: "manual-sc", title: "SC-1 return contract", criterionRef: null, validation: null, source: "MANUAL", testCode: null, testFilePath: null, isApproved: false };
  mock({ stored: { ...brief, examples: Array.from({ length: 5 }, (_, i) => ({ ...brief.examples[0], id: `EX-${i + 1}` })) }, run: { id: "r", status, stage: null, repairAttempt: null, error: null, examples: JSON.stringify([{ id: "SC-1", status: "needs_info", reason: "ORACLE_TYPE_CONFIRMATION" }]), needsInfo: JSON.stringify([{ exampleId: "SC-1", received: '\"0\"', clientActual: "1" }]) }, override: { CreateTestCase: () => ({ createTestCase: manual }) } });
  const fallback = await screen.findByRole("button", { name: "Add SC-1 manually" });
  expect(screen.queryByRole("button", { name: "Answer 1 question" })).toBeNull();
  fireEvent.click(fallback);
  expect(await screen.findByLabelText("New criterion title")).toHaveValue("SC-1 expected result");
  expect((screen.getByLabelText("New criterion then") as HTMLTextAreaElement).value).toContain("Expected 1");
  fireEvent.click(screen.getByRole("button", { name: "Add criterion" }));
  await waitFor(() => expect(request.mock.calls.some(([q]) => q.includes("CreateTestCase"))).toBe(true));
  const variables = request.mock.calls.find(([q]) => q.includes("CreateTestCase"))![1];
  expect(variables.input).toMatchObject({ title: "SC-1 expected result", then: expect.stringContaining("Expected 1") });
  expect(request.mock.calls.some(([q]) => q.includes("ConfirmBugBriefV2") || q.includes("UpdateTestCase") || q.includes("StartTestGeneration"))).toBe(false);
  expect(screen.getByText(/Confirm the exact result in your bug brief, then generate again/)).toBeVisible();
});

it("does not promise runnable checks for an approved manual criterion without code", async () => {
  mock({ cases: [{ ...testCase, source: "MANUAL", isApproved: true, testCode: null, testFilePath: null, criterionRef: null }], stored: brief, run: { id: "r", status: "DONE", stage: null, repairAttempt: null, examples: "[]", needsInfo: "[]", error: null } });
  expect(await screen.findByText("Approved criteria require manual review")).toBeVisible();
  expect(screen.queryByText(/check[s]? will run on every submission/)).toBeNull();
  expect(screen.getByText(/No automated checks are approved/)).toBeVisible();
});

const row = (extra = {}) => ({ call, source: "your words", probe: { id: "p", call: JSON.stringify(call), status: "DONE", actual: "2", error: null }, ...extra });
const table = (questions: unknown[], props = {}) => render(<ExamplesTable questions={questions as never} busy={false} error="" onClose={() => undefined} onSubmit={() => undefined} normalize={async () => "2.5"} {...props} />);

it("leaves a case AI is unsure about unticked and blocks writing until one result is wrong", () => {
  table([row()]);
  expect(screen.getByRole("checkbox", { name: "fee(100)" })).not.toBeChecked();
  expect(write()).toBeDisabled();
  expect(screen.getByRole("heading", { name: "AI will write a test for each of these" })).toHaveFocus();
});

it("ticks a case AI has a reason for and shows the value it will check", () => {
  table([row({ suggested: "False", suspect: "You wrote that off-topic answers are rejected." })]);
  expect(screen.getByRole("checkbox", { name: "fee(100)" })).toBeChecked();
  expect(screen.getByText("False")).toBeVisible();
  expect(screen.getByText("You wrote that off-topic answers are rejected.")).toBeVisible();
  expect(write()).toHaveTextContent("Looks right, write 1 test");
});

it("keeps a suggestion equal to the current result as a guard", () => {
  const submit = vi.fn();
  table([row({ suggested: "True", framework: "PYTEST", probe: { id: "p", call: "{}", status: "DONE", actual: "True", error: null } }), row({ suggested: "2.5", probe: { id: "q", call: "{}", status: "DONE", actual: "2", error: null } })], { onSubmit: submit });
  fireEvent.click(write());
  expect(submit.mock.calls[0]![0].map((a: { pick: string }) => a.pick)).toEqual(["keep", "suggested"]);
});

it("names tuple elements when fields match the returned array", () => {
  table([row({ fields: ["accepted", "score"], probe: { id: "p", call: "{}", status: "DONE", actual: "[true, 62]", error: null } })]);
  expect(screen.getByText("accepted=true, score=62")).toBeVisible();
});

it("names tuple elements from a pytest repr", () => {
  table([row({ framework: "PYTEST", fields: ["accepted", "score", "reason"], probe: { id: "p", call: "{}", status: "DONE", actual: "(True, 62, 'off, topic')", error: null } })]);
  expect(screen.getByText("accepted=True, score=62, reason='off, topic'")).toBeVisible();
});

it("checks an edited value on blur and shows the error under its row", async () => {
  const normalize = vi.fn().mockRejectedValue(new Error("Not a value"));
  table([row()], { normalize });
  fireEvent.click(screen.getByRole("button", { name: "Edit fee(100)" }));
  const input = screen.getByLabelText("Right result for fee(100)");
  fireEvent.change(input, { target: { value: "two" } });
  fireEvent.blur(input);
  const message = await screen.findByText("Not a value");
  expect(normalize).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("listitem").contains(message)).toBe(true);
  expect(input).toHaveAttribute("aria-describedby", message.id);
  expect(screen.queryByText(/Checking the value/)).toBeNull();
  normalize.mockResolvedValue("2.5");
  fireEvent.click(screen.getByRole("button", { name: "Check value" }));
  await waitFor(() => expect(write()).toBeEnabled());
  expect(screen.queryByRole("alert")).toBeNull();
});

it("writes all five restored WAV checks using the linked criteria for numeric type changes", () => {
  const criteria = [
    "PCM WAV 1 giây gửi max_new_tokens=32; clip 4 giây gửi 48.",
    "Clip từ 30 giây trở lên hoặc dữ liệu không đọc được header WAV giữ max_new_tokens=None.",
    "Mọi lượt decode bắt đầu từ byte 0, temperature=0.0, word_timestamps và vad_filter vẫn bật.",
  ];
  const fields = ["stream_position", "temperature", "word_timestamps", "vad_filter"];
  const questions = [1, 1, 2, 2, 3].map((criterion, i) => row({
    framework: "PYTEST", criterion, fields: i === 4 ? fields : undefined,
    probe: { id: String(i), actual: i === 4 ? "[-1, None, True, True]" : "None" },
  }));
  const picks = ["32", "48", null, null, "[0, 0.0, True, True]"].map(literal => ({
    pick: literal ? "other" : "keep", literal, text: literal ?? "None", confirmed: true,
  }));
  const submit = vi.fn();
  table(questions, { criteria, onSubmit: submit, initial: { picks, image: null, editing: { 4: true } } });
  expect(write()).toBeEnabled();
  expect(screen.getByText(/temperature=0\.0, word_timestamps=True/)).toBeVisible();
  fireEvent.click(write());
  expect(submit.mock.lastCall?.[0].map((answer: { contract?: string }) => answer.contract))
    .toEqual([criteria[0], criteria[0], undefined, undefined, criteria[2]]);
  fireEvent.change(screen.getByLabelText("Right result for fee(100)"), { target: { value: "[0, 0.5, True, True]" } });
  expect(write()).toBeDisabled();
});

it("uses the linked criterion for a typed Python result and rechecks it after edits", () => {
  const submit = vi.fn();
  const criterion = "PCM WAV 1 giây gửi max_new_tokens=32; clip 4 giây gửi 48.";
  table([row({ framework: "PYTEST", criterion: 1, probe: { id: "p", actual: "None" } })], { criteria: [criterion], onSubmit: submit });
  fireEvent.click(screen.getByRole("button", { name: "Edit fee(100)" }));
  const input = screen.getByLabelText("Right result for fee(100)");
  for (const value of ["32", "48"]) {
    fireEvent.change(input, { target: { value } });
    expect(screen.queryByLabelText("Return contract for fee(100)")).toBeNull();
    expect(write()).toBeEnabled();
    fireEvent.click(write());
    expect(submit.mock.lastCall?.[0][0]).toMatchObject({ literal: value, contract: criterion });
  }
  fireEvent.change(input, { target: { value: "3" } });
  expect(write()).toBeDisabled();
  expect(screen.getByLabelText("Return contract for fee(100)")).toBeVisible();
});

it("accepts mixed Python and JSON booleans without changing strings or counting an unchanged dict as a bug", () => {
  const submit = vi.fn();
  const actual = "{'true': 'null', 'temperature': None, 'vad_filter': True}";
  table([row({ framework: "PYTEST", probe: { id: "p", actual } })], { onSubmit: submit });
  fireEvent.click(screen.getByRole("button", { name: "Edit fee(100)" }));
  const input = screen.getByLabelText("Right result for fee(100)");
  fireEvent.change(input, { target: { value: actual.replace("True", "true") } });
  expect(write()).toBeDisabled();
  fireEvent.change(input, { target: { value: actual.replace("True", "true").replace("None", "0.0") } });
  fireEvent.change(screen.getByLabelText("Return contract for fee(100)"), { target: { value: "Temperature must be 0.0" } });
  fireEvent.click(write());
  expect(submit.mock.calls[0]![0][0]).toMatchObject({ pick: "other", literal: actual.replace("None", "0.0") });
});

it("restores selected checks after navigating back and clears them on start over", async () => {
  mock({ run: { id: "old", status: "CANCELLED" } });
  const dialog = await generate();
  expect(screen.queryByText("Test generation cancelled.")).toBeNull();
  fireEvent.click(within(dialog).getByRole("checkbox", { name: "fee(0)" }));
  cleanupPanel();
  mock({ run: { id: "old", status: "CANCELLED" } });
  expect(write(await examples())).toHaveTextContent("write 2 tests");
  expect(analyses()).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Start over" }));
  cleanupPanel();
  mock({ run: { id: "old", status: "CANCELLED" } });
  expect(await screen.findByRole("button", { name: "Generate tests" })).toBeEnabled();
});

it("resumes regeneration from review and lets the owner return to the existing tests", async () => {
  const saved = { cases: [testCase], stored: brief, run: { id: "r", status: "DONE", examples: "[]", needsInfo: "[]" } };
  mock(saved);
  fireEvent.click(await screen.findByRole("button", { name: "Regenerate tests" }));
  await generate();
  cleanupPanel();
  mock(saved);
  fireEvent.click(within(await examples()).getByRole("button", { name: "Start over" }));
  fireEvent.click(screen.getByRole("button", { name: "Back to tests" }));
  expect(screen.getByRole("button", { name: "Approve 1 test" })).toBeEnabled();
  expect(analyses()).toHaveLength(1);
});

it("refuses a list where every kept result is the current one", () => {
  table([row(), row({ call: zero, probe: { id: "q", call: "{}", status: "DONE", actual: "0", error: null } })]);
  for (const box of screen.getAllByRole("checkbox")) fireEvent.click(box);
  expect(write()).toBeDisabled();
  expect(screen.getByText("Mark at least one result as wrong: use Edit to set the right result.")).toBeVisible();
});

it("shows which acceptance criteria the kept tests cover", () => {
  table([row({ suggested: "2.5", criterion: 1 }), row({ call: zero, suggested: "1", criterion: 3, probe: { id: "q", call: "{}", status: "DONE", actual: "0", error: null } })], { criteria: ["a", "b", "c"], onMissing: () => undefined });
  expect(screen.getByText(/Covers acceptance criteria 1, 3 of 3\. Not covered: 2\./)).toBeVisible();
  fireEvent.click(screen.getByRole("checkbox", { name: "fee(0)" }));
  expect(screen.getByText(/Covers acceptance criteria 1 of 3\. Not covered: 2, 3\./)).toBeVisible();
});

it("asks AI again with what the owner says is missing", () => {
  const onMissing = vi.fn();
  table([row({ suggested: "2.5" })], { onMissing });
  fireEvent.click(screen.getByRole("button", { name: "Something is missing" }));
  fireEvent.change(screen.getByLabelText("What did AI miss?"), { target: { value: "fee(0) must be 0" } });
  fireEvent.click(screen.getByRole("button", { name: "Ask AI again" }));
  expect(onMissing).toHaveBeenCalledWith("fee(0) must be 0");
});

it("reads the bounty and runs the code by itself once per source snapshot", async () => {
  mock();
  cleanupPanel();
  const ready = { ...source, id: "s1", attempt: 1 };
  const view = render(<TestCasePanel issueId="i" owner issueStatus="OPEN" category="BUG_FIX" source={ready} issue={issue} />);
  await examples();
  expect(analyses()).toHaveLength(1);
  expect(analyses()[0]).toMatchObject({ expectedResult: issue.description });
  fireEvent.click(screen.getByRole("button", { name: "Start over" }));
  view.unmount();
  window.localStorage.removeItem("br:testgen:i");
  render(<TestCasePanel issueId="i" owner issueStatus="OPEN" category="BUG_FIX" source={ready} issue={issue} />);
  await screen.findByRole("button", { name: "Generate tests" });
  expect(analyses()).toHaveLength(1);
});

it("never starts AI while the owner types into an empty expected result", async () => {
  mock();
  cleanup();
  render(<TestCasePanel issueId="auto" owner issueStatus="OPEN" category="BUG_FIX" source={{ ...source, id: "s1" }} issue={{ description: "", imageCount: 0, skills: [] }} />);
  const box = await screen.findByLabelText("What should happen instead?");
  for (const text of ["a", "ab", "abc"]) fireEvent.change(box, { target: { value: text } });
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  expect(screen.getByLabelText("What should happen instead?")).toBe(box);
  expect(box).toHaveValue("abc");
  expect(box.closest("details")).toHaveAttribute("open");
  expect(request.mock.calls.some(([query]) => String(query).includes("AnalyzeBugForTests"))).toBe(false);
});

it("starts AI once on open when the bounty already describes the result", async () => {
  mock();
  cleanup();
  render(<TestCasePanel issueId="auto2" owner issueStatus="OPEN" category="BUG_FIX" source={{ ...source, id: "s1" }} issue={issue} />);
  await examples();
  expect(request.mock.calls.filter(([query]) => String(query).includes("AnalyzeBugForTests"))).toHaveLength(1);
});

it("finishes the opening AI run under StrictMode's mount, unmount and mount", async () => {
  mock();
  cleanup();
  render(<React.StrictMode><TestCasePanel issueId="auto3" owner issueStatus="OPEN" category="BUG_FIX" source={{ ...source, id: "s1" }} issue={issue} /></React.StrictMode>);
  await examples();
});
