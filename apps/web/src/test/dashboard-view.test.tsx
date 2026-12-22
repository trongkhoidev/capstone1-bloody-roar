import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { DashboardView, workState } from "../components/dashboard/dashboard-view";
import { WalletView } from "../components/dashboard/wallet-view";
import type { DisputeRights, WorkItem } from "../components/dashboard/dashboard-query";
import { translate } from "../lib/i18n";

const { request, state } = vi.hoisted(() => ({
  request: vi.fn(),
  state: { user: { id: "developer", role: "DEVELOPER", walletAddress: "0x1234567890" }, status: "authenticated" },
}));
vi.mock("../lib/graphql-client", () => ({ graphqlRequest: request }));
vi.mock("../lib/store/use-auth-store", () => ({ useAuthStore: (select: (value: typeof state) => unknown) => select(state) }));

it("shows an application in All work even when the developer has no tasks", async () => {
  request.mockImplementation(async (query: string) => query.includes("myClaimable") ? { myClaimable: [] } : ({
    userStats: { postedTasks: 0, workingTasks: 0, completedTasks: 0, applications: 1, completedPayouts: 0 },
    myIssues: [],
    myApplications: [{
      id: "application", status: "PENDING", createdAt: "2026-01-01",
      issue: { id: "issue", title: "Audit escrow", status: "OPEN", bountyAmount: { formatted: "100" }, token: { symbol: "USDC" }, client: { name: "Client" } },
    }],
  }));
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const dashboard = <QueryClientProvider client={queryClient}><DashboardView /></QueryClientProvider>;
  const firstVisit = render(dashboard);
  expect(await screen.findByRole("link", { name: /Audit escrow/ })).toHaveAttribute("href", "/issues/issue");
  expect(screen.queryByText("Nothing here yet")).toBeNull();
  expect(screen.getByTestId("work-waiting")).toHaveTextContent("Waiting for the client to choose.");
  fireEvent.click(screen.getByRole("button", { name: "Applications" }));
  expect(screen.getByRole("link", { name: /Audit escrow/ })).toBeInTheDocument();
  firstVisit.unmount();
  render(dashboard);
  expect(screen.getByRole("link", { name: /Audit escrow/ })).toBeInTheDocument();
  expect(request.mock.calls.filter(([query]) => query.includes("query Dashboard"))).toHaveLength(1);
});

it("offers a retry when the dashboard cannot be loaded", async () => {
  let fail = true;
  request.mockImplementation(async (query: string) => {
    if (query.includes("myClaimable")) return { myClaimable: [] };
    if (fail) throw new Error("Service unavailable");
    return { userStats: { postedTasks: 0, workingTasks: 0, completedTasks: 0, applications: 0, completedPayouts: 0 }, myIssues: [], myApplications: [] };
  });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><DashboardView /></QueryClientProvider>);
  const retry = await screen.findByRole("button", { name: "Try again" });
  fail = false;
  fireEvent.click(retry);
  expect(await screen.findByRole("heading", { name: "New here? Start with one of these" })).toBeInTheDocument();
});

const NOW = Date.parse("2026-12-22T00:00:00Z"), later = "2026-12-29T00:00:00Z", earlier = "2026-12-15T00:00:00Z";
const people = { client: { id: "client", walletAddress: "0xAA" }, developer: { id: "developer", walletAddress: "0xBB" } };
const escrow = { deliveryHash: null as string | null, deliveryDeadline: later, reviewDeadline: later, settlementProposer: null as string | null, clientAmountRaw: null as string | null, developerAmountRaw: null as string | null };
const delivered = { ...escrow, deliveryHash: "0x1" };
const task = (extra: Partial<WorkItem>): WorkItem => ({ id: "task", title: "Task", status: "IN_PROGRESS", category: "BUG_FIX", bountyAmount: 100, updatedAt: earlier, clientId: "client", developerId: "developer", token: { symbol: "USDC", decimals: 6 }, escrow, ...extra });
const none: DisputeRights = { canSubmitEvidence: false, canChallengeRuling: false, canFinalizeRuling: false, canFinalizeArbiterTimeoutSplit: false };
const notes = [{ status: "SUBMITTED", reviewNotes: "Handle zero" }];

it.each<[string, Partial<WorkItem>, keyof typeof people, "you" | "waiting" | "done", DisputeRights?]>([
  ["an open bounty without applicants", { status: "OPEN", escrow: null }, "client", "waiting"],
  ["an open bounty with an applicant", { status: "OPEN", escrow: null, ownerApplications: [{ status: "PENDING" }, { status: "WITHDRAWN" }] }, "client", "you"],
  ["an expired open bounty", { status: "OPEN", escrow: null, expiresAt: earlier }, "client", "you"],
  ["a deposit still due", { status: "AWAITING_FUNDING", escrow: null, reservation: { status: "AWAITING_FUNDING", expiresAt: later } }, "client", "you"],
  ["a deposit still due", { status: "AWAITING_FUNDING", escrow: null, reservation: { status: "AWAITING_FUNDING", expiresAt: later } }, "developer", "waiting"],
  ["a missed deposit", { status: "AWAITING_FUNDING", escrow: null, reservation: { status: "AWAITING_FUNDING", expiresAt: earlier } }, "client", "waiting"],
  ["work in progress", {}, "client", "waiting"],
  ["work in progress", {}, "developer", "you"],
  ["a missed delivery", { escrow: { ...escrow, deliveryDeadline: earlier } }, "client", "you"],
  ["a missed delivery", { escrow: { ...escrow, deliveryDeadline: earlier } }, "developer", "waiting"],
  ["a delivery to review", { escrow: delivered }, "client", "you"],
  ["a delivery to review", { escrow: delivered }, "developer", "waiting"],
  ["requested changes", { escrow: delivered, viewerSubmissions: notes }, "developer", "you"],
  ["requested changes after the delivery deadline", { escrow: { ...delivered, deliveryDeadline: earlier }, viewerSubmissions: notes }, "developer", "waiting"],
  ["an expired review", { escrow: { ...delivered, reviewDeadline: earlier } }, "developer", "you"],
  ["a proposal from the other side", { escrow: { ...escrow, settlementProposer: "0xbb" } }, "client", "you"],
  ["your own proposal", { escrow: { ...escrow, settlementProposer: "0xaa" } }, "client", "waiting"],
  ["a dispute you can answer", { status: "DISPUTED" }, "client", "you", { ...none, canSubmitEvidence: true }],
  ["a dispute with the arbiter", { status: "DISPUTED" }, "client", "waiting", none],
  ["a dispute whose rights did not load", { status: "DISPUTED" }, "client", "you"],
  ["a finished bounty", { status: "COMPLETED" }, "client", "done"],
])("puts %s in the right group (%#)", (_name, extra, viewer, group, rights) => {
  expect(workState(task(extra), people[viewer], (text, vars) => translate("en", text, vars), "en-US", rights, NOW).group).toBe(group);
});

it("lists work by what the viewer has to do and links the money to the wallet page", async () => {
  request.mockImplementation(async (query: string) => query.includes("myClaimable") ? { myClaimable: [{ amountRaw: "12500000", autoClaimPending: false }] } : ({
    userStats: { postedTasks: 0, workingTasks: 1, completedTasks: 1, applications: 1, completedPayouts: 1 },
    myIssues: [
      { ...task({ id: "mine", title: "Fix the fee", escrow: { ...escrow, deliveryDeadline: "2999-01-01T00:00:00Z" } }), bountyAmount: { formatted: "100" } },
      { ...task({ id: "old", title: "Old bounty", status: "COMPLETED" }), bountyAmount: { formatted: "50" } },
    ],
    myApplications: [{ id: "a", status: "ACCEPTED", createdAt: earlier, issue: { id: "mine", title: "Fix the fee", status: "IN_PROGRESS", bountyAmount: { formatted: "100" }, token: { symbol: "USDC" }, client: {} } }],
  }));
  render(<QueryClientProvider client={new QueryClient()}><DashboardView /></QueryClientProvider>);
  expect(await screen.findByTestId("work-you")).toHaveTextContent(/Fix the fee.*Submit your work before/);
  expect(screen.getAllByRole("link", { name: /Fix the fee/ })).toHaveLength(1);
  expect(screen.getByTestId("work-done")).not.toHaveAttribute("open");
  expect(screen.getByTestId("work-done")).toHaveTextContent("Old bounty");
  expect(await screen.findByText("12.5")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Open wallet" })).toHaveAttribute("href", "/wallet");
});

it("shows the exact balance on the wallet page and only allows a withdrawal when there is money", async () => {
  let amountRaw = "1234567";
  request.mockImplementation(async (query: string) => query.includes("myClaimable") ? { myClaimable: [{ amountRaw, autoClaimPending: false }, { amountRaw: "1", autoClaimPending: false }] } : ({
    userStats: {}, myApplications: [],
    myIssues: [{ ...task({ title: "Paid bounty", status: "COMPLETED", escrow: { ...delivered, clientAmountRaw: "0", developerAmountRaw: "50000000" } }), bountyAmount: { formatted: "50" } }],
  }));
  const first = render(<QueryClientProvider client={new QueryClient()}><WalletView /></QueryClientProvider>);
  await waitFor(() => expect(screen.getByTestId("wallet-balance")).toHaveTextContent("1.234568 USDC"));
  expect(screen.getByRole("button", { name: "Withdraw funds" })).toBeEnabled();
  expect(await screen.findByRole("link", { name: /Paid bounty.*Reward.*50 USDC/ })).toHaveAttribute("href", "/issues/task");
  first.unmount();
  amountRaw = "0";
  request.mockImplementation(async (query: string) => query.includes("myClaimable") ? { myClaimable: [] } : { userStats: {}, myIssues: [], myApplications: [] });
  render(<QueryClientProvider client={new QueryClient()}><WalletView /></QueryClientProvider>);
  await waitFor(() => expect(screen.getByTestId("wallet-balance")).toHaveTextContent("0 USDC"));
  expect(screen.getByRole("button", { name: "Withdraw funds" })).toBeDisabled();
});
