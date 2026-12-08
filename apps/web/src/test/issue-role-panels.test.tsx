import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { PLATFORM_FEE_BPS } from "@bloody-roar/shared/constants";
import { depositTotal, formatTokenAmount, splitPayout } from "@bloody-roar/shared/money";
import { chatReadOnlyReason } from "../lib/chat-access";
import { ChatContextBar, idleOutcome } from "../components/chat/chat-context-bar";
import { DeliveriesPanel } from "../components/issues/deliveries-panel";
import { visibleEscrowActions } from "../components/issues/escrow-actions-panel";

const principal = 100_000_000n;
const payout = `${formatTokenAmount(splitPayout(principal, PLATFORM_FEE_BPS).developer, 6)} mUSDC`;
const refund = `${formatTokenAmount(depositTotal(principal, PLATFORM_FEE_BPS), 6)} mUSDC`;
const deliveryDeadline = "2026-12-20T23:59:59.000Z";
const reviewDeadline = "2026-12-27T10:00:00.000Z";
const base = { status: "IN_PROGRESS", deliveryDeadline, reviewDeadline, payout, refund };

describe("chat read-only reason", () => {
  it("names why a work room is closed", () => {
    expect(chatReadOnlyReason({ kind: "ISSUE_WORK", issueStatus: "COMPLETED" })).toBe("This bounty is complete. The room is kept as a read-only record.");
    expect(chatReadOnlyReason({ kind: "ISSUE_WORK", issueStatus: "CANCELLED" })).toBe("This bounty was cancelled. The room is kept as a read-only record.");
    expect(chatReadOnlyReason({ kind: "ISSUE_WORK", issueStatus: "DISPUTED", isAdmin: true })).toBe("Admins can read this room during a dispute but cannot post.");
  });

  it("names why an application conversation is closed", () => {
    expect(chatReadOnlyReason({ kind: "APPLICATION", issueStatus: "OPEN", applicationStatus: "REJECTED" })).toBe("The client declined this application, so this conversation is closed.");
    expect(chatReadOnlyReason({ kind: "APPLICATION", issueStatus: "OPEN", applicationStatus: "WITHDRAWN" })).toBe("This application was withdrawn, so this conversation is closed.");
    expect(chatReadOnlyReason({ kind: "APPLICATION", issueStatus: "CANCELLED", applicationStatus: "PENDING" })).toBe("The client cancelled this bounty, so this conversation is closed.");
    expect(chatReadOnlyReason({ kind: "APPLICATION", issueStatus: "IN_PROGRESS", applicationStatus: "ACCEPTED" })).toBe("A developer was selected, so applications are closed. The work continues in the bounty room.");
  });
});

describe("what happens if nobody acts", () => {
  it("pays the developer 100 mUSDC after the review window when the client stays silent", () => {
    expect(payout).toBe("100 mUSDC");
    expect(idleOutcome({ ...base, viewer: "client", delivered: true })).toMatch(/^If you do nothing, the developer can claim 100 mUSDC from /);
    expect(idleOutcome({ ...base, viewer: "developer", delivered: true })).toMatch(/^If the client does nothing, you can claim 100 mUSDC from /);
  });

  it("refunds the client the full 110 mUSDC deposit after a missed delivery", () => {
    expect(refund).toBe("110 mUSDC");
    expect(idleOutcome({ ...base, viewer: "client", delivered: false })).toMatch(/^If no work arrives, you can take back 110 mUSDC after /);
    expect(idleOutcome({ ...base, viewer: "developer", delivered: false })).toMatch(/^If you deliver nothing, the client can take back 110 mUSDC after /);
  });

  it("says nothing to outsiders or outside active work", () => {
    expect(idleOutcome({ ...base, viewer: "other", delivered: true })).toBeNull();
    expect(idleOutcome({ ...base, status: "DISPUTED", viewer: "client", delivered: true })).toBeNull();
  });

  it("shows status, deadlines and the outcome above the chat", () => {
    render(<ChatContextBar {...base} viewer="client" delivered />);
    const bar = screen.getByTestId("chat-context-bar");
    expect(bar.textContent).toContain("Delivery due");
    expect(bar.textContent).toContain("Review ends");
    expect(bar.textContent).toContain("If you do nothing, the developer can claim 100 mUSDC");
  });
});

describe("role panels", () => {
  const submission = { id: "s1", status: "SUBMITTED", deliveryHash: "0xabc", submittedAt: "2026-12-08T00:00:00.000Z", developer: { walletAddress: "0x1" } };
  const review = { isWorking: false, notes: "", onNotesChange: () => undefined, onRequestChanges: () => undefined, onRelease: () => undefined };

  it("shows review controls only when the panel gets a review handler", () => {
    const { rerender } = render(<DeliveriesPanel issueId="i1" submissions={[submission]} requiresTests={false} newVersion={false} onOpenNewVersion={() => undefined} review={null} />);
    expect(screen.queryByRole("button", { name: "Release" })).toBeNull();
    rerender(<DeliveriesPanel issueId="i1" submissions={[submission]} requiresTests={false} newVersion={false} onOpenNewVersion={() => undefined} review={{ ...review, releaseReason: null }} />);
    expect(screen.getByRole("button", { name: "Release" })).toHaveProperty("disabled", false);
  });

  it("locks Release and shows the server's reason", () => {
    render(<DeliveriesPanel issueId="i1" submissions={[submission]} requiresTests={false} newVersion={false} onOpenNewVersion={() => undefined} review={{ ...review, releaseReason: "Wait for the chain to confirm the delivery." }} />);
    expect(screen.getByRole("button", { name: "Release" })).toHaveProperty("disabled", true);
    expect(screen.getByText("Wait for the chain to confirm the delivery.")).toBeTruthy();
  });

  it("lists only escrow actions the server both allows for the viewer and reports for the task", () => {
    const actions = visibleEscrowActions({ canClaimReviewTimeout: true, canProposeSettlement: true, canAcceptSettlement: false }, [
      { action: "claimReviewTimeout", reasonDisabled: "The review window ends on 27 Dec." },
      { action: "acceptSettlement", reasonDisabled: null },
    ]);
    expect(actions.map((action) => action.action)).toEqual(["claimReviewTimeout"]);
  });
});
