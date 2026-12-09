import { render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { LeftSidebar } from "../components/layout/left-sidebar";
import { AdminView } from "../components/admin/admin-view";

const { session, params, request } = vi.hoisted(() => ({
  session: { user: null as { id: string; role: string } | null, status: "authenticated" },
  params: { value: new URLSearchParams() },
  request: vi.fn(),
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/marketplace", useSearchParams: () => params.value }));
vi.mock("../lib/store/use-auth-store", () => ({ useAuthStore: (select: (state: typeof session) => unknown) => select(session) }));
vi.mock("../lib/graphql-client", () => ({ graphqlRequest: request }));
vi.mock("../lib/ui-preferences", () => ({ useUiPreferences: () => ({ t: (key: string) => key }) }));

const workspace = ["Overview", "My bounties", "Post a bounty", "Wallet & claims"];

beforeEach(() => {
  params.value = new URLSearchParams();
  request.mockReset();
});

it("shows admins the admin console instead of client and developer workspace links", () => {
  session.user = { id: "admin", role: "ADMIN" };
  render(<LeftSidebar />);
  expect(screen.getByRole("link", { name: "Disputes" })).toHaveAttribute("href", "/admin?tab=disputes");
  expect(screen.getByRole("link", { name: "Operations" })).toHaveAttribute("href", "/admin?tab=ops");
  expect(screen.getByRole("link", { name: "Settings" })).toHaveAttribute("href", "/profile");
  for (const name of workspace) expect(screen.queryByRole("link", { name })).toBeNull();
});

it.each(["CLIENT", "DEVELOPER"])("keeps the workspace links for %s users", (role) => {
  session.user = { id: "user", role };
  render(<LeftSidebar />);
  for (const name of workspace) expect(screen.getByRole("link", { name })).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Disputes" })).toBeNull();
  expect(screen.queryByRole("link", { name: "Operations" })).toBeNull();
});

it("opens the operations tab when the admin page is linked with tab=ops", async () => {
  session.user = { id: "admin", role: "ADMIN" };
  params.value = new URLSearchParams("tab=ops");
  request.mockImplementation(async (query: string) => {
    if (query.includes("AdminStats")) return { adminStats: { users: 0, openTasks: 0, activeTasks: 0, completedTasks: 0, openDisputes: 0, completedBounties: [] } };
    if (query.includes("AdminDisputes")) return { adminDisputes: [] };
    if (query.includes("AdminIssues")) return { adminIssues: [] };
    if (query.includes("AdminUsers")) return { adminUsers: [] };
    return { indexerStatus: [], contractConfig: [], reconciliationFindings: [], stuckIntents: [] };
  });
  render(<AdminView />);
  expect(await screen.findByRole("heading", { name: "Indexer" })).toBeInTheDocument();
});
