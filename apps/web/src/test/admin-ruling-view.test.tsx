import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { AdminView } from "../components/admin/admin-view";

const { request, state } = vi.hoisted(() => ({ request: vi.fn(), state: { user: { id: "admin", role: "ADMIN" }, status: "authenticated" } }));
vi.mock("../lib/graphql-client", () => ({ graphqlRequest: request }));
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
      degraded: true, findings: [], missingEvidence: ["Test logs"], questionsForAdmin: ["Was the patch reproduced?"],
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
    await act(async () => { render(<AdminView />); });
    expect(screen.getByText("Earlier report")).toBeInTheDocument();
    expect(screen.getByText("Legacy finding")).toBeInTheDocument();
    expect(screen.getByText(/QUEUED/)).toBeInTheDocument();
    expect(screen.getByText("Queue AI analysis")).toBeDisabled();
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(screen.getByText(/ANALYZING/)).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(5000));
    for (const text of ["Reviewers assessed the delivery", "One reviewer missing", "Reviewer A", "Reviewer B", "AC-1", "CSV exported",
      "Check the boundary cases", "Test logs", "Was the patch reproduced?", "32.50% client", "67.50% developer", "82% confidence"]) {
      expect(screen.getByText(text)).toBeInTheDocument();
    }
    expect(screen.getAllByText("Re-run AI analysis")).toHaveLength(2);
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(polls).toBe(3);
  } finally {
    vi.useRealTimers();
  }
});
