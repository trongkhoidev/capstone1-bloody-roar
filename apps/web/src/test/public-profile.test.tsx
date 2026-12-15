import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { PublicProfileView } from "../components/profile/public-profile-view";

vi.mock("../lib/graphql-client", () => ({ graphqlRequest: async () => ({ user: {
  id: "u", name: "Bob", avatar: null, bio: null, skills: [], location: null, role: "DEVELOPER", walletAddress: "0x1234567890abcdef",
  reputationScore: 0, profileScore: 0, credentials: [], completedTaskCount: 0, disputesLost: 0, isGithubVerified: true, githubUsername: "bob-dev", githubUrl: null, linkedinUrl: null, portfolioUrl: null,
} }) }));

it("links the verified badge to the GitHub profile", async () => {
  render(<QueryClientProvider client={new QueryClient()}><PublicProfileView userId="u" /></QueryClientProvider>);
  expect(await screen.findByRole("link", { name: "GitHub verified: @bob-dev" })).toHaveAttribute("href", "https://github.com/bob-dev");
});
