import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { IssueDetailView } from "../components/marketplace/issue-detail-view";
import { UiPreferencesProvider } from "../lib/ui-preferences";

const { request, send, push, session } = vi.hoisted(() => ({
  request: vi.fn(),
  send: vi.fn(),
  push: vi.fn(),
  session: { user: null as { id: string; role: string; walletAddress: string } | null },
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }), usePathname: () => "/issues/issue", useSearchParams: () => new URLSearchParams() }));
vi.mock("../lib/graphql-client", async (original) => ({ ...await original<object>(), graphqlRequest: request }));
vi.mock("../lib/store/use-auth-store", () => ({ useAuthStore: (selector: (state: typeof session) => unknown) => selector(session) }));
vi.mock("../lib/web3/send-prepared", () => ({ sendPreparedCalls: send }));
vi.mock("../lib/web3/funding-intent", () => ({ signFundingIntent: async () => ({ signature: "0xsig", nonce: "1", intentExpiry: "2" }) }));
vi.mock("socket.io-client", () => ({ io: () => ({ emit: vi.fn(), on: vi.fn(), disconnect: vi.fn() }) }));
vi.mock("../components/issues/source-panel", () => ({ SourcePanel: () => null }));
vi.mock("../components/issues/test-case-panel", () => ({ TestCasePanel: () => null }));
vi.mock("../components/issues/test-run-panel", () => ({ TestRunPanel: () => null }));
vi.mock("../components/marketplace/issue-comments", () => ({ IssueComments: () => null }));
vi.mock("../components/chat/chat-room", () => ({ IssueChatRoom: () => null }));

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const inFuture = (ms: number) => new Date(Date.now() + ms + 60_000).toISOString();
const wallet = "0x1111111111111111111111111111111111111111";
const person = (id: string) => ({ id, name: id, walletAddress: wallet, reputationScore: 0, isGithubVerified: false });
const applicant = (id: string, extra: object = {}) => ({ id, status: "PENDING", message: "I can fix it.", createdAt: "2026-11-18T00:00:00Z", developer: person(id), ...extra });
const submission = { id: "submission", status: "SUBMITTED", onChain: true, deliveryHash: "0xdelivery", description: "Fixed the sum.", submittedAt: "2026-11-28T00:00:00Z", reviewedAt: null, reviewNotes: null, developer: { name: "developer", walletAddress: "0x2" } };
const enabled = (action: string, enabledAt: string | null = null) => ({ action, enabledAt, reasonDisabled: null });
const disabled = (action: string, enabledAt: string | null = null) => ({ action, enabledAt, reasonDisabled: "The deadline has not been reached" });
const escrow = (extra: object = {}) => ({
  amountRaw: "100000000", phase: "FUNDED", resolutionKind: "NONE", settlementProposer: null, settlementClientBps: null, clientAmountRaw: null, developerAmountRaw: null,
  deliveryDeadline: inFuture(5 * DAY), reviewDeadline: inFuture(5 * DAY), deliveryHash: null, availableActions: [], ...extra,
});

let issue: Record<string, unknown>;
const signIn = (id: string, role = "DEVELOPER") => { session.user = { id, role, walletAddress: wallet }; };

beforeEach(() => {
  push.mockReset(); send.mockReset(); send.mockResolvedValue(undefined); request.mockReset();
  session.user = null;
  issue = {
    id: "issue", title: "Fix addition", description: "Fix the sum function.", category: "FEATURE", status: "OPEN", noExecutableTests: true,
    bountyAmount: { formatted: "100", raw: "100000000", decimals: 6 }, clientId: "client", developerId: null, client: person("client"), developer: null,
    token: { symbol: "USDC", name: "USD Coin" }, requiredSkills: [], createdAt: "2026-11-17T00:00:00Z", viewCount: 0, attachments: [],
    viewerCapabilities: {}, escrow: null, ownerApplications: [], viewerApplication: null, reservation: null, viewerSubmissions: [],
  };
  request.mockImplementation(async (query: string) => {
    if (query.includes("query IssueDetail") || query.includes("query IssueActions")) return { issue };
    if (query.includes("mutation SelectDeveloper")) return { selectDeveloper: { id: "reservation", amountRaw: "100000000", expiresAt: inFuture(DAY) } };
    if (query.includes("query Reservation")) return { reservation: { id: "reservation", clientWallet: "0x1", developerWallet: "0x2" } };
    if (query.includes("mutation PrepareDeposit")) return { prepareEscrowDeposit: { steps: [{ intentId: "deposit" }] } };
    if (query.includes("prepareClaimReviewTimeout")) return { prepareClaimReviewTimeout: { intentId: "claim" } };
    if (query.includes("UnreadMessages")) return { unreadMessageCount: 0 };
    if (query.includes("UnreadDiscussion")) return { unreadNotificationIds: [] };
    if (query.includes("MyTransactions")) return { myTransactions: [] };
    if (query.includes("TaskSubmissions")) return { submissions: [] };
    return {};
  });
});
afterEach(() => { cleanup(); window.history.replaceState(null, "", "/"); });

async function show(language: "en" | "vi" = "en") {
  await act(async () => {
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><UiPreferencesProvider initialLanguage={language}><IssueDetailView issueId="issue" /></UiPreferencesProvider></QueryClientProvider>);
  });
  await screen.findByRole("heading", { level: 1, name: "Fix addition" });
  return screen.getByRole("region", { name: language === "vi" ? "Bước tiếp theo" : "Next step" });
}
const buttons = (card: HTMLElement) => within(card).queryAllByRole("button").map((button) => button.textContent);

describe("next step card", () => {
  it("says the same things in Vietnamese as the proposal", async () => {
    signIn("client", "CLIENT");
    issue = { ...issue, ownerApplications: [applicant("a"), applicant("b"), applicant("c")], viewerCapabilities: { canSelect: true } };
    let card = await show("vi");
    expect(card).toHaveTextContent("Chọn một người để bắt đầu. Bạn sẽ nạp 110 USDC, gồm 10 USDC phí.");
    expect(buttons(card)).toEqual(["Xem ứng viên"]);
    cleanup();

    signIn("developer");
    issue = { ...issue, status: "AWAITING_FUNDING", ownerApplications: [], reservation: { id: "reservation", status: "AWAITING_FUNDING", amountRaw: "100000000", expiresAt: inFuture(18 * HOUR) } };
    card = await show("vi");
    expect(card).toHaveTextContent("Đang đợi khách hàng nạp tiền, còn 18 giờ. Chưa nên bắt đầu làm.");
    expect(buttons(card)).toEqual([]);
    cleanup();

    const deadline = inFuture(5 * DAY);
    issue = { ...issue, status: "IN_PROGRESS", developerId: "developer", developer: person("developer"), reservation: null, viewerCapabilities: { canSubmit: true }, escrow: escrow({ deliveryDeadline: deadline, availableActions: [enabled("submitWork")] }) };
    card = await show("vi");
    expect(card).toHaveTextContent(`100 USDC đã được khóa. Nộp bài trước ${new Date(deadline).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" })}.`);
    expect(buttons(card)).toEqual(["Nộp bài"]);
    cleanup();

    signIn("client", "CLIENT");
    issue = { ...issue, viewerCapabilities: { canRelease: true }, viewerSubmissions: [submission], escrow: escrow({ deliveryHash: "0xdelivery", availableActions: [enabled("releaseFunds")] }) };
    card = await show("vi");
    expect(card).toHaveTextContent("Bạn còn 5 ngày để nghiệm thu. Quá hạn, lập trình viên được tự nhận tiền.");
    expect(buttons(card)).toEqual(["Xem bài nộp"]);
  });

  it.each([
    ["a visitor who is signed out", null, {}, "Connect your wallet to apply. You receive 100 USDC once the client approves your work.", ["Apply"]],
    ["a developer who can apply", "other", { viewerCapabilities: { canApply: true } }, "You receive 100 USDC once the client approves your work.", ["Apply"]],
    ["an applicant", "other", { viewerApplication: { id: "app", status: "PENDING" } }, "Your application is in. Waiting for the client to choose.", []],
    ["a rejected applicant", "other", { viewerApplication: { id: "app", status: "REJECTED" } }, "The client did not select you for this bounty.", ["Browse open bounties"]],
    ["another developer during funding", "other", { status: "AWAITING_FUNDING" }, "The client has selected a developer and is funding the bounty.", []],
    ["the client without applicants", "client", {}, "Wait for applicants, then select a developer.", []],
    ["the client after the application deadline", "client", { expiresAt: "2026-01-01T00:00:00Z", ownerApplications: [applicant("a")] }, "The application deadline has passed", []],
    ["the client whose applicant reuses a fix", "client", { ownerApplications: [applicant("a", { reuseOfIssueId: "old" })] }, "Each applicant shows the amount you would deposit.", ["View applicants"]],
    ["the client who has to fund", "client", { status: "AWAITING_FUNDING", viewerCapabilities: { canFund: true }, reservation: { id: "r", status: "AWAITING_FUNDING", amountRaw: "50000000", expiresAt: inFuture(18 * HOUR) } }, "Deposit 55 USDC within 18 hours, including the 5 USDC fee.", ["Fund escrow"]],
    ["the client who missed the funding window", "client", { status: "AWAITING_FUNDING", reservation: { id: "r", status: "AWAITING_FUNDING", amountRaw: "100000000", expiresAt: "2026-01-01T00:00:00Z" } }, "No money was taken.", []],
    ["the selected developer after the funding window", "developer", { status: "AWAITING_FUNDING", reservation: { id: "r", status: "AWAITING_FUNDING", amountRaw: "100000000", expiresAt: "2026-01-01T00:00:00Z" } }, "Do not start working.", []],
    ["anyone after a cancellation", "other", { status: "CANCELLED" }, "This bounty was cancelled.", []],
  ])("guides %s", async (_who, id, extra, text, actions) => {
    if (id) signIn(id, id === "client" ? "CLIENT" : "DEVELOPER");
    issue = { ...issue, ...extra };
    const card = await show();
    expect(card).toHaveTextContent(text);
    expect(buttons(card)).toEqual(actions);
  });

  it.each([
    ["the client while the developer works", "client", {}, {}, "The developer is working and has 5 days left to deliver.", []],
    ["the client after a missed deadline", "client", { availableActions: [enabled("claimMissedDeliveryRefund")] }, { canClaimMissedDeliveryRefund: true }, "You can take back 110 USDC, fee included.", ["Claim missed-delivery refund"]],
    ["the developer after a missed deadline", "developer", { availableActions: [disabled("submitWork"), enabled("claimMissedDeliveryRefund")] }, { canClaimMissedDeliveryRefund: true }, "The client can now take the money back.", []],
    ["the developer waiting for a review", "developer", { deliveryHash: "0xdelivery", availableActions: [enabled("submitWork"), disabled("claimReviewTimeout")] }, { canSubmit: true }, "If they do nothing within 5 days, you can collect 100 USDC yourself.", []],
    ["the developer after the review window", "developer", { deliveryHash: "0xdelivery", availableActions: [enabled("claimReviewTimeout")] }, { canClaimReviewTimeout: true }, "The client did not review in time. You can collect 100 USDC now.", ["Claim review timeout"]],
    ["the client after the review window", "client", { deliveryHash: "0xdelivery", availableActions: [enabled("releaseFunds"), enabled("claimReviewTimeout")] }, { canRelease: true, canClaimReviewTimeout: true }, "Your review time is over, so the developer can collect 100 USDC.", ["Review delivery"]],
    ["the client who received a proposal", "client", { settlementProposer: "0x2", settlementClientBps: 3000, availableActions: [enabled("acceptSettlement")] }, { canAcceptSettlement: true }, "you get 33 USDC and they get 70 USDC", ["See the proposal"]],
    ["the developer who received a proposal", "developer", { settlementProposer: "0x1", settlementClientBps: 3000, availableActions: [enabled("acceptSettlement")] }, { canAcceptSettlement: true }, "you get 70 USDC and they get 33 USDC", ["See the proposal"]],
    ["someone else", "other", {}, {}, "A developer is already working on this bounty.", ["Browse open bounties"]],
  ])("guides %s", async (_who, id, onChain, capabilities, text, actions) => {
    signIn(id, id === "client" ? "CLIENT" : "DEVELOPER");
    issue = { ...issue, status: "IN_PROGRESS", developerId: "developer", developer: person("developer"), viewerCapabilities: capabilities, escrow: escrow(onChain) };
    const card = await show();
    expect(card).toHaveTextContent(text);
    expect(buttons(card)).toEqual(actions);
  });

  it("asks the developer for a new version after a change request and warns the client that the clock still runs", async () => {
    signIn("developer");
    issue = { ...issue, status: "IN_PROGRESS", developerId: "developer", developer: person("developer"), viewerCapabilities: { canSubmit: true }, viewerSubmissions: [{ ...submission, reviewNotes: "Add a test." }], escrow: escrow({ deliveryHash: "0xdelivery", availableActions: [enabled("submitWork")] }) };
    let card = await show();
    expect(card).toHaveTextContent("The client asked for changes. Submit a new version before");
    expect(buttons(card)).toEqual(["Submit work"]);
    cleanup();
    signIn("client", "CLIENT");
    card = await show();
    expect(card).toHaveTextContent("You asked for changes. The developer can still collect the payment in 5 days");
  });

  it.each([
    ["the side that has to answer", "client", "DISPUTED", [enabled("submitCounterpartyEvidence"), disabled("postInitialRuling", inFuture(2 * DAY)), disabled("finalizeArbiterTimeoutSplit", inFuture(29 * DAY))], { canSubmitEvidence: true }, "Send your side within 2 days.", ["Send my side"]],
    ["the side that already answered", "developer", "DISPUTED", [disabled("postInitialRuling", inFuture(2 * DAY)), disabled("finalizeArbiterTimeoutSplit", inFuture(29 * DAY))], {}, "If there is no ruling within 29 days, the money can be split in half.", []],
    ["either side when the arbiter is late", "developer", "DISPUTED", [enabled("finalizeArbiterTimeoutSplit")], { canFinalizeArbiterTimeoutSplit: true }, "the client gets 55 USDC and the developer gets 50 USDC", ["Split after arbiter timeout"]],
    ["the side that can challenge", "client", "INITIAL_RULING", [enabled("challengeRuling"), disabled("finalizeRuling", inFuture(6 * DAY))], { canChallengeRuling: true }, "If you disagree, challenge the ruling within 6 days.", ["See your options"]],
    ["the side that cannot challenge", "developer", "FINAL_RULING", [disabled("finalizeRuling", inFuture(20 * HOUR))], {}, "The money can be paid out in 20 hours.", []],
    ["either side once the ruling is final", "developer", "FINAL_RULING", [enabled("finalizeRuling")], { canFinalizeRuling: true }, "The ruling is final.", ["Finalize ruling"]],
    ["a bystander", "other", "DISPUTED", [disabled("finalizeArbiterTimeoutSplit", inFuture(29 * DAY))], {}, "This bounty is in dispute. The money is frozen until it is resolved.", []],
  ])("guides %s in a dispute", async (_who, id, phase, availableActions, capabilities, text, actions) => {
    signIn(id, id === "client" ? "CLIENT" : "DEVELOPER");
    issue = { ...issue, status: "DISPUTED", developerId: "developer", developer: person("developer"), viewerCapabilities: capabilities, escrow: escrow({ phase, deliveryHash: "0xdelivery", availableActions }) };
    const card = await show();
    expect(card).toHaveTextContent(text);
    expect(buttons(card)).toEqual(actions);
  });

  it("points an admin at the disputes page", async () => {
    signIn("admin", "ADMIN");
    issue = { ...issue, status: "DISPUTED", developerId: "developer", developer: person("developer"), escrow: escrow({ phase: "DISPUTED", availableActions: [enabled("postInitialRuling"), disabled("finalizeArbiterTimeoutSplit", inFuture(20 * DAY))] }) };
    const card = await show();
    expect(card).toHaveTextContent("Both sides are waiting for a ruling. 20 days left.");
    fireEvent.click(within(card).getByRole("button", { name: "Open disputes" }));
    expect(push).toHaveBeenCalledWith("/admin");
  });

  it.each([
    ["developer", { resolutionKind: "RELEASE", clientAmountRaw: "0", developerAmountRaw: "100000000" }, "This bounty is finished and 100 USDC is yours.", ["Open wallet"]],
    ["client", { resolutionKind: "RELEASE", clientAmountRaw: "0", developerAmountRaw: "100000000" }, "This bounty is finished. The developer was paid 100 USDC.", []],
    ["client", { resolutionKind: "MISSED_DELIVERY_REFUND", clientAmountRaw: "110000000", developerAmountRaw: "0" }, "This bounty is finished and 110 USDC is yours.", ["Open wallet"]],
    ["other", { resolutionKind: "RELEASE", clientAmountRaw: "0", developerAmountRaw: "100000000" }, "This bounty is finished.", []],
  ])("tells the %s how the bounty ended", async (id, onChain, text, actions) => {
    signIn(id, id === "client" ? "CLIENT" : "DEVELOPER");
    issue = { ...issue, status: "COMPLETED", developerId: "developer", developer: person("developer"), escrow: escrow({ phase: "RESOLVED", ...onChain }) };
    const card = await show();
    expect(card).toHaveTextContent(text);
    expect(buttons(card)).toEqual(actions);
  });

  it("runs a claim straight from the card and does not repeat it below", async () => {
    signIn("developer");
    issue = { ...issue, status: "IN_PROGRESS", developerId: "developer", developer: person("developer"), viewerCapabilities: { canClaimReviewTimeout: true, canProposeSettlement: true }, escrow: escrow({ deliveryHash: "0xdelivery", availableActions: [enabled("proposeSettlement"), enabled("claimReviewTimeout")] }) };
    await show();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Claim review timeout" })); });
    expect(send).toHaveBeenCalledWith([{ intentId: "claim" }], expect.any(Function), wallet);
  });
});

describe("bounty progress", () => {
  it.each([
    ["OPEN", null, "Select"],
    ["AWAITING_FUNDING", null, "Fund"],
    ["IN_PROGRESS", escrow(), "Deliver"],
    ["IN_PROGRESS", escrow({ deliveryHash: "0xdelivery" }), "Review"],
    ["DISPUTED", escrow({ deliveryHash: "0xdelivery", phase: "DISPUTED" }), "Dispute"],
  ])("marks the current stage of %s", async (status, onChain, current) => {
    issue = { ...issue, status, escrow: onChain };
    await show();
    const steps = within(screen.getByRole("list", { name: "Bounty progress" })).getAllByRole("listitem");
    expect(steps).toHaveLength(6);
    expect(steps.find((step) => step.getAttribute("aria-current") === "step")).toHaveTextContent(current);
  });

  it("does not claim a delivery was reviewed when the money was refunded", async () => {
    issue = { ...issue, status: "COMPLETED", escrow: escrow({ phase: "RESOLVED", resolutionKind: "MISSED_DELIVERY_REFUND", clientAmountRaw: "110000000", developerAmountRaw: "0" }) };
    await show();
    const steps = within(screen.getByRole("list", { name: "Bounty progress" })).getAllByRole("listitem");
    expect(steps.map((step) => step.className)).toEqual(["done", "done", "done", "", "", "done"]);
    expect(steps[5]).toHaveTextContent("Refunded");
  });
});

describe("funding confirmation", () => {
  const calls = (name: string) => request.mock.calls.filter(([query]) => String(query).includes(name));

  it("shows the exact amounts and asks nothing of the wallet until the client confirms", async () => {
    signIn("client", "CLIENT");
    issue = { ...issue, ownerApplications: [applicant("a")], viewerCapabilities: { canSelect: true } };
    await show();
    fireEvent.click(screen.getByRole("button", { name: "Select developer" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByTestId("fund-reward")).toHaveTextContent(/^100 USDC$/);
    expect(within(dialog).getByTestId("fund-fee")).toHaveTextContent(/^10 USDC$/);
    expect(within(dialog).getByTestId("fund-total")).toHaveTextContent(/^110 USDC$/);
    expect(dialog).toHaveTextContent("up to 3 times");
    expect(dialog).toHaveTextContent("24 hours");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(calls("mutation SelectDeveloper")).toHaveLength(0);
    expect(send).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Select developer" }));
    await act(async () => { fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Continue to wallet" })); });
    expect(calls("mutation SelectDeveloper")[0]![1]).toMatchObject({ issue: "issue", application: "a" });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("uses the reuse price for an applicant who reuses a fix", async () => {
    signIn("client", "CLIENT");
    issue = { ...issue, ownerApplications: [applicant("a", { reuseOfIssueId: "old" })], viewerCapabilities: { canSelect: true } };
    await show();
    fireEvent.click(screen.getByRole("button", { name: "Select developer" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByTestId("fund-reward")).toHaveTextContent(/^50 USDC$/);
    expect(within(dialog).getByTestId("fund-total")).toHaveTextContent(/^55 USDC$/);
  });

  it("shows the time left when only the funding is missing", async () => {
    signIn("client", "CLIENT");
    issue = { ...issue, status: "AWAITING_FUNDING", viewerCapabilities: { canFund: true }, reservation: { id: "reservation", status: "AWAITING_FUNDING", amountRaw: "100000000", expiresAt: inFuture(18 * HOUR) } };
    const card = await show();
    fireEvent.click(within(card).getByRole("button", { name: "Fund escrow" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("18 hours");
    expect(send).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(within(dialog).getByRole("button", { name: "Continue to wallet" })); });
    expect(calls("mutation SelectDeveloper")).toHaveLength(0);
    expect(send).toHaveBeenCalledTimes(1);
  });
});

describe("money actions explain their outcome", () => {
  const inProgress = (capabilities: object, onChain: object) => {
    signIn("client", "CLIENT");
    issue = { ...issue, status: "IN_PROGRESS", developerId: "developer", developer: person("developer"), viewerCapabilities: capabilities, escrow: escrow(onChain) };
  };

  it("shows what each side gets while the client types a share, and blocks an impossible share", async () => {
    inProgress({ canProposeSettlement: true }, { availableActions: [enabled("proposeSettlement")] });
    await show();
    const actions = screen.getByRole("region", { name: "Escrow actions" });
    expect(actions).toHaveTextContent("The client gets 55 USDC, the developer gets 50 USDC and the platform fee is 5 USDC.");
    fireEvent.change(screen.getByLabelText("Client share (%)"), { target: { value: "33.33" } });
    expect(actions).toHaveTextContent("The client gets 36.663 USDC, the developer gets 66.67 USDC and the platform fee is 6.667 USDC.");
    for (const value of ["101", "-1", ""]) {
      fireEvent.change(screen.getByLabelText("Client share (%)"), { target: { value } });
      expect(screen.getByRole("button", { name: "Propose settlement" })).toBeDisabled();
      expect(actions).toHaveTextContent("Enter a share between 0 and 100.");
    }
  });

  it("shows the split behind a proposal the other side made", async () => {
    inProgress({ canAcceptSettlement: true }, { settlementProposer: "0x2", settlementClientBps: 10000, availableActions: [enabled("acceptSettlement")] });
    await show();
    expect(screen.getByRole("region", { name: "Escrow actions" })).toHaveTextContent("The client gets 110 USDC, the developer gets 0 USDC and the platform fee is 0 USDC.");
  });

  it("says how the arbiter split the money before the ruling is paid out", async () => {
    signIn("developer");
    issue = { ...issue, status: "DISPUTED", developerId: "developer", developer: person("developer"), viewerCapabilities: { canFinalizeRuling: true }, escrow: escrow({ phase: "FINAL_RULING", rulingClientBps: 2500, availableActions: [enabled("finalizeRuling")] }) };
    const card = await show();
    expect(card).toHaveTextContent("The client gets 27.5 USDC, the developer gets 75 USDC and the platform fee is 7.5 USDC.");
  });

  it("keeps the hash inside a collapsed technical section", async () => {
    inProgress({}, { deliveryHash: "0xdelivery" });
    issue = { ...issue, viewerSubmissions: [submission] };
    await show();
    fireEvent.click(screen.getByRole("tab", { name: /Delivery/ }));
    const details = screen.getByText("0xdelivery").closest("details")!;
    expect(details).not.toHaveAttribute("open");
    expect(within(details).getByText("Technical details")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: /Escrow terms/ }));
    expect(screen.getByText("BR-issue", { selector: "dd" }).closest("details")).not.toHaveAttribute("open");
  });

  it.each([["OPEN", true], ["IN_PROGRESS", true], ["COMPLETED", false], ["CANCELLED", false]])("shows the missing checks warning on %s: %s", async (status, visible) => {
    signIn("other");
    issue = { ...issue, status };
    await show();
    expect(screen.queryAllByText("This bounty has no automated checks.")).toHaveLength(visible ? 1 : 0);
  });
});
