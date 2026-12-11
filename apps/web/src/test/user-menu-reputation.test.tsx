import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { UserMenu } from "@/components/layout/user-menu";
import { useAuthStore } from "@/lib/store/use-auth-store";

vi.mock("@/components/auth/connect-modal", () => ({ ConnectModal: () => null }));
vi.mock("@/lib/ui-preferences", () => ({ useUiPreferences: () => ({ theme: "light", setTheme: () => {}, t: (key: string) => key }) }));

it("shows reputation out of the 5-star review scale", () => {
  useAuthStore.setState({
    status: "authenticated",
    user: { id: "u1", walletAddress: "0x3c44cdddb6a900fa2b585dd299e03d12fa4293bc", role: "ADMIN", name: "Admin", avatar: null, bio: null, skills: [], location: null, reputationScore: 4.5, completedTaskCount: 2, isGithubVerified: false, createdAt: "2026-12-01T00:00:00.000Z" },
  });
  render(<UserMenu />);
  fireEvent.click(screen.getByTestId("user-menu-btn"));
  expect(screen.getByText(/4\.5 \/ 5/)).toBeTruthy();
  expect(screen.queryByText(/\/ 6/)).toBeNull();
});
