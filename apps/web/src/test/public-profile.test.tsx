import { render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, expect, it, vi } from "vitest";
import { PublicProfileView } from "../components/profile/public-profile-view";
import { useAuthStore } from "../lib/store/use-auth-store";

const base = {
  id: "u", name: "Bob", avatar: null, bio: null, skills: [], location: null, role: "DEVELOPER", walletAddress: "0x1234567890abcdef",
  createdAt: "2026-03-10T00:00:00.000Z", reputationScore: 0, profileScore: 0, reviewCount: 0, attestationCount: 0, viewerConversationId: null,
  credentials: [], completedTaskCount: 0, disputesLost: 0, isGithubVerified: true, githubUsername: "bob-dev", githubUrl: null, linkedinUrl: null, portfolioUrl: null,
  bountyCounts: { posted: 1, delivered: 0, applied: 2, completedAsClient: 0 },
};
let user: Record<string, unknown> = base;
const tabs: string[] = [];
vi.mock("../lib/graphql-client", () => ({ graphqlRequest: async (query: string, variables: { tab?: string }) => {
  if (query.includes("profileHistory")) {
    tabs.push(variables.tab!);
    return { profileHistory: { nextCursor: null, rows: variables.tab === "APPLIED" ? [{ id: "a1", date: "2026-04-01T00:00:00.000Z", applicationStatus: "REJECTED", issue: { id: "i1", title: "Fix the bridge", status: "OPEN", bountyAmount: { formatted: "250.00", symbol: "USDC" } } }] : [] } };
  }
  if (query.includes("reviews(")) return { reviews: [] };
  return { user };
} }));

const view = () => render(<QueryClientProvider client={new QueryClient()}><PublicProfileView userId="u" /></QueryClientProvider>);
beforeEach(() => { user = base; tabs.length = 0; useAuthStore.setState({ user: null }); });

it("links the verified identity to the GitHub profile", async () => {
  view();
  expect(await screen.findByRole("link", { name: "GitHub verified: @bob-dev" })).toHaveAttribute("href", "https://github.com/bob-dev");
  expect(screen.getAllByText("Member since Mar 2026").length).toBeGreaterThan(0);
  expect(screen.getByText("Clean record")).toBeInTheDocument();
});

it("opens a developer on Delivered with reviews, and shows applications with their status", async () => {
  view();
  expect(await screen.findByRole("heading", { name: "Reviews" })).toBeInTheDocument();
  expect(await screen.findByRole("tab", { name: /Delivered/, selected: true })).toBeInTheDocument();
  (await screen.findByRole("tab", { name: /Applied/ })).click();
  const row = (await screen.findByRole("link", { name: "Fix the bridge" })).closest("li")!;
  expect(within(row).getByText("Not selected")).toBeInTheDocument();
  expect(within(row).getByText("250.00")).toBeInTheDocument();
});

it("opens a client on Posted, counts completed bounties as client and hides reviews", async () => {
  user = { ...base, role: "CLIENT", bountyCounts: { ...base.bountyCounts, completedAsClient: 3 } };
  view();
  expect(await screen.findByRole("tab", { name: /Posted/, selected: true })).toBeInTheDocument();
  expect(screen.getByText("As client")).toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "Reviews" })).toBeNull();
  expect(tabs).toEqual(["POSTED"]);
});

it("shows Message only with a shared conversation, and Edit profile on your own page", async () => {
  const { unmount } = view();
  await screen.findByText("Share profile");
  expect(screen.queryByRole("link", { name: "Message" })).toBeNull();
  unmount();

  user = { ...base, viewerConversationId: "c9" };
  const second = view();
  expect(await screen.findByRole("link", { name: "Message" })).toHaveAttribute("href", "/messages?c=c9");
  second.unmount();

  useAuthStore.setState({ user: { id: "u", role: "DEVELOPER" } as never });
  user = base;
  view();
  expect(await screen.findByRole("link", { name: "Edit profile" })).toHaveAttribute("href", "/profile");
});
