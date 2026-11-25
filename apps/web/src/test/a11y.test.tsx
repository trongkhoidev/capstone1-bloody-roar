import React from "react";
import axe from "axe-core";
import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";
import { IssueCard } from "../components/marketplace/issue-card";
import type { IssueItem } from "../components/marketplace/issue-card";
import { MarketplaceFilterBar } from "../components/marketplace/filter-bar";
import { MarketplaceEmpty } from "../components/marketplace/marketplace-empty";
import { ConnectModal } from "../components/auth/connect-modal";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../components/ui/tabs";

async function seriousViolations(node: Element) {
  const { violations } = await axe.run(node, {
    rules: { "color-contrast": { enabled: false }, region: { enabled: false } },
  });
  return violations
    .filter((v) => v.impact === "critical" || v.impact === "serious")
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
}

const issue: IssueItem = {
  id: "a11y-issue",
  title: "Audit escrow release logic",
  description: "Review the deposit and release paths for reentrancy.",
  category: "SECURITY",
  status: "OPEN",
  bountyAmount: 500,
  token: { symbol: "USDC" },
  requiredSkills: ["solidity"],
  difficulty: "EXPERT",
  timeEstimate: "2 days",
  viewCount: 10,
  applicationCount: 1,
  createdAt: new Date().toISOString(),
  client: {
    id: "client-1",
    name: "Client",
    walletAddress: "0x8a90CAB1c62ada3699546a3daEEf0C55F7A2600E",
    reputationScore: 10,
    isGithubVerified: true,
  },
};

describe("accessibility (axe-core, critical and serious)", () => {
  it("IssueCard", async () => {
    const { container } = render(<IssueCard issue={issue} />);
    expect(await seriousViolations(container)).toEqual([]);
  });

  it("MarketplaceFilterBar", async () => {
    const { container } = render(
      <MarketplaceFilterBar
        filters={{ search: "", category: "", sortBy: "NEWEST" }}
        totalCount={3}
        onFilterChange={vi.fn()}
      />
    );
    expect(await seriousViolations(container)).toEqual([]);
  });

  it("MarketplaceEmpty", async () => {
    const { container } = render(<MarketplaceEmpty onResetFilters={vi.fn()} />);
    expect(await seriousViolations(container)).toEqual([]);
  });

  it("ConnectModal", async () => {
    render(<ConnectModal isOpen onClose={vi.fn()} />);
    expect(await seriousViolations(document.body)).toEqual([]);
  });

  it("Dialog", async () => {
    render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Confirm deposit</DialogTitle>
          <DialogDescription>Funds stay locked until release.</DialogDescription>
        </DialogContent>
      </Dialog>
    );
    expect(await seriousViolations(document.body)).toEqual([]);
  });

  it("Button, Input and Tabs", async () => {
    const { container } = render(
      <div>
        <Button isLoading>Deposit</Button>
        <label htmlFor="title">Title</label>
        <Input id="title" />
        <Tabs defaultValue="a">
          <TabsList>
            <TabsTrigger value="a">Posted</TabsTrigger>
            <TabsTrigger value="b">Working</TabsTrigger>
          </TabsList>
          <TabsContent value="a">Posted issues</TabsContent>
          <TabsContent value="b">Working issues</TabsContent>
        </Tabs>
      </div>
    );
    expect(await seriousViolations(container)).toEqual([]);
  });
});
