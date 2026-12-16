import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { Navbar } from "../components/layout/Navbar";

const { session } = vi.hoisted(() => ({ session: { user: null as { id: string; role: string } | null } }));
vi.mock("next/navigation", () => ({ usePathname: () => "/admin" }));
vi.mock("../lib/store/use-auth-store", () => ({ useAuthStore: (select: (state: typeof session) => unknown) => select(session) }));
vi.mock("../lib/ui-preferences", () => ({ useUiPreferences: () => ({ t: (key: string) => key }) }));
vi.mock("../components/chat/messages-link", () => ({ MessagesLink: () => null }));
vi.mock("../components/chat/incoming-call", () => ({ IncomingCall: () => null }));
vi.mock("../components/layout/user-menu", () => ({ UserMenu: () => null }));
vi.mock("../components/layout/MobileNav", () => ({ MobileNav: () => null }));
vi.mock("../components/layout/global-search", () => ({ GlobalSearch: () => null }));
vi.mock("../components/layout/notifications-menu", () => ({ NotificationsMenu: () => null }));

const renderNavbar = () => render(<QueryClientProvider client={new QueryClient()}><Navbar /></QueryClientProvider>);

it("hides the post a bounty button from admins", () => {
  session.user = { id: "admin", role: "ADMIN" };
  renderNavbar();
  expect(screen.queryByRole("link", { name: "createBounty" })).toBeNull();
});

it.each(["CLIENT", "DEVELOPER"])("shows the post a bounty button to %s users", (role) => {
  session.user = { id: "user", role };
  renderNavbar();
  expect(screen.getByRole("link", { name: "createBounty" })).toHaveAttribute("href", "/issues/create");
});
