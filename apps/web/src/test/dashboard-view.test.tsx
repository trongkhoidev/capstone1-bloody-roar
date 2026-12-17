import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { DashboardView } from "../components/dashboard/dashboard-view";

const { request, send, state } = vi.hoisted(() => ({
  request: vi.fn(),
  send: vi.fn(),
  state: { user: { id: "developer", role: "DEVELOPER", walletAddress: "0x1234567890" }, status: "authenticated" },
}));
vi.mock("../lib/graphql-client", () => ({ graphqlRequest: request }));
vi.mock("../lib/store/use-auth-store", () => ({ useAuthStore: (select: (value: typeof state) => unknown) => select(state) }));
vi.mock("../lib/web3/send-prepared", () => ({ sendPreparedCalls: send }));
vi.mock("../lib/ui-preferences", () => ({ useUiPreferences: () => ({ theme: "light" }) }));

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
  expect(screen.queryByText("No tasks here yet")).toBeNull();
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
  expect(await screen.findByText("No tasks here yet")).toBeInTheDocument();
});

it("hides the withdraw card after a successful withdrawal while the indexer still reports the old balance (US-213)", async () => {
  let indexed = false;
  send.mockResolvedValue(undefined);
  request.mockImplementation(async (query: string) => {
    if (query.includes("myClaimable")) return { myClaimable: indexed ? [] : [{ amountRaw: "100000000", autoClaimPending: false }] };
    if (query.includes("PrepareClaim")) return { prepareClaim: { intentId: "intent", method: "claim", contractAddress: "0xescrow", data: "0x", value: "0" } };
    return { userStats: { postedTasks: 0, workingTasks: 0, completedTasks: 0, applications: 0, completedPayouts: 0 }, myIssues: [], myApplications: [] };
  });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><DashboardView /></QueryClientProvider>);
  const withdraw = await screen.findByRole("button", { name: /Withdraw funds/ });
  await act(async () => { fireEvent.click(withdraw); });
  await waitFor(() => expect(send).toHaveBeenCalled());
  expect(screen.queryByText("Available to withdraw")).toBeNull();
  indexed = true;
  await waitFor(() => expect(request.mock.calls.filter(([query]) => query.includes("myClaimable")).length).toBeGreaterThan(2), { timeout: 8000 });
  expect(screen.queryByText("Available to withdraw")).toBeNull();
}, 15000);
