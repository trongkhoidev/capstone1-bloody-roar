import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { AdminView } from "../components/admin/admin-view";

const { request, state } = vi.hoisted(() => ({
  request: vi.fn(),
  state: { user: { id: "admin", role: "ADMIN" }, status: "authenticated" },
}));
vi.mock("../lib/graphql-client", () => ({ graphqlRequest: request }));
vi.mock("../lib/store/use-auth-store", () => ({
  useAuthStore: (select: (state: unknown) => unknown) => select(state),
}));

it.each([
  ["DISPUTED", "INITIAL", false],
  ["CHALLENGED", "FINAL", false],
  ["INITIAL_RULING", null, false],
  ["DISPUTED", "INITIAL", true],
] as const)("offers the appropriate ruling in phase %s", async (phase, kind, tooEarly) => {
  request.mockReset();
  request.mockImplementation(async (query: string) => {
    if (query.includes("AdminDisputes"))
      return {
        adminDisputes: [
          {
            id: "dispute",
            issueId: "task",
            principalRaw: "100000000",
            tokenDecimals: 6,
            tokenSymbol: "USDC",
            status: phase === "CHALLENGED" ? "CHALLENGED" : "OPEN",
            reason: "Dispute fixture",
            escrowPhase: phase,
            rulingOpensAt: tooEarly ? "2098-01-01T00:00:00Z" : "2026-01-01T00:00:00Z",
            rulingClosesAt: "2099-01-01T00:00:00Z",
          },
        ],
      };
    if (query.includes("AdminStats"))
      return {
        adminStats: { users: 0, openTasks: 0, activeTasks: 0, completedTasks: 0, openDisputes: 0, completedBounties: [] },
      };
    if (query.includes("AdminIssues")) return { adminIssues: [] };
    if (query.includes("AdminUsers")) return { adminUsers: [] };
    if (query.includes("AdminReports")) return { adminReports: [] };
    return { draftRuling: { decisionHash: "hash", safeTransactionJson: "{}" } };
  });
  render(<AdminView disputeId="dispute" />);
  await screen.findByText("Dispute fixture");
  if (!kind) {
    expect(screen.queryByRole("button", { name: "Draft ruling" })).toBeNull();
    return;
  }
  fireEvent.change(screen.getByPlaceholderText(/rationale for the ruling/i), {
    target: { value: "A sufficiently detailed explanation" },
  });
  const draftButton = screen.getByRole("button", { name: "Draft ruling" });
  if (tooEarly) {
    expect(screen.getByText(/Ruling window opens at/)).toBeInTheDocument();
    expect(draftButton).toBeDisabled();
    return;
  }
  const share = screen.getByLabelText("Client share (%)");
  expect(share).toHaveValue(null);
  expect(draftButton).toBeDisabled();
  fireEvent.change(share, { target: { value: "40" } });
  expect(screen.getByText(/Developer share.*60.00%/)).toBeInTheDocument();
  expect(screen.getByText("Client 44 USDC · Developer 60 USDC · Fee 6 USDC")).toBeInTheDocument();
  fireEvent.click(draftButton);
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith(
      expect.stringContaining("mutation DraftRuling"),
      expect.objectContaining({ kind, bps: 4000 }),
    ),
  );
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
  const { DisputeReport } = await import("../components/admin/dispute-report");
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
  render(<DisputeReport issueId="test" raw={raw} status="COMPLETED" />);
  expect(screen.getByText("2 of 3 reviewers available")).toBeInTheDocument();
  expect(screen.getByText("C · Missing test log")).toBeInTheDocument();
  expect(screen.getByText(/claude-opus-5-5 · Thinking high/)).toBeInTheDocument();
});
