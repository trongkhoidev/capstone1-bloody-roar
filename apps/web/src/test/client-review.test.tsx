import React from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { IssueDetailView } from "../components/marketplace/issue-detail-view";
import { GraphQLRequestError } from "../lib/graphql-client";
import { useToastStore } from "../lib/toast";

const { request, send, session, socketHandlers } = vi.hoisted(() => ({
  request: vi.fn(),
  send: vi.fn(),
  session: { user: { id: "client", role: "CLIENT", walletAddress: "0x1111111111111111111111111111111111111111" } },
  socketHandlers: new Map<string, () => void>(),
}));
vi.mock("../lib/graphql-client", async (original) => ({ ...await original<object>(), graphqlRequest: request }));
vi.mock("../lib/store/use-auth-store", () => ({ useAuthStore: (selector: (state: typeof session) => unknown) => selector(session) }));
vi.mock("../lib/ui-preferences", () => ({ useUiPreferences: () => ({ theme: "light" }) }));
vi.mock("../lib/web3/send-prepared", () => ({ sendPreparedCalls: send }));
vi.mock("socket.io-client", () => ({ io: () => ({ emit: vi.fn(), on: (event: string, handler: () => void) => socketHandlers.set(event, handler), disconnect: vi.fn() }) }));
vi.mock("../components/issues/source-panel", () => ({ SourcePanel: () => null }));
vi.mock("../components/issues/test-case-panel", () => ({ TestCasePanel: () => null }));
vi.mock("../components/issues/test-run-panel", () => ({ TestRunPanel: ({ submissionId }: { submissionId?: string }) => <p>Checks for {submissionId}</p> }));
vi.mock("../components/marketplace/issue-comments", () => ({ IssueComments: () => null }));
vi.mock("../components/chat/chat-room", () => ({ IssueChatRoom: () => null }));

const person = (id: string) => ({ id, name: id, walletAddress: "0x1111111111111111111111111111111111111111", reputationScore: 0, isGithubVerified: false });
const hashOld = `0x${"a".repeat(64)}`;
const hashSeen = `0x${"b".repeat(60)}beef`;
const hashNew = `0x${"c".repeat(60)}cafe`;
const delivery = (id: string, deliveryHash: string, status = "SUBMITTED") => ({
  files: id === "seen" ? [{ name: "correct.patch", size: 42, sha256: "abc", url: "/api/uploads?key=fix" }] : [],
  id, status, deliveryHash, description: `Delivery ${id}`, pullRequestUrl: null, submittedAt: "2026-11-28T00:00:00Z",
  reviewedAt: null as string | null, reviewNotes: null as string | null, changesRequested: false, developer: { name: "developer", walletAddress: "0x2" },
});
const approvedCases = [
  { id: "generated", title: "Normal sum", given: "two positive integers", when: "they are added", bddThen: "the sum is returned", isApproved: true, source: "AI" },
  { id: "manual", title: "Zero input", given: "a zero input", when: "it is added", bddThen: "the other input is returned", isApproved: true, source: "MANUAL" },
];
const draftCase = { id: "draft", title: "Draft criterion", given: "a draft", when: "reviewed", bddThen: "ignored", isApproved: false };
const prepared = { intentId: "release", method: "releaseFunds", contractAddress: "0xescrow", data: "0x", value: "0" };
let submissions: ReturnType<typeof delivery>[];
let releaseError: Error | null;
let loadCriteria: () => Promise<{ testCases: Array<typeof draftCase> }>;

beforeEach(() => {
  submissions = [delivery("seen", hashSeen), delivery("old", hashOld, "SUPERSEDED")];
  releaseError = null;
  loadCriteria = async () => ({ testCases: [] });
  socketHandlers.clear();
  send.mockReset();
  send.mockResolvedValue(undefined);
  request.mockReset();
  request.mockImplementation(async (query: string) => {
    if (query.includes("query IssueDetail") || query.includes("query IssueActions")) return { issue: {
      id: "issue", title: "Fix addition", description: "Fix the sum function.", category: "BUG_FIX", status: "IN_PROGRESS",
      noExecutableTests: false, bountyAmount: { formatted: "100", raw: "100000000", decimals: 6 },
      clientId: "client", developerId: "developer", client: person("client"), developer: person("developer"),
      token: { symbol: "USDC", name: "USD Coin" }, requiredSkills: [], createdAt: "2026-11-17T00:00:00Z", viewCount: 0,
      attachments: [], viewerCapabilities: { canRelease: true, canDispute: true },
      escrow: { availableActions: [{ action: "releaseFunds", reasonDisabled: null }, { action: "raiseDispute", reasonDisabled: null }] },
      viewerSubmissions: submissions,
    } };
    if (query.includes("query ReleaseCriteria")) return loadCriteria();
    if (query.includes("query SubmissionReview")) return { submissionReview: {
      status: "DONE", lint: null, flags: null, aiModel: null, patchUrl: null,
      ai: JSON.stringify({ criteria: approvedCases.map(({ id }) => ({ id, verdict: "met", evidence: [] })), risks: [], summary: "Both approved criteria met." }),
    } };
    if (query.includes("mutation PrepareRelease")) { if (releaseError) throw releaseError; return { prepareReleaseFunds: prepared }; }
    if (query.includes("createEvidenceManifest")) return { createEvidenceManifest: { id: "evidence" } };
    if (query.includes("prepareRaiseDispute")) return { prepareRaiseDispute: { ...prepared, method: "raiseDispute" } };
    if (query.includes("TaskSubmissions")) return { submissions };
    if (query.includes("MyTransactions")) return { myTransactions: [{ id: "release", method: "releaseFunds", status: "SUBMITTED", txHash: "0xr", failureReason: null }] };
    if (query.includes("UnreadMessages")) return { unreadMessageCount: 0 };
    return {};
  });
});
afterEach(() => { cleanup(); window.history.replaceState(null, "", "/"); });

async function openDeliveries() {
  await act(async () => { render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><IssueDetailView issueId="issue" /></QueryClientProvider>); });
  await screen.findByText("Fix addition");
  await act(async () => { fireEvent.click(screen.getByRole("tab", { name: /delivery/i })); });
}
const releaseButton = () => screen.getByRole("button", { name: "Release" });
const dialogForRelease = () => within(screen.getByRole("dialog", { name: "Release payment" }));

describe("client review of deliveries (US-38)", () => {
  it("shows each delivery's full hash next to its own checks, with the disclaimer", async () => {
    await openDeliveries();
    expect(screen.getByText(hashSeen)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "correct.patch" })).toHaveAttribute("href", "/api/uploads?key=fix");
    expect(screen.queryByText("bash run-patch.sh correct.patch")).toBeNull();
    const row = screen.getByRole("link", { name: "correct.patch" }).closest("li")!;
    const instructions = within(row).getByRole("button", { name: "How to apply this patch" });
    expect(instructions.previousElementSibling).toBe(within(row).getByTitle("sha256 abc"));
    expect(instructions).toHaveClass("ml-auto");
    fireEvent.click(instructions);
    const dialog = screen.getByRole("dialog", { name: "How to apply this patch" });
    expect(within(dialog).getByRole("link", { name: "Download run-patch.sh" })).toHaveAttribute("href", "/run-patch.sh");
    expect(within(dialog).getByRole("link", { name: "Download correct.patch" })).toHaveAttribute("href", "/api/uploads?key=fix");
    expect(within(dialog).getByText("bash run-patch.sh correct.patch")).toBeVisible();
    expect(within(dialog).getByText("git apply --check -- correct.patch")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText(hashOld)).toBeInTheDocument();
    expect(screen.getByText("Checks for seen")).toBeInTheDocument();
    expect(screen.getByText("Checks for old")).toBeInTheDocument();
    expect(screen.getAllByText("Automated checks are a signal, not a guarantee.")).toHaveLength(2);
  });

  it("collapses the review form after changes were requested and reopens it on demand (US-217)", async () => {
    submissions = [{ ...delivery("seen", hashSeen), changesRequested: true, reviewNotes: "Add a test for zero.", reviewedAt: "2026-12-17T09:44:00Z" }];
    await openDeliveries();
    const summary = screen.getByRole("status", { name: "Review sent" });
    expect(summary).toHaveTextContent("Changes requested");
    expect(summary).toHaveTextContent("Add a test for zero.");
    expect(screen.queryByLabelText("Review notes")).toBeNull();
    expect(screen.queryByRole("button", { name: /Request changes/ })).toBeNull();
    expect(releaseButton()).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent("Requesting changes does not stop the review timer.");
    fireEvent.click(within(summary).getByRole("button", { name: "Edit review" }));
    expect(screen.getByLabelText("Review notes")).toBeInTheDocument();
    expect(releaseButton()).toBeInTheDocument();
  });

  it("keeps Request changes when the chain RPC is down and only blocks release (US-203)", async () => {
    const base = request.getMockImplementation()!;
    request.mockImplementation(async (query: string, variables?: unknown) => {
      const result = await base(query, variables);
      if (!query.includes("query IssueActions")) return result;
      return { issue: { ...result.issue, viewerCapabilities: { canRelease: false, canRequestChanges: true }, escrow: { chainTime: null, availableActions: [] } } };
    });
    await openDeliveries();
    expect(screen.getByText("Bounty actions could not be loaded.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Request changes/ })).toBeEnabled();
    expect(releaseButton()).toBeDisabled();
  });

  it.each([[61, true], [59, false]])("with the chain RPC down and %i minutes left, Request changes enabled is %s (US-203)", async (minutes, enabled) => {
    const reviewDeadline = new Date(Date.now() + minutes * 60_000).toISOString();
    const base = request.getMockImplementation()!;
    request.mockImplementation(async (query: string, variables?: unknown) => {
      const result = await base(query, variables);
      if (query.includes("query IssueDetail")) return { issue: { ...result.issue, escrow: { ...result.issue.escrow, deliveryHash: hashSeen, reviewDeadline } } };
      if (!query.includes("query IssueActions")) return result;
      return { issue: { ...result.issue, viewerCapabilities: { canRelease: false, canRequestChanges: true }, escrow: { chainTime: null, availableActions: [] } } };
    });
    await openDeliveries();
    const button = screen.getByRole("button", { name: /Request changes/ });
    if (enabled) expect(button).toBeEnabled();
    else {
      expect(button).toBeDisabled();
      expect(screen.getByText(/could not confirm the chain time/i)).toBeInTheDocument();
    }
  });

  it("requires the client to check every approved criterion even when AI marks them all met", async () => {
    loadCriteria = async () => ({ testCases: [...approvedCases, draftCase] });
    await openDeliveries();
    const report = within(screen.getAllByRole("region", { name: "AI review" })[0]!);
    expect(report.getAllByText("Met")).toHaveLength(2);
    await act(async () => { fireEvent.click(releaseButton()); });
    const dialog = within(screen.getByRole("dialog", { name: "Release payment" }));
    const normal = await dialog.findByRole("checkbox", { name: /Given two positive integers When they are added Then the sum is returned/ });
    const manual = dialog.getByRole("checkbox", { name: /Given a zero input When it is added Then the other input is returned/ });
    const confirm = dialog.getByRole("button", { name: "Confirm release" });
    expect(dialog.getAllByRole("checkbox")).toHaveLength(2);
    expect(normal).not.toBeChecked();
    expect(manual).not.toBeChecked();
    expect(confirm).toBeDisabled();
    fireEvent.click(normal);
    expect(confirm).toBeDisabled();
    fireEvent.click(manual);
    expect(confirm).toBeEnabled();
    fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));
    await act(async () => { fireEvent.click(releaseButton()); });
    expect(await dialogForRelease().findByRole("checkbox", { name: /zero input/ })).toBeChecked();
    expect(dialogForRelease().getByRole("button", { name: "Confirm release" })).toBeEnabled();
  });

  it("carries the criteria ticked while reviewing into the release dialog", async () => {
    loadCriteria = async () => ({ testCases: approvedCases });
    const base = request.getMockImplementation()!;
    request.mockImplementation(async (query: string, variables?: unknown) => {
      const result = await base(query, variables);
      if (query.includes("query ReviewCriteria")) return loadCriteria();
      if (!query.includes("query IssueDetail") && !query.includes("query IssueActions")) return result;
      return { issue: { ...result.issue, category: "UI_UX", noExecutableTests: true } };
    });
    await openDeliveries();
    const list = within(await screen.findByRole("group", { name: "Acceptance criteria checklist" }));
    fireEvent.click(list.getByRole("checkbox", { name: /Normal sum/ }));
    fireEvent.click(list.getByRole("checkbox", { name: /Zero input/ }));
    await act(async () => { fireEvent.click(releaseButton()); });
    expect(await dialogForRelease().findByRole("checkbox", { name: /positive integers/ })).toBeChecked();
    expect(dialogForRelease().getByRole("checkbox", { name: /zero input/ })).toBeChecked();
    expect(dialogForRelease().getByRole("button", { name: "Confirm release" })).toBeEnabled();
  });

  it("blocks release while loading or after failure, and allows retry for a legacy issue", async () => {
    let rejectCriteria: (reason: Error) => void = () => undefined;
    loadCriteria = () => new Promise((_, reject) => { rejectCriteria = reject; });
    await openDeliveries();
    await act(async () => { fireEvent.click(releaseButton()); });
    const dialog = dialogForRelease();
    const confirm = dialog.getByRole("button", { name: "Confirm release" });
    expect(dialog.getByRole("status")).toHaveTextContent("Loading approved criteria");
    expect(confirm).toBeDisabled();
    await act(async () => { rejectCriteria(new Error("Network failure")); });
    expect(dialog.getByRole("alert")).toHaveTextContent("Could not load approved criteria");
    expect(confirm).toBeDisabled();
    fireEvent.click(confirm);
    expect(send).not.toHaveBeenCalled();
    loadCriteria = async () => ({ testCases: [] });
    await act(async () => { fireEvent.click(dialog.getByRole("button", { name: "Retry" })); });
    expect(dialog.getByRole("status")).toHaveTextContent("No approved criteria are on file");
    expect(confirm).toBeEnabled();
    await act(async () => { fireEvent.click(confirm); });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("confirms the exact payout and fee before releasing the version on screen", async () => {
    await openDeliveries();
    await act(async () => { fireEvent.click(releaseButton()); });
    const dialog = screen.getByRole("dialog", { name: "Release payment" });
    expect(within(dialog).getByText(`${hashSeen.slice(0, 10)}…${hashSeen.slice(-6)}`)).toBeInTheDocument();
    expect(within(dialog).getByTestId("release-developer")).toHaveTextContent("100 USDC");
    expect(within(dialog).getByTestId("release-fee")).toHaveTextContent("10 USDC");
    expect(within(dialog).getByText("Platform fee (10%)")).toBeInTheDocument();
    expect(within(dialog).getByTestId("release-total")).toHaveTextContent("110 USDC");
    expect(request).not.toHaveBeenCalledWith(expect.stringContaining("mutation PrepareRelease"), expect.anything());
    expect(send).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(within(dialog).getByRole("button", { name: "Confirm release" })); });
    expect(request).toHaveBeenCalledWith(expect.stringContaining("mutation PrepareRelease"), { id: "issue", deliveryHash: hashSeen });
    expect(send).toHaveBeenCalledWith([prepared], expect.any(Function), session.user.walletAddress);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(await screen.findByTestId("transaction-status")).toHaveTextContent("Sent");
  });

  it("cancelling the dialog sends nothing", async () => {
    await openDeliveries();
    await act(async () => { fireEvent.click(releaseButton()); });
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  it("focuses the dialog on open so Escape closes it", async () => {
    await openDeliveries();
    await act(async () => { fireEvent.click(releaseButton()); });
    const cancel = within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" });
    expect(document.activeElement).toBe(cancel);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  it("locks stale release and requires the client to check the criteria on the new delivery", async () => {
    loadCriteria = async () => ({ testCases: [approvedCases[0]!] });
    await openDeliveries();
    releaseError = new GraphQLRequestError({ message: "A newer Submission was made. Refresh and review it before releasing", extensions: { code: "DELIVERY_CHANGED" } });
    submissions = [delivery("new", hashNew), delivery("seen", hashSeen, "SUPERSEDED"), delivery("old", hashOld, "SUPERSEDED")];
    await act(async () => { fireEvent.click(releaseButton()); });
    fireEvent.click(await dialogForRelease().findByRole("checkbox"));
    await act(async () => { fireEvent.click(dialogForRelease().getByRole("button", { name: "Confirm release" })); });
    expect(send).not.toHaveBeenCalled();
    expect(screen.getByText("The developer submitted a new version. Review it before releasing.")).toBeInTheDocument();
    expect(releaseButton()).toBeDisabled();
    releaseError = null;
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Open the new version" })); });
    expect(screen.queryByText("The developer submitted a new version. Review it before releasing.")).toBeNull();
    expect(releaseButton()).toBeEnabled();
    await act(async () => { fireEvent.click(releaseButton()); });
    const freshCriterion = await dialogForRelease().findByRole("checkbox");
    expect(freshCriterion).not.toBeChecked();
    const confirm = dialogForRelease().getByRole("button", { name: "Confirm release" });
    expect(confirm).toBeDisabled();
    fireEvent.click(freshCriterion);
    await act(async () => { fireEvent.click(confirm); });
    expect(request).toHaveBeenCalledWith(expect.stringContaining("mutation PrepareRelease"), { id: "issue", deliveryHash: hashNew });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("locks release when a new version arrives over the socket", async () => {
    await openDeliveries();
    expect(releaseButton()).toBeEnabled();
    submissions = [delivery("new", hashNew), delivery("seen", hashSeen, "SUPERSEDED"), delivery("old", hashOld, "SUPERSEDED")];
    await act(async () => { socketHandlers.get("escrow:invalidate")?.(); });
    expect(await screen.findByText("The developer submitted a new version. Review it before releasing.")).toBeInTheDocument();
    expect(releaseButton()).toBeDisabled();
  });

  it("locks an open release dialog when a new version arrives", async () => {
    await openDeliveries();
    await act(async () => { fireEvent.click(releaseButton()); });
    submissions = [delivery("new", hashNew), delivery("seen", hashSeen, "SUPERSEDED"), delivery("old", hashOld, "SUPERSEDED")];
    await act(async () => { socketHandlers.get("escrow:invalidate")?.(); });
    await screen.findByText("The developer submitted a new version. Review it before releasing.");
    const confirm = screen.queryByRole("button", { name: "Confirm release" });
    if (confirm) fireEvent.click(confirm);
    expect(confirm === null || (confirm as HTMLButtonElement).disabled).toBe(true);
    expect(send).not.toHaveBeenCalled();
  });

  it("warns that a dispute freezes the escrow", async () => {
    await openDeliveries();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Raise dispute" })); });
    fireEvent.change(screen.getByPlaceholderText(/What was agreed/), { target: { value: "The delivery does not meet the agreed scope." } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Confirm dispute" })); });
    const dialog = screen.getByRole("dialog", { name: "Freeze escrow and raise dispute" });
    expect(within(dialog).getByText(/freezes the escrow/i)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus();
    expect(send).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(send).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Confirm dispute" })); });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Freeze and raise dispute" })); });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("stops Accept settlement when the proposal changed since the page loaded (US-202)", async () => {
    let proposal = 5000;
    const base = request.getMockImplementation()!;
    request.mockImplementation(async (query: string, variables?: unknown) => {
      if (query.includes("prepareAcceptSettlement")) return { prepareAcceptSettlement: { ...prepared, method: "acceptSettlement" } };
      const result = await base(query, variables);
      if (!query.includes("query IssueDetail") && !query.includes("query IssueActions")) return result;
      return { issue: { ...result.issue, status: "DISPUTED", viewerCapabilities: { canAcceptSettlement: true }, escrow: { amountRaw: "100000000", settlementClientBps: proposal, availableActions: [{ action: "acceptSettlement", reasonDisabled: null }] } } };
    });
    await openDeliveries();
    const accept = await screen.findByRole("button", { name: "Accept settlement" });
    expect(screen.getByRole("group", { name: "Proposed split" }).textContent).toContain("Client 55 USDC");
    proposal = 0;
    await act(async () => { fireEvent.click(accept); });
    expect(request.mock.calls.some(([query]) => String(query).includes("prepareAcceptSettlement"))).toBe(false);
    expect(useToastStore.getState().items.some((item) => item.kind === "error" && item.message.startsWith("The proposal changed"))).toBe(true);
    expect(screen.getByRole("group", { name: "Proposed split" }).textContent).toContain("Client 0 USDC");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Accept settlement" })); });
    expect(request.mock.calls.some(([query]) => String(query).includes("prepareAcceptSettlement"))).toBe(true);
  });

  it("warns that requested changes do not stop the review timer", async () => {
    await openDeliveries();
    expect(screen.getByRole("note")).toHaveTextContent("Requesting changes does not stop the review timer. To hold payment, open a Dispute before the review deadline.");
    expect(screen.getByRole("note")).toHaveClass("banner", "bn-warn");
  });
});
