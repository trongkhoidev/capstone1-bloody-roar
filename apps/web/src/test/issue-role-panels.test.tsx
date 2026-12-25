import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { PLATFORM_FEE_BPS } from "@bloody-roar/shared/constants";
import { depositTotal, formatTokenAmount, splitPayout } from "@bloody-roar/shared/money";
import { chatReadOnlyReason } from "../lib/chat-access";
import { ChatContextBar, idleOutcome } from "../components/chat/chat-context-bar";
import { translate, type Vars } from "../lib/i18n";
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
    expect(chatReadOnlyReason({ kind: "ISSUE_WORK", issueStatus: "COMPLETED" })).toBe("Read-only now. The bounty is complete, or a dispute is under review.");
    expect(chatReadOnlyReason({ kind: "ISSUE_WORK", issueStatus: "CANCELLED" })).toBe("Read-only now. This bounty was cancelled, and the room is kept as a record.");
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
  const t = (text: string, vars?: Vars) => translate("en", text, vars);

  it("pays the developer 100 mUSDC after the review window when the client stays silent", () => {
    expect(payout).toBe("100 mUSDC");
    expect(idleOutcome({ ...base, viewer: "client", delivered: true }, t)).toMatch(/^If you do nothing, the developer can claim 100 mUSDC from /);
    expect(idleOutcome({ ...base, viewer: "developer", delivered: true }, t)).toMatch(/^If the client does nothing, you can claim 100 mUSDC from /);
  });

  it("refunds the client the full 110 mUSDC deposit after a missed delivery", () => {
    expect(refund).toBe("110 mUSDC");
    expect(idleOutcome({ ...base, viewer: "client", delivered: false }, t)).toMatch(/^If no work arrives, you can take back 110 mUSDC after /);
    expect(idleOutcome({ ...base, viewer: "developer", delivered: false }, t)).toMatch(/^If you deliver nothing, the client can take back 110 mUSDC after /);
  });

  it("says nothing to outsiders or outside active work", () => {
    expect(idleOutcome({ ...base, viewer: "other", delivered: true }, t)).toBeNull();
    expect(idleOutcome({ ...base, status: "DISPUTED", viewer: "client", delivered: true }, t)).toBeNull();
  });

  it("shows the review deadline and the outcome above the chat, with the amount in mono", () => {
    render(<ChatContextBar {...base} viewer="client" delivered />);
    const bar = screen.getByTestId("chat-context-bar");
    expect(bar.textContent).not.toContain("Delivery due");
    expect(bar.textContent).toContain("Review ends");
    expect(bar.textContent).toContain("If you do nothing, the developer can claim 100 mUSDC");
    expect(screen.getByText("100 mUSDC")).toHaveClass("mono");
  });

  it("drops the review deadline once the bounty is no longer in progress", () => {
    for (const status of ["COMPLETED", "DISPUTED", "CANCELLED"]) {
      const { unmount } = render(<ChatContextBar {...base} status={status} viewer="client" delivered />);
      expect(screen.queryByTestId("chat-context-bar")).toBeNull();
      unmount();
    }
  });

  it("renders nothing when there is no review window or outcome to show", () => {
    render(<ChatContextBar {...base} viewer="other" delivered={false} />);
    expect(screen.queryByTestId("chat-context-bar")).toBeNull();
  });
});

describe("role panels", () => {
  const submission = { id: "s1", status: "SUBMITTED", onChain: true, deliveryHash: "0xabc", submittedAt: "2026-12-08T00:00:00.000Z", developer: { walletAddress: "0x1" } };
  const review = { isWorking: false, reviewDeadline: null, notes: "", onNotesChange: () => undefined, onRequestChanges: () => undefined, onRelease: () => undefined, checked: () => new Set<string>(), onToggleCheck: () => undefined };

  it("shows review controls only when the panel gets a review handler", () => {
    const { rerender } = render(<DeliveriesPanel issueId="i1" submissions={[submission]} requiresTests={false} newVersion={false} onOpenNewVersion={() => undefined} review={null} />);
    expect(screen.queryByRole("button", { name: "Release" })).toBeNull();
    rerender(<DeliveriesPanel issueId="i1" submissions={[submission]} requiresTests={false} newVersion={false} onOpenNewVersion={() => undefined} review={{ ...review, releaseReason: null }} />);
    expect(screen.getByRole("button", { name: "Release" })).toHaveProperty("disabled", false);
  });

  it("lists delivered files with download links, size and hash (US-205)", () => {
    const files = [{ name: "report.pdf", size: 2048, sha256: "ab".repeat(32), url: "/api/uploads?key=dev%2Freport.pdf" }];
    render(<DeliveriesPanel issueId="i1" submissions={[{ ...submission, files }]} requiresTests={false} newVersion={false} onOpenNewVersion={() => undefined} review={null} />);
    expect(screen.queryByRole("button", { name: "How to apply this patch" })).toBeNull();
    const link = screen.getByRole("link", { name: "report.pdf" });
    expect(link.getAttribute("href")).toBe("/api/uploads?key=dev%2Freport.pdf");
    expect(screen.getByText("2 KB")).toBeTruthy();
    expect(screen.getByTitle("sha256 " + "ab".repeat(32))).toBeTruthy();
  });

  it("quotes the delivered diff filename in both instructions", () => {
    const files = [{ name: "fix v2.diff", size: 123, sha256: "ab".repeat(32), url: "/api/uploads?key=diff" }];
    render(<DeliveriesPanel issueId="i1" submissions={[{ ...submission, files }]} requiresTests={false} newVersion={false} onOpenNewVersion={() => undefined} review={null} />);
    fireEvent.click(screen.getByRole("button", { name: "How to apply this patch" }));
    expect(screen.getByText("bash run-patch.sh 'fix v2.diff'")).toBeVisible();
    expect(screen.getByText("git apply -- 'fix v2.diff'")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("numbers on-chain deliveries and folds off-chain test drafts away", () => {
    const draft = { ...submission, id: "d1", status: "DRAFT", onChain: false, deliveryHash: null };
    render(<DeliveriesPanel issueId="i1" submissions={[submission, draft]} requiresTests={false} newVersion={false} onOpenNewVersion={() => undefined} review={null} />);
    expect(screen.getByText("Delivery v").textContent).toBe("Delivery v1");
    expect(screen.getByText(/Earlier test drafts/).textContent).toBe("Earlier test drafts (1)");
    expect(screen.getByText("Test draft")).toBeTruthy();
  });

  it("locks Release and shows the server's reason", () => {
    render(<DeliveriesPanel issueId="i1" submissions={[submission]} requiresTests={false} newVersion={false} onOpenNewVersion={() => undefined} review={{ ...review, releaseReason: "Wait for the chain to confirm the delivery." }} />);
    expect(screen.getByRole("button", { name: "Release" })).toHaveProperty("disabled", true);
    expect(screen.getByText("Wait for the chain to confirm the delivery.")).toBeTruthy();
  });

  it("warns that Request changes does not stop the review timer and locks it after the deadline (US-203)", () => {
    const open = "2099-01-01T00:00:00.000Z";
    const { rerender } = render(<DeliveriesPanel issueId="i1" submissions={[submission]} requiresTests={false} newVersion={false} onOpenNewVersion={() => undefined} review={{ ...review, releaseReason: null, reviewDeadline: open }} />);
    expect(screen.getByText(`Requesting changes does not stop the review timer. To hold payment, open a Dispute before ${new Date(open).toLocaleString()}.`)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Request changes" })).toHaveProperty("disabled", false);
    rerender(<DeliveriesPanel issueId="i1" submissions={[submission]} requiresTests={false} newVersion={false} onOpenNewVersion={() => undefined} review={{ ...review, releaseReason: null, reviewDeadline: "2020-01-01T00:00:00.000Z" }} />);
    expect(screen.getByRole("button", { name: "Request changes" })).toHaveProperty("disabled", true);
    expect(screen.getByText("The review window has closed. Request changes no longer applies.")).toBeTruthy();
  });

  it("follows the chain clock and the server flag rather than the browser clock (US-203)", () => {
    const deadline = new Date(Date.now() + 3_600_000).toISOString();
    const { unmount } = render(<DeliveriesPanel issueId="i1" submissions={[submission]} requiresTests={false} newVersion={false} onOpenNewVersion={() => undefined} review={{ ...review, releaseReason: null, reviewDeadline: deadline, reviewClosesAt: Date.now() - 1000 }} />);
    expect(screen.getByRole("button", { name: "Request changes" })).toHaveProperty("disabled", true);
    unmount();
    render(<DeliveriesPanel issueId="i1" submissions={[submission]} requiresTests={false} newVersion={false} onOpenNewVersion={() => undefined} review={{ ...review, releaseReason: null, reviewDeadline: deadline, requestChangesClosed: true }} />);
    expect(screen.getByRole("button", { name: "Request changes" })).toHaveProperty("disabled", true);
  });

  it("locks Request changes by itself when the review deadline passes while the page is open (US-203)", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-12-15T00:00:00.000Z"));
      render(<DeliveriesPanel issueId="i1" submissions={[submission]} requiresTests={false} newVersion={false} onOpenNewVersion={() => undefined} review={{ ...review, releaseReason: null, reviewDeadline: "2026-12-15T00:00:05.000Z" }} />);
      expect(screen.getByRole("button", { name: "Request changes" })).toHaveProperty("disabled", false);
      act(() => { vi.advanceTimersByTime(6000); });
      expect(screen.getByRole("button", { name: "Request changes" })).toHaveProperty("disabled", true);
    } finally { vi.useRealTimers(); }
  });

  it("lists only escrow actions the server both allows for the viewer and reports for the task", () => {
    const actions = visibleEscrowActions({ canClaimReviewTimeout: true, canProposeSettlement: true, canAcceptSettlement: false }, [
      { action: "claimReviewTimeout", reasonDisabled: "The review window ends on 27 Dec." },
      { action: "acceptSettlement", reasonDisabled: null },
    ]);
    expect(actions.map((action) => action.action)).toEqual(["claimReviewTimeout"]);
  });
});
