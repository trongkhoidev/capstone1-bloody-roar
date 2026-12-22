import { act, render, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import MarketplacePage from "../app/marketplace/page";
import { MarketplaceView } from "../components/marketplace/marketplace-view";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("../lib/graphql-client", () => ({ graphqlRequest: request }));
vi.mock("../components/layout/left-sidebar", () => ({ LeftSidebar: () => null }));

describe("marketplace URL filters", () => {
  it("uses the skill filter and resets the view when the search query changes", async () => {
    request.mockImplementation(async (query: string) => query.includes("MarketplaceStats")
      ? { marketplaceStats: { openBounties: 0, bountyPool: [], activeHunters: 0 } }
      : { issues: { edges: [], totalCount: 0, pageInfo: { hasNextPage: false, endCursor: null } } });
    const first = await MarketplacePage({ searchParams: Promise.resolve({ skills: "solidity" }) });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } });
    const { rerender } = render(<QueryClientProvider client={client}>{first}</QueryClientProvider>);
    await waitFor(() => expect(request).toHaveBeenCalledWith(expect.stringContaining("issues("), expect.objectContaining({ skill: "solidity", search: undefined }), expect.any(AbortSignal)));
    const second = await MarketplacePage({ searchParams: Promise.resolve({ search: "audit" }) });
    expect(second.key).not.toBe(first.key);
    rerender(<QueryClientProvider client={client}>{second}</QueryClientProvider>);
    await waitFor(() => expect(request).toHaveBeenCalledWith(expect.stringContaining("issues("), expect.objectContaining({ search: "audit", skill: undefined }), expect.any(AbortSignal)));
    const callsBeforeReturn = request.mock.calls.filter(([query]) => String(query).includes("MarketplaceIssues")).length;
    rerender(<QueryClientProvider client={client}>{first}</QueryClientProvider>);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
    expect(request.mock.calls.filter(([query]) => String(query).includes("MarketplaceIssues"))).toHaveLength(callsBeforeReturn);
    expect(first.type).toBe(MarketplaceView);
  });
});

it("counts only open bounties and does not call unfunded rewards locked", async () => {
  request.mockImplementation(async (query: string) => query.includes("MarketplaceStats")
    ? { marketplaceStats: { openBounties: 3, bountyPool: [{ symbol: "USDC", formatted: "250" }], activeHunters: 2 } }
    : { issues: { edges: [], totalCount: 41, pageInfo: { hasNextPage: false, endCursor: null } } });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { container } = render(<QueryClientProvider client={client}><MarketplaceView /></QueryClientProvider>);
  await waitFor(() => expect(container.querySelector(".ph .sub")).toHaveTextContent("3 open · 250 USDC in open rewards"));
  expect(container).not.toHaveTextContent(/locked in escrow/i);
});
