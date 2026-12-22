import React from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { IssueDetailView } from "../components/marketplace/issue-detail-view";

const { request, send, session } = vi.hoisted(() => ({
  request: vi.fn(),
  send: vi.fn(),
  session: { user: { id: "developer", role: "DEVELOPER", walletAddress: "0x2222222222222222222222222222222222222222" } },
}));
vi.mock("../lib/graphql-client", async (original) => ({ ...await original<object>(), graphqlRequest: request }));
vi.mock("../lib/store/use-auth-store", () => ({ useAuthStore: (selector: (state: typeof session) => unknown) => selector(session) }));
vi.mock("../lib/web3/send-prepared", () => ({ sendPreparedCalls: send }));
vi.mock("socket.io-client", () => ({ io: () => ({ emit: vi.fn(), on: vi.fn(), disconnect: vi.fn() }) }));
vi.mock("../components/issues/source-panel", () => ({ SourcePanel: () => null }));
vi.mock("../components/issues/test-case-panel", () => ({ TestCasePanel: () => null }));
vi.mock("../components/issues/test-run-panel", () => ({
  TestRunPanel: ({ onPassed, submissionId }: { submissionId?: string; onPassed?: (passed: boolean) => void }) => submissionId === "old" ? <p>Some checks failed</p> : <button type="button" onClick={() => onPassed?.(true)}>Simulate passing run</button>,
}));
vi.mock("../components/marketplace/issue-comments", () => ({ IssueComments: () => null }));
vi.mock("../components/chat/chat-room", () => ({ IssueChatRoom: () => null }));

const person = (id: string) => ({ id, name: id, walletAddress: "0x2222222222222222222222222222222222222222", reputationScore: 0, isGithubVerified: false });
const prepared = { expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(), intentId: "intent", method: "submitWork", contractAddress: "0xescrow", data: "0x", value: "0" };
let drafts: number;
let expiresAt: string;
let intentStatus: string;

beforeEach(() => {
  drafts = 0;
  expiresAt = prepared.expiresAt;
  intentStatus = "SUBMITTED";
  send.mockReset();
  send.mockResolvedValue(undefined);
  request.mockReset();
  request.mockImplementation(async (query: string) => {
    if (query.includes("query IssueDetail") || query.includes("query IssueActions")) return { issue: {
      id: "issue", title: "Fix addition", description: "Fix the sum function.", category: "BUG_FIX", status: "IN_PROGRESS",
      noExecutableTests: false, bountyAmount: { formatted: "100", raw: "100000000", decimals: 6 },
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

async function openDelivery() {
  await act(async () => { render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><IssueDetailView issueId="issue" /></QueryClientProvider>); });
  await screen.findByText("Fix addition");
  await act(async () => { fireEvent.click(screen.getByRole("tab", { name: /delivery/i })); });
  const form = screen.getByRole("form", { name: "Submit your delivery" });
  fireEvent.change(within(form).getByLabelText("Summary of changes"), { target: { value: "Fixed the sum." } });
  return form;
}

describe("developer submission steps (US-39)", () => {
  it("shows four steps and keeps Prepare locked until the current draft passes", async () => {
    const form = await openDelivery();
    expect(within(form).getByText("Patch file (required)")).toBeVisible();
    expect(within(form).getByText(/Attach a .patch or .diff file/)).toBeVisible();
    const steps = within(form).getAllByRole("listitem").map((item) => item.textContent);
    expect(steps).toEqual([expect.stringContaining("Upload patch"), expect.stringContaining("Run tests"), expect.stringContaining("Prepare"), expect.stringContaining("Sign")]);
    const prepare = within(form).getByRole("button", { name: "Prepare submission" });
    expect(prepare).toBeDisabled();
    await act(async () => { fireEvent.click(within(form).getByRole("button", { name: "Save draft to run tests" })); });
    expect(prepare).toBeDisabled();
    await act(async () => { fireEvent.click(within(form).getByRole("button", { name: "Simulate passing run" })); });
    expect(prepare).toBeEnabled();
  });

  it("locks Prepare again when the draft is edited after a pass", async () => {
    const form = await openDelivery();
    await act(async () => { fireEvent.click(within(form).getByRole("button", { name: "Save draft to run tests" })); });
    await act(async () => { fireEvent.click(within(form).getByRole("button", { name: "Simulate passing run" })); });
    fireEvent.change(within(form).getByLabelText("Summary of changes"), { target: { value: "Fixed the sum and the docs." } });
    expect(within(form).getByRole("button", { name: "Prepare submission" })).toBeDisabled();
  });

  it("signs only the prepared call, after confirmation, and then tracks it", async () => {
    const form = await openDelivery();
    await act(async () => { fireEvent.click(within(form).getByRole("button", { name: "Save draft to run tests" })); });
    await act(async () => { fireEvent.click(within(form).getByRole("button", { name: "Simulate passing run" })); });
    const sign = within(form).getByRole("button", { name: "Submit for review" });
    expect(sign).toBeDisabled();
    await act(async () => { fireEvent.click(within(form).getByRole("button", { name: "Prepare submission" })); });
    expect(request).toHaveBeenCalledWith(expect.stringContaining("mutation PrepareSubmit"), { id: "draft-1" });
    expect(within(form).getByText("Submission ready")).toBeInTheDocument();
    expect(send).not.toHaveBeenCalled();
    fireEvent.click(sign);
    expect(screen.getByRole("dialog", { name: "Submit delivery for review?" })).toHaveTextContent("revision");
    expect(send).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(send).not.toHaveBeenCalled();
    fireEvent.click(sign);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Sign & submit" })); });
    expect(send).toHaveBeenCalledWith([prepared], expect.any(Function), session.user.walletAddress);
    expect(await screen.findByText("Sent")).toBeInTheDocument();
  });

  it("returns to editing without signing and requires new checks after changes", async () => {
    const form = await prepareDelivery();
    fireEvent.click(within(form).getByRole("button", { name: "Edit delivery" }));
    const summary = within(form).getByLabelText("Summary of changes");
    expect(summary).toHaveFocus();
    expect(within(form).getByRole("button", { name: "Submit for review" })).toBeDisabled();
    fireEvent.change(summary, { target: { value: "Revised patch" } });
    expect(within(form).getByRole("button", { name: "Prepare submission" })).toBeDisabled();
    expect(send).not.toHaveBeenCalled();
  });

  async function prepareDelivery() {
    const form = await openDelivery();
    await act(async () => { fireEvent.click(within(form).getByRole("button", { name: "Save draft to run tests" })); });
    await act(async () => { fireEvent.click(within(form).getByRole("button", { name: "Simulate passing run" })); });
    await act(async () => { fireEvent.click(within(form).getByRole("button", { name: "Prepare submission" })); });
    return form;
  }

  it("does not sign a prepared call that has expired and asks to prepare again", async () => {
    expiresAt = new Date(Date.now() - 1000).toISOString();
    const form = await prepareDelivery();
    await act(async () => { fireEvent.click(within(form).getByRole("button", { name: "Submit for review" })); });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Sign & submit" })); });
    expect(send).not.toHaveBeenCalled();
    expect(within(form).getByRole("button", { name: "Prepare submission" })).toBeEnabled();
  });

  it("unlocks Prepare after a failed send", async () => {
    send.mockRejectedValue(new Error("User rejected the request."));
    const form = await prepareDelivery();
    await act(async () => { fireEvent.click(within(form).getByRole("button", { name: "Submit for review" })); });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Sign & submit" })); });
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
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Sign & submit" })); });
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
