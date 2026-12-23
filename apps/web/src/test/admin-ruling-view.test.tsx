import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { AdminView } from "../components/admin/admin-view";

const { request, state, send, nav } = vi.hoisted(() => ({
  request: vi.fn(), send: vi.fn(), nav: { params: new URLSearchParams("tab=disputes&dispute=dispute") },
  state: { user: { id: "admin", role: "ADMIN", walletAddress: "0xAbC0000000000000000000000000000000000001" }, status: "authenticated" },
}));
vi.mock("../lib/web3/send-prepared", () => ({ walletSigner: async () => ({ sendTransaction: send }) }));
vi.mock("../lib/graphql-client", () => ({ graphqlRequest: request }));
vi.mock("next/navigation", () => ({ useSearchParams: () => nav.params, usePathname: () => "/admin" }));
const openTab = (query: string) => { nav.params = new URLSearchParams(query); };
beforeEach(() => openTab("tab=disputes&dispute=dispute"));
vi.mock("../lib/store/use-auth-store", () => ({
  useAuthStore: (select: (state: unknown) => unknown) => select(state),
}));
vi.mock("../lib/ui-preferences", () => ({ useUiPreferences: () => ({ t: (key: string) => key }) }));

it.each([
  ["DISPUTED", "INITIAL", false],
  ["CHALLENGED", "FINAL", false],
  ["INITIAL_RULING", null, false],
  ["DISPUTED", "INITIAL", true],
] as const)(
  "offers the appropriate ruling in phase %s",
  async (phase, kind, tooEarly) => {
    request.mockReset();
    request.mockImplementation(async (query: string) => {
      if (query.includes("AdminDisputes")) return { adminDisputes: [{
        id: "dispute", issueId: "task", status: phase === "CHALLENGED" ? "CHALLENGED" : "OPEN",
        reason: "Dispute fixture", escrowPhase: phase, rulingOpensAt: tooEarly ? "2098-01-01T00:00:00Z" : "2026-01-01T00:00:00Z", rulingClosesAt: "2099-01-01T00:00:00Z",
      }] };
      if (query.includes("AdminStats")) return { adminStats: { users: 0, openTasks: 0, activeTasks: 0, completedTasks: 0, openDisputes: 0, completedBounties: [] } };
      if (query.includes("AdminIssues")) return { adminIssues: [] };
      if (query.includes("AdminUsers")) return { adminUsers: [] };
      if (query.includes("AdminReports")) return { adminReports: [] };
      return { draftRuling: { decisionHash: "hash", safeTransactionJson: "{}" } };
    });
    render(<AdminView />);
    await screen.findByText("Dispute fixture");
    if (!kind) {
      expect(screen.queryByRole("button", { name: "Draft ruling" })).toBeNull();
      return;
    }
    fireEvent.change(screen.getByPlaceholderText(/rationale for the ruling/i), { target: { value: "A sufficiently detailed explanation" } });
    const draftButton = screen.getByRole("button", { name: "Draft ruling" });
    if (tooEarly) {
      expect(screen.getByText(/Ruling window opens at/)).toBeInTheDocument();
      expect(draftButton).toBeDisabled();
      return;
    }
    fireEvent.click(draftButton);
    await waitFor(() => expect(request).toHaveBeenCalledWith(expect.stringContaining("mutation DraftRuling"), expect.objectContaining({ kind })));
  },
);

it("renders version 2 and legacy reports and polls pending disputes until completion", async () => {
  vi.useFakeTimers();
  try {
    const report = {
      version: 2, summary: "Reviewers assessed the delivery", suggestedClientBps: 3250, confidenceScore: 0.82,
      degraded: true, splitDecision: true, findings: [], missingEvidence: ["Test logs"], questionsForAdmin: ["Was the patch reproduced?"],
      disagreements: [{ topic: "Coverage", reviewerA: "Complete", reviewerB: "Partial", resolution: "Check the boundary cases" }],
      reviews: [
        { label: "A", report: { criteria: [{ id: "AC-1", verdict: "met", note: "CSV exported" }] } },
        { label: "B", report: null, error: "Unavailable" },
      ],
    };
    let polls = 0;
    request.mockReset().mockImplementation(async (query: string) => {
      if (query.includes("AdminDisputes")) {
        polls++;
        return { adminDisputes: [
          { id: "d1", issueId: "i1", reason: "First dispute", status: "OPEN", aiStatus: polls === 1 ? "QUEUED" : polls === 2 ? "ANALYZING" : "COMPLETED",
            aiReport: polls > 2 ? JSON.stringify(report) : null },
          { id: "d2", issueId: "i2", reason: "Second dispute", status: "OPEN", aiReport: JSON.stringify({ summary: "Earlier report", findings: [{ finding: "Legacy finding" }] }) },
        ] };
      }
      return { adminStats: { users: 0, openTasks: 0, activeTasks: 0, completedTasks: 0, openDisputes: 2, completedBounties: [] }, adminUsers: [], adminIssues: [], adminReports: [] };
    });
    openTab("tab=disputes&dispute=d1");
    await act(async () => { render(<AdminView />); });
    expect(screen.getByText(/QUEUED/)).toBeInTheDocument();
    expect(screen.getByText("Queue AI analysis")).toBeDisabled();
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(screen.getByText(/ANALYZING/)).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(5000));
    for (const text of ["Reviewers assessed the delivery", "One reviewer missing", "Reviewers disagree", "Reviewer A", "Reviewer B", "AC-1", "CSV exported",
      "Check the boundary cases", "Test logs", "Was the patch reproduced?", "32.50% client", "67.50% developer", "82% confidence"]) {
      expect(screen.getByText(text)).toBeInTheDocument();
    }
    expect(screen.getAllByText("Re-run AI analysis")).toHaveLength(1);
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(polls).toBe(3);
  } finally {
    vi.useRealTimers();
  }
});

it("shows a legacy single-model report", async () => {
  request.mockReset().mockImplementation(rulingRequest("0xABC0000000000000000000000000000000000001", { aiReport: JSON.stringify({ summary: "Earlier report", findings: [{ finding: "Legacy finding" }] }) }));
  render(<AdminView />);
  expect(await screen.findByText("Earlier report")).toBeInTheDocument();
  expect(screen.getByText("Legacy finding")).toBeInTheDocument();
});

const drafted = { decisionHash: "hash", safeTransactionJson: "{}", to: "0xescrow", data: "0xdeadbeef" };
const rulingRequest = (arbiter: string, extra: object = {}) => async (query: string) => {
  if (query.includes("AdminDisputes")) return { adminDisputes: [{
    id: "dispute", issueId: "task", status: "OPEN", reason: "Dispute fixture", escrowPhase: "DISPUTED", arbiter,
    rulingOpensAt: "2026-01-01T00:00:00Z", rulingClosesAt: "2099-01-01T00:00:00Z", ...extra,
  }] };
  if (query.includes("AdminStats")) return { adminStats: { users: 0, openTasks: 0, activeTasks: 0, completedTasks: 0, openDisputes: 0, completedBounties: [] } };
  if (query.includes("AdminIssues")) return { adminIssues: [] };
  if (query.includes("AdminUsers")) return { adminUsers: [] };
  if (query.includes("AdminReports")) return { adminReports: [] };
  return { draftRuling: drafted };
};
const draftIt = async () => {
  render(<AdminView />);
  await screen.findByText("Dispute fixture");
  fireEvent.change(screen.getByPlaceholderText(/rationale for the ruling/i), { target: { value: "A sufficiently detailed explanation" } });
  fireEvent.click(screen.getByRole("button", { name: "Draft ruling" }));
};

it("sends the drafted ruling from the wallet when it is the arbiter", async () => {
  request.mockReset().mockImplementation(rulingRequest("0xABC0000000000000000000000000000000000001"));
  send.mockReset().mockResolvedValue({ hash: "0xtx", wait: async () => ({ status: 1 }) });
  await draftIt();
  fireEvent.click(await screen.findByRole("button", { name: "Send ruling from this wallet" }));
  await waitFor(() => expect(send).toHaveBeenCalledWith({ to: "0xescrow", data: "0xdeadbeef" }));
});

it("tells the admin which wallet is the arbiter when it is another wallet", async () => {
  request.mockReset().mockImplementation(rulingRequest("0x9965000000000000000000000000000000000002"));
  await draftIt();
  expect(await screen.findByText(/Arbiter is 0x9965.*connect that wallet or use the Safe JSON/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Send ruling from this wallet" })).toBeNull();
});

it("hides the ruling form and says why when the admin is a party to the task", async () => {
  request.mockReset().mockImplementation(rulingRequest("0xABC0000000000000000000000000000000000001", { adminIsParty: true }));
  render(<AdminView />);
  await screen.findByText("Dispute fixture");
  expect(screen.getByText(/another administrator must rule/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Draft ruling" })).toBeNull();
});

it("puts the delivered pull request link on the dispute card", async () => {
  request.mockReset().mockImplementation(rulingRequest("0xABC0000000000000000000000000000000000001", { pullRequestUrl: "https://github.com/acme/app/pull/5" }));
  render(<AdminView />);
  const link = await screen.findByRole("link", { name: /Open the delivered pull request/ });
  expect(link).toHaveAttribute("href", "https://github.com/acme/app/pull/5");
});

it.each([
  ["No draft", {}],
  ["Drafted, not on-chain", { latestDraft: { kind: "INITIAL", clientBps: 6000, rationale: "r", decisionHash: "0xaa" } }],
  ["Posted on-chain (hash matches)", { latestDraft: { kind: "INITIAL", clientBps: 6000, rationale: "r", decisionHash: "0xaa" }, latestRuling: { kind: "INITIAL", clientBps: 6000, decisionHash: "0xAA" } }],
  ["Drafted, not on-chain", { latestDraft: { kind: "INITIAL", clientBps: 6000, rationale: "r", decisionHash: "0xaa" }, latestRuling: { kind: "INITIAL", clientBps: 5000, decisionHash: "0xbb" } }],
] as const)("shows the ruling state %s after a reload", async (label, extra) => {
  request.mockReset().mockImplementation(rulingRequest("0xABC0000000000000000000000000000000000001", extra));
  render(<AdminView />);
  await screen.findByText("Dispute fixture");
  expect(screen.getByText(label)).toBeInTheDocument();
});

const days = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
const queue = async (query: string) => {
  if (query.includes("AdminDisputes")) return { adminDisputes: [
    { id: "far", issueId: "i1", status: "OPEN", reason: "Far dispute", escrowPhase: "DISPUTED", evidenceResponseDeadline: days(-1), rulingClosesAt: days(20), arbiterTimeoutAt: days(30) },
    { id: "none", issueId: "i3", status: "OPEN", reason: "Undated dispute" },
    { id: "near", issueId: "i2", status: "OPEN", reason: "Near dispute", escrowPhase: "DISPUTED", evidenceResponseDeadline: days(-2), rulingClosesAt: days(2), arbiterTimeoutAt: days(30) },
    { id: "done", issueId: "i4", status: "RESOLVED", reason: "Closed dispute", escrowPhase: "RESOLVED" },
  ] };
  return { adminStats: { users: 0, openTasks: 0, activeTasks: 0, completedTasks: 0, openDisputes: 3, completedBounties: [] }, adminUsers: [], adminIssues: [], adminReports: [] };
};

it("orders the dispute queue by the nearest deadline and warns when one is under 3 days away", async () => {
  openTab("tab=disputes");
  request.mockReset().mockImplementation(queue);
  render(<AdminView />);
  await screen.findByText("Near dispute");
  expect(screen.getAllByText(/ dispute$/).map((node) => node.textContent)).toEqual(["Near dispute", "Far dispute", "Undated dispute"]);
  expect(screen.getAllByText("Due within 3 days")).toHaveLength(1);
  expect(screen.getAllByText(/Ruling window closes/)).toHaveLength(2);
  expect(screen.getAllByRole("link", { name: "Open" })[0]).toHaveAttribute("href", "/admin?tab=disputes&dispute=near");
  fireEvent.click(screen.getByRole("button", { name: /Resolved/ }));
  expect(screen.getAllByText(/ dispute$/).map((node) => node.textContent)).toEqual(["Closed dispute"]);
});

it("lists every contract milestone on the dispute console", async () => {
  openTab("tab=disputes&dispute=near");
  request.mockReset().mockImplementation(queue);
  render(<AdminView />);
  await screen.findByText("Near dispute");
  for (const label of ["Evidence deadline", "Ruling window closes", "Auto 50/50 split"]) expect(screen.getByText(label)).toBeInTheDocument();
});

it("hides the AI analysis button on a resolved dispute", async () => {
  request.mockReset().mockImplementation(rulingRequest("0xABC0000000000000000000000000000000000001", { status: "RESOLVED" }));
  render(<AdminView />);
  await screen.findByText("Dispute fixture");
  expect(screen.queryByRole("button", { name: /AI analysis/ })).toBeNull();
});

it("says the AI is not configured when the analysis is unavailable", async () => {
  request.mockReset().mockImplementation(rulingRequest("0xABC0000000000000000000000000000000000001", { aiStatus: "UNAVAILABLE" }));
  render(<AdminView />);
  expect(await screen.findByText("AI is not configured on this server")).toBeInTheDocument();
});

const issuesRequest = (hidden: boolean, delay = false) => async (query: string) => {
  if (query.includes("AdminIssues")) {
    if (delay) await new Promise(() => {});
    return { adminIssues: [{ id: "i1", title: "Parser task", status: "OPEN", clientId: "c", hidden, createdAt: "2026-01-01T00:00:00Z" }] };
  }
  if (query.includes("AdminStats")) return { adminStats: { users: 0, openTasks: 0, activeTasks: 0, completedTasks: 0, openDisputes: 0, completedBounties: [] } };
  if (query.includes("AdminUsers")) return { adminUsers: [] };
  if (query.includes("AdminReports")) return { adminReports: [] };
  return { adminDisputes: [] };
};

it.each([[false, "Hide", "Unhide"], [true, "Unhide", "Hide"]] as const)("with hidden=%s shows only the %s button", async (hidden, shown, absent) => {
  openTab("tab=bounties");
  request.mockReset().mockImplementation(issuesRequest(hidden));
  render(<AdminView />);
  await screen.findByText("Parser task");
  expect(screen.getByRole("button", { name: shown })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: absent })).toBeNull();
});

it("shows a skeleton instead of the empty states while the data loads", async () => {
  openTab("tab=bounties");
  request.mockReset().mockImplementation(issuesRequest(false, true));
  const { container } = render(<AdminView />);
  await act(async () => {});
  expect(screen.queryByText("No tasks yet.")).toBeNull();
  expect(screen.queryByText(/0 matching accounts|matchingAccounts/)).toBeNull();
  expect(container.querySelectorAll(".animate-pulse").length).toBeGreaterThan(0);
});

it("opens the cited chat excerpt and suppresses stale recommendations", async () => {
  const { DisputeReport } = await import("../components/admin/dispute-report");
  const raw = JSON.stringify({
    version: 3,
    summary: "A deadline extension was requested.",
    generatedAt: "2026-12-14",
    chat: { total: 1, scanned: 1, events: [] },
    files: [],
    gaps: [],
    integrityConcerns: [],
    missingEvidence: [],
    findings: [{ kind: "CLAIM", side: "CLIENT", finding: "A request only", quote: "extend", evidenceId: "m1" }],
    sources: [{ id: "m1", type: "MESSAGE", label: "Message", text: "Please extend the deadline." }],
    criteria: [],
    questionsForAdmin: [],
    disagreements: [],
    reviews: [],
    agreement: [],
    final: { model: "judge" },
    suggestedClientBps: 2500,
    confidenceScore: 0.6,
  });
  const view = render(<DisputeReport issueId="test" raw={raw} status="COMPLETED" />);
  fireEvent.click(screen.getByRole("button", { name: "Message · m1" }));
  expect(screen.getByLabelText("Evidence source")).toHaveTextContent("Please extend the deadline.");
  expect(screen.getByText("extend").tagName).toBe("MARK");
  expect(screen.getByText(/Client 25.00%/)).toBeInTheDocument();
  view.rerender(<DisputeReport issueId="test" raw={raw} status="STALE" />);
  expect(screen.queryByText(/Client 25.00%/)).toBeNull();
});

it("shows the third opinion, unavailable reviewer and Opus judge", async () => {
  const raw = JSON.stringify({
    version: 3,
    summary: "A delivery was contested.",
    generatedAt: "2026-12-14",
    chat: { total: 0, scanned: 0, events: [] },
    files: [],
    gaps: [],
    integrityConcerns: [],
    missingEvidence: [],
    findings: [],
    sources: [],
    criteria: [],
    questionsForAdmin: [],
    agreement: [],
    disagreements: [
      {
        topic: "Delivery",
        reviewerA: "Met",
        reviewerB: "Unavailable",
        reviewerC: "Missing test log",
        resolution: "Inspect logs",
      },
    ],
    degraded: true,
    reviews: [
      { label: "A", report: { suggestedClientBps: 0 } },
      { label: "B", report: null },
      { label: "C", report: { suggestedClientBps: null } },
    ],
    final: { model: "claude-opus-5-5", thinking: "high" },
    suggestedClientBps: null,
    confidenceScore: 0.4,
  });
  request.mockReset().mockImplementation(rulingRequest("0xABC0000000000000000000000000000000000001", { aiReport: raw, aiStatus: "COMPLETED" }));
  render(<AdminView />);
  expect(await screen.findByText("A delivery was contested.")).toBeInTheDocument();
  expect(screen.getByText("2 of 3 reviewers available")).toBeInTheDocument();
  expect(screen.getByText("C · Missing test log")).toBeInTheDocument();
  expect(screen.getByText(/claude-opus-5-5 · Thinking high/)).toBeInTheDocument();
});
