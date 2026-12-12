import React from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DisputeCountdown, type DisputeTimeline } from "../components/issues/dispute-countdown";

const now = new Date("2026-12-01T00:00:00Z");
const at = (ms: number) => new Date(now.getTime() + ms).toISOString();
const HOUR = 3_600_000, DAY = 24 * HOUR;
const parties = { clientId: "client", developerId: "dev" };
const opened: DisputeTimeline = {
  status: "OPEN", raisedBy: { id: "client" }, counterpartyEvidenceHash: null,
  evidenceResponseDeadline: at(72 * HOUR), arbiterTimeoutAt: at(30 * DAY), challengeDeadline: null, noticeDeadline: null,
};

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(now); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("DisputeCountdown (US-51)", () => {
  it("asks the counterparty for evidence during the 72 h window", () => {
    render(<DisputeCountdown dispute={opened} viewerId="dev" {...parties} />);
    expect(screen.getByText("Evidence")).toHaveAttribute("aria-current", "step");
    expect(screen.getByText("3d 0h")).toBeInTheDocument();
    expect(screen.getByText("You: submit your counter-evidence.")).toBeInTheDocument();
  });

  it("tells the party who raised the dispute that the other side must respond", () => {
    render(<DisputeCountdown dispute={opened} viewerId="client" {...parties} />);
    expect(screen.getByText("Waiting for the developer to submit counter-evidence.")).toBeInTheDocument();
  });

  it("moves to the arbiter once counter-evidence is in, and shows the past stage", () => {
    render(<DisputeCountdown dispute={{ ...opened, counterpartyEvidenceHash: "0xabc" }} viewerId="admin" isAdmin {...parties} />);
    expect(screen.getByText("Arbiter ruling")).toHaveAttribute("aria-current", "step");
    expect(screen.getByText("Evidence")).not.toHaveAttribute("aria-current");
    expect(screen.getByText("30d 0h")).toBeInTheDocument();
    expect(screen.getByText("You: post the initial ruling.")).toBeInTheDocument();
  });

  it("moves to the arbiter when the evidence window closes without a response", () => {
    render(<DisputeCountdown dispute={{ ...opened, evidenceResponseDeadline: at(-HOUR) }} viewerId="dev" {...parties} />);
    expect(screen.getByText("Arbiter ruling")).toHaveAttribute("aria-current", "step");
    expect(screen.getByText("Waiting for the arbiter to post the initial ruling.")).toBeInTheDocument();
  });

  it("gives both parties the 7 day challenge window after the initial ruling", () => {
    render(<DisputeCountdown dispute={{ ...opened, status: "PROPOSED", challengeDeadline: at(7 * DAY) }} viewerId="client" {...parties} />);
    expect(screen.getByText("Challenge window")).toHaveAttribute("aria-current", "step");
    expect(screen.getByText("7d 0h")).toBeInTheDocument();
    expect(screen.getByText("You: accept the ruling, or challenge it before the window closes.")).toBeInTheDocument();
  });

  it("waits for the arbiter's final ruling after a challenge", () => {
    render(<DisputeCountdown dispute={{ ...opened, status: "CHALLENGED", challengeDeadline: at(-DAY), arbiterTimeoutAt: at(30 * DAY) }} viewerId="dev" {...parties} />);
    expect(screen.getByText("Final ruling")).toHaveAttribute("aria-current", "step");
    expect(screen.getByText("Challenge window")).toBeInTheDocument();
    expect(screen.getByText("Waiting for the arbiter to post the final ruling.")).toBeInTheDocument();
  });

  it("counts down the 24 h notice after the final ruling and then shows it as over", () => {
    render(<DisputeCountdown dispute={{ ...opened, status: "FINAL_RULING", noticeDeadline: at(HOUR) }} viewerId="dev" {...parties} />);
    expect(screen.getByText("Final notice")).toHaveAttribute("aria-current", "step");
    expect(screen.getByText("1h 0m")).toBeInTheDocument();
    expect(screen.getByText("Waiting for the notice period to end. Then anyone can finalize the payout.")).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(HOUR + 1000); });
    expect(screen.getByText("Notice period over")).toBeInTheDocument();
    expect(screen.getByText("Anyone can now finalize the payout.")).toBeInTheDocument();
    expect(screen.queryByText(/-\d/)).toBeNull();
  });

  it("shows no countdown once the dispute is resolved", () => {
    render(<DisputeCountdown dispute={{ ...opened, status: "RESOLVED" }} viewerId="dev" {...parties} />);
    expect(screen.getByText("Dispute resolved.")).toBeInTheDocument();
    expect(screen.queryByText(/\d+[dhm] \d+/)).toBeNull();
  });
});
