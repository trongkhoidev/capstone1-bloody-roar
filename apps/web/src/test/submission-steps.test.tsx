import React from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { IssueDetailView } from "../components/marketplace/issue-detail-view";

const { request, send, session, upload } = vi.hoisted(() => ({
  request: vi.fn(),
  upload: vi.fn(async (file: File) => ({ attachmentId: `att-${file.name}`, sha256: "", fileUrl: "" })),
  send: vi.fn(),
  session: { user: { id: "developer", role: "DEVELOPER", walletAddress: "0x2222222222222222222222222222222222222222" } },
}));
vi.mock("../lib/graphql-client", async (original) => ({ ...await original<object>(), graphqlRequest: request }));
vi.mock("../lib/store/use-auth-store", () => ({ useAuthStore: (selector: (state: typeof session) => unknown) => selector(session) }));
vi.mock("../lib/ui-preferences", () => ({ useUiPreferences: () => ({ theme: "light" }) }));
vi.mock("../lib/upload", () => ({ uploadFile: upload }));
vi.mock("../lib/web3/send-prepared", () => ({ sendPreparedCalls: send }));
vi.mock("socket.io-client", () => ({ io: () => ({ emit: vi.fn(), on: vi.fn(), disconnect: vi.fn() }) }));
vi.mock("../components/issues/source-panel", () => ({ SourcePanel: () => null }));
vi.mock("../components/issues/test-case-panel", () => ({ TestCasePanel: () => null }));
vi.mock("../components/issues/test-run-panel", () => ({
  TestRunPanel: ({ onPassed, onStatus, submissionId }: { submissionId?: string; onPassed?: (passed: boolean) => void; onStatus?: (status: string) => void }) => submissionId === "old" ? <p>Some checks failed</p> : <>
    <button type="button" onClick={() => { onPassed?.(true); onStatus?.("FAILED"); }}>Simulate partial pass</button>
    <button type="button" onClick={() => { onPassed?.(true); onStatus?.("PASSED"); }}>Simulate passing run</button>
  </>,
}));
vi.mock("../components/marketplace/issue-comments", () => ({ IssueComments: () => null }));
vi.mock("../components/chat/chat-room", () => ({ IssueChatRoom: () => null }));

const person = (id: string) => ({ id, name: id, walletAddress: "0x2222222222222222222222222222222222222222", reputationScore: 0, isGithubVerified: false });
const prepared = { expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(), intentId: "intent", method: "submitWork", contractAddress: "0xescrow", data: "0x", value: "0" };
let drafts: number;
let expiresAt: string;
let intentStatus: string;
let noExecutableTests: boolean;

beforeEach(() => {
  session.user.id = "developer";
  drafts = 0;
  expiresAt = prepared.expiresAt;
  intentStatus = "SUBMITTED";
  noExecutableTests = false;
  send.mockReset();
  send.mockResolvedValue(undefined);
  request.mockReset();
  request.mockImplementation(async (query: string) => {
    if (query.includes("query IssueDetail") || query.includes("query IssueActions")) return { issue: {
      id: "issue", title: "Fix addition", description: "Fix the sum function.", category: "BUG_FIX", status: "IN_PROGRESS",
      noExecutableTests, bountyAmount: { formatted: "100", raw: "100000000", decimals: 6 },
      clientId: "client", developerId: "developer", client: person("client"), developer: person("developer"),
      token: { symbol: "USDC", name: "USD Coin" }, requiredSkills: [], createdAt: "2026-11-17T00:00:00Z", viewCount: 0,
      attachments: [], viewerCapabilities: { canSubmit: true }, escrow: { availableActions: [{ action: "submitWork", reasonDisabled: null }] },
      viewerSubmissions: [],
    } };
    if (query.includes("mutation CreateDraft")) { drafts += 1; return { createSubmissionDraft: { id: `draft-${drafts}` } }; }
    if (query.includes("mutation PrepareSubmit")) return { prepareSubmitWork: { ...prepared, expiresAt } };
    if (query.includes("TaskSubmissions")) return { submissions: [] };
    if (query.includes("MyTransactions")) return { myTransactions: [{ ...prepared, id: "intent", status: intentStatus, txHash: "0xabc", failureReason: null }] };
    if (query.includes("UnreadMessages")) return { unreadMessageCount: 0 };
    return {};
  });
});
afterEach(() => { cleanup(); window.history.replaceState(null, "", "/"); });

async function showDelivery() {
  await act(async () => { render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><IssueDetailView issueId="issue" /></QueryClientProvider>); });
  await screen.findByText("Fix addition");
  await act(async () => { fireEvent.click(screen.getByRole("tab", { name: /delivery/i })); });
}

it("explains private deliveries without showing visitors a false zero", async () => {
  session.user.id = "visitor";
  await showDelivery();
  expect(screen.getByText("You don’t have access to these submissions.")).toBeInTheDocument();
  expect(screen.queryByText("0 total")).toBeNull();
});

it("moves between workroom tabs by keyboard", async () => {
  await showDelivery();
  const delivery = screen.getByRole("tab", { name: /delivery/i });
  delivery.focus();
  fireEvent.keyDown(delivery, { key: "ArrowRight" });
  const chat = screen.getByRole("tab", { name: "Bounty Chat" });
  expect(chat).toHaveFocus();
  expect(chat).toHaveAttribute("aria-selected", "true");
  expect(screen.getByRole("tabpanel")).toHaveAccessibleName("Bounty Chat");
});

async function openDelivery() {
  await showDelivery();
  const form = screen.getByRole("form", { name: "Submit your delivery" });
  fireEvent.change(within(form).getByLabelText("Summary of changes"), { target: { value: "Fixed the sum." } });
  return form;
}

describe("delivery summary input (US-196)", () => {
  it.each([false, true])("keeps every typed character and raises no update-depth error (noExecutableTests %s)", async (noTests) => {
    noExecutableTests = noTests;
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const form = await openDelivery();
    const box = within(form).getByLabelText("Summary of changes");
    const text = "fixed 'instal' -> 'install' in the README setup section. Verify by reading the setup section.";
    fireEvent.change(box, { target: { value: "" } });
    for (let i = 1; i <= text.length; i++) await act(async () => { fireEvent.change(box, { target: { value: text.slice(0, i) } }); });
    expect(box).toHaveValue(text);
    await act(async () => { fireEvent.click(within(form).getByRole("button", { name: noTests ? "Prepare submission" : "Save and run tests" })); });
    const draft = request.mock.calls.find(([query]) => String(query).includes("mutation CreateDraft"));
    expect(draft?.[1]).toMatchObject({ description: text });
    expect(error.mock.calls.flat().join(" ")).not.toMatch(/Maximum update depth|#185/);
    error.mockRestore();
  });
});

describe("developer submission steps (US-39)", () => {
  it("shows four steps and keeps Prepare locked until the current draft passes", async () => {
    const form = await openDelivery();
    const upload = within(form).getByLabelText(/Upload files/);
    expect(upload).toHaveAttribute("type", "file");
    expect(upload).toHaveAttribute("multiple");
    expect(within(form).getByRole("heading", { name: "AI review" })).toHaveClass("text-[18px]");
    expect(within(form).getAllByRole("region").map((step) => step.getAttribute("aria-label"))).toEqual(["1. Your changes", "2. Automated checks", "3. AI review", "4. Prepare and sign"]);
    expect(within(form).getByRole("region", { name: "2. Automated checks" })).toHaveTextContent("Locked");
    expect(within(form).getByText("Patch file (required)")).toBeVisible();
    expect(within(form).getByText(/Attach one .patch or .diff file/)).toBeVisible();
    const prepare = within(form).getByRole("button", { name: "Prepare submission" });
    expect(prepare).toBeDisabled();
    await act(async () => { fireEvent.click(within(form).getByRole("button", { name: "Save and run tests" })); });
    expect(prepare).toBeDisabled();
    await act(async () => { fireEvent.click(within(form).getByRole("button", { name: "Simulate passing run" })); });
    expect(prepare).toBeEnabled();
  });

  it("keeps the AI review locked on a partial pass and collapses the checks once every check passes", async () => {
    const form = await openDelivery();
    await act(async () => { fireEvent.click(within(form).getByRole("button", { name: "Save and run tests" })); });
    await act(async () => { fireEvent.click(within(form).getByRole("button", { name: "Simulate partial pass" })); });
    const checks = within(form).getByRole("region", { name: "2. Automated checks" });
    const review = within(form).getByRole("region", { name: "3. AI review" });
    expect(checks).toHaveTextContent("Enough passed");
    expect(review).toHaveTextContent("Locked");
    expect(review).toHaveTextContent("The AI review runs only when every check passes.");
    expect(within(form).getByRole("button", { name: "Prepare submission" })).toBeEnabled();
    await act(async () => { fireEvent.click(within(form).getByRole("button", { name: "Simulate passing run" })); });
    expect(checks).toHaveTextContent("All checks passed.");
    expect(within(checks).queryByRole("button", { name: "Simulate passing run" })).toBeNull();
    expect(review).toHaveTextContent("Advisory");
    fireEvent.click(within(checks).getByRole("button", { name: "Show results" }));
    expect(within(checks).getByRole("button", { name: "Simulate passing run" })).toBeVisible();
  });

  it.each([false, true])("explains patch creation without opening the picker (noExecutableTests %s)", async (noTests) => {
    noExecutableTests = noTests;
    const form = await openDelivery();
    const picker = vi.fn();
    within(form).getByLabelText(/Upload files/).addEventListener("click", picker);
    fireEvent.click(within(form).getByRole("button", { name: "How to create a patch" }));
    const help = within(screen.getByRole("dialog", { name: "How to create a patch" }));
    expect(help.getByText(/A patch records/)).toBeVisible();
    expect(help.getByText("git diff --cached --binary --output=../fix.patch HEAD")).toBeVisible();
    expect(help.getByText("git apply --check -- ../fix.patch")).toBeVisible();
    expect(help.getByText("git init")).toBeInTheDocument();
    expect(picker).not.toHaveBeenCalled();
    fireEvent.click(help.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(within(form).getByLabelText("Summary of changes")).toHaveValue("Fixed the sum.");
  });

  it("lists attached files, replaces the patch, skips duplicates and removes a file", async () => {
    const form = await openDelivery();
    const input = within(form).getByLabelText(/Upload files/);
    const pick = async (...files: File[]) => { await act(async () => { fireEvent.change(input, { target: { files } }); }); };
    await pick(new File(["old"], "wrong.patch"), new File(["n"], "notes.txt"));
    await pick(new File(["new"], "correct.patch"), new File(["n"], "notes.txt"));
    const list = within(form).getByRole("list", { name: "Attached files" });
    expect(within(list).getAllByRole("listitem").map((item) => item.textContent)).toEqual([expect.stringContaining("notes.txt"), expect.stringContaining("correct.patch")]);
    expect(within(form).getByText("Pull request URL (optional)")).toBeInTheDocument();
    expect(within(list).getByText("Used to run tests")).toBeInTheDocument();
    expect(upload.mock.calls.filter(([file]) => (file as File).name === "notes.txt")).toHaveLength(1);
    const deleted = () => request.mock.calls.filter(([query]) => String(query).includes("DeleteDeliveryFile")).map(([, variables]) => variables);
    expect(deleted()).toEqual([{ id: "att-wrong.patch" }]);
    await act(async () => { fireEvent.click(within(list).getByRole("button", { name: "Remove notes.txt" })); });
    expect(deleted()).toEqual([{ id: "att-wrong.patch" }, { id: "att-notes.txt" }]);
    await act(async () => { fireEvent.click(within(form).getByRole("button", { name: "Save and run tests" })); });
    const draft = request.mock.calls.filter(([query]) => String(query).includes("mutation CreateDraft")).at(-1);
    expect(draft?.[1]).toMatchObject({ files: ["att-correct.patch"] });
  });

  it("gives the test panel and the report their own keys on each draft save", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const form = await openDelivery();
    await act(async () => { fireEvent.click(within(form).getByRole("button", { name: "Save and run tests" })); });
    fireEvent.click(within(form).getByRole("button", { name: "Edit" }));
    await act(async () => { fireEvent.click(within(form).getByRole("button", { name: "Save and run tests" })); });
    expect(error.mock.calls.flat().join(" ")).not.toContain("same key");
    error.mockRestore();
  });

  it("locks Prepare again when the draft is edited after a pass", async () => {
    const form = await openDelivery();
    await act(async () => { fireEvent.click(within(form).getByRole("button", { name: "Save and run tests" })); });
    await act(async () => { fireEvent.click(within(form).getByRole("button", { name: "Simulate passing run" })); });
    expect(within(form).queryByLabelText("Summary of changes")).toBeNull();
    expect(within(form).getByRole("region", { name: "1. Your changes" })).toHaveTextContent("draft saved");
    fireEvent.click(within(form).getByRole("button", { name: "Edit" }));
    fireEvent.change(within(form).getByLabelText("Summary of changes"), { target: { value: "Fixed the sum and the docs." } });
    expect(within(form).getByRole("button", { name: "Prepare submission" })).toBeDisabled();
  });

  it("signs only the prepared call, after a warning, and then tracks it", async () => {
    const form = await openDelivery();
    await act(async () => { fireEvent.click(within(form).getByRole("button", { name: "Save and run tests" })); });
    await act(async () => { fireEvent.click(within(form).getByRole("button", { name: "Simulate passing run" })); });
    const sign = within(form).getByRole("button", { name: "Submit for review" });
    expect(sign).toBeDisabled();
    await act(async () => { fireEvent.click(within(form).getByRole("button", { name: "Prepare submission" })); });
    expect(request).toHaveBeenCalledWith(expect.stringContaining("mutation PrepareSubmit"), { id: "draft-1" });
    expect(within(form).getByText("You cannot change this delivery after you sign.")).toBeInTheDocument();
    expect(send).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(sign); });
    expect(send).toHaveBeenCalledWith([prepared], expect.any(Function), session.user.walletAddress);
    expect(await screen.findByText("Sent")).toBeInTheDocument();
  });

  async function prepareDelivery() {
    const form = await openDelivery();
    await act(async () => { fireEvent.click(within(form).getByRole("button", { name: "Save and run tests" })); });
    await act(async () => { fireEvent.click(within(form).getByRole("button", { name: "Simulate passing run" })); });
    await act(async () => { fireEvent.click(within(form).getByRole("button", { name: "Prepare submission" })); });
    return form;
  }

  it("does not sign a prepared call that has expired and asks to prepare again", async () => {
    expiresAt = new Date(Date.now() - 1000).toISOString();
    const form = await prepareDelivery();
    await act(async () => { fireEvent.click(within(form).getByRole("button", { name: "Submit for review" })); });
    expect(send).not.toHaveBeenCalled();
    expect(within(form).getByRole("button", { name: "Prepare submission" })).toBeEnabled();
  });

  it("unlocks Prepare after a failed send", async () => {
    send.mockRejectedValue(new Error("User rejected the request."));
    const form = await prepareDelivery();
    await act(async () => { fireEvent.click(within(form).getByRole("button", { name: "Submit for review" })); });
    expect(within(form).getByRole("button", { name: "Prepare submission" })).toBeEnabled();
    expect(within(form).getByRole("button", { name: "Submit for review" })).toBeDisabled();
    expect(screen.queryByTestId("transaction-status")).toBeNull();
  });

  it("shows Failed when a sent transaction reverts", async () => {
    intentStatus = "FAILED";
    send.mockImplementation(async (_calls, record: (id: string, hash: string) => Promise<void>) => {
      await record("intent", "0xabc");
      throw new Error("The transaction failed on-chain.");
    });
    const form = await prepareDelivery();
    await act(async () => { fireEvent.click(within(form).getByRole("button", { name: "Submit for review" })); });
    expect(await screen.findByText("Failed")).toBeInTheDocument();
  });

  it("restores the selected tab after a reload", async () => {
    await openDelivery();
    cleanup();
    await act(async () => { render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><IssueDetailView issueId="issue" /></QueryClientProvider>); });
    expect(await screen.findByRole("tab", { name: /delivery/i })).toHaveAttribute("aria-selected", "true");
  });
});

it("groups earlier test drafts separately from the first submitted delivery", async () => {
  const submissions = [
    { id: "sent", status: "SUBMITTED", deliveryHash: "0xabc", onChain: true },
    { id: "current", status: "DRAFT", deliveryHash: "0x123", onChain: false },
    { id: "old", status: "SUPERSEDED", deliveryHash: "0x456", onChain: false },
    { id: "older", status: "SUPERSEDED", deliveryHash: "0x789", onChain: false },
  ];
  const handler = request.getMockImplementation()!;
  request.mockImplementation(async (query: string) => {
    const result = await handler(query);
    if (result.issue) result.issue.viewerSubmissions = submissions;
    if (query.includes("TaskSubmissions")) return { submissions };
    return result;
  });
  await openDelivery();
  expect(screen.getAllByText(/^Delivery v/).map(node => node.textContent)).toEqual(["Delivery v1"]);
  const summary = screen.getByText((_, element) => element?.tagName === "SUMMARY" && element.textContent === "Earlier test drafts (3)");
  expect(summary).toHaveClass("cursor-pointer", "text-sm", "text-[var(--ink-2)]");
  expect(summary.querySelector(".mono")).toHaveTextContent("3");
  const details = summary.closest("details")!;
  expect(details).not.toHaveAttribute("open");
  expect(within(details).getAllByText("Test draft")).toHaveLength(3);
  expect(within(details).getByText("Some checks failed")).not.toBeVisible();
});
