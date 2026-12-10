import React from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EscrowDeadlines } from "../components/issues/escrow-deadlines";

const now = new Date("2026-12-01T00:00:00Z");
const at = (ms: number) => new Date(now.getTime() + ms).toISOString();
const HOUR = 3_600_000, DAY = 24 * HOUR;

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(now); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("EscrowDeadlines (US-85)", () => {
  it("shows the delivery countdown but no review deadline before the developer submits", () => {
    render(<EscrowDeadlines status="IN_PROGRESS" escrow={{ deliveryDeadline: at(2 * DAY + 3 * HOUR), reviewDeadline: at(9 * DAY), deliveryHash: null }} />);
    expect(screen.getByText("Delivery due in")).toBeInTheDocument();
    expect(screen.getByText("2d 3h")).toBeInTheDocument();
    expect(screen.queryByText(/Review ends/)).toBeNull();
    expect(screen.queryByText(/7 days after the latest submission/)).toBeNull();
  });

  it("shows the review window counted from the latest submission once work is submitted", () => {
    render(<EscrowDeadlines status="IN_PROGRESS" escrow={{ deliveryDeadline: at(-HOUR), reviewDeadline: at(7 * DAY), deliveryHash: "0xabc" }} />);
    expect(screen.getByText("Review ends in")).toBeInTheDocument();
    expect(screen.getByText("7d 0h")).toBeInTheDocument();
    expect(screen.getByText("7 days after the latest submission")).toBeInTheDocument();
    expect(screen.queryByText(/Delivery/)).toBeNull();
  });

  it("counts down as time passes and shows an expired state instead of a negative number", () => {
    render(<EscrowDeadlines status="IN_PROGRESS" escrow={{ deliveryDeadline: at(-DAY), reviewDeadline: at(90_000), deliveryHash: "0xabc" }} />);
    expect(screen.getByText("1m 30s")).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(screen.getByText("0m 30s")).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(screen.getByText("Review window closed")).toBeInTheDocument();
    expect(screen.queryByText(/-/)).toBeNull();
  });

  it("tells the client how long they have to fund a reserved developer", () => {
    render(<EscrowDeadlines fundBy={at(23 * HOUR + 15 * 60_000)} />);
    expect(screen.getByText("Fund within")).toBeInTheDocument();
    expect(screen.getByText("23h 15m")).toBeInTheDocument();
  });

  it("marks an expired funding reservation", () => {
    render(<EscrowDeadlines fundBy={at(-1)} />);
    expect(screen.getByText("Funding reservation expired")).toBeInTheDocument();
  });

  it("marks a missed delivery deadline", () => {
    render(<EscrowDeadlines status="IN_PROGRESS" escrow={{ deliveryDeadline: at(-1), reviewDeadline: at(6 * DAY), deliveryHash: null }} />);
    expect(screen.getByText("Delivery deadline passed")).toBeInTheDocument();
  });

  it.each(["COMPLETED", "CANCELLED", "DISPUTED"])("hides the escrow deadlines once the bounty is %s", (status) => {
    const { container } = render(<EscrowDeadlines status={status} escrow={{ deliveryDeadline: at(-DAY), reviewDeadline: at(-HOUR), deliveryHash: "0xabc" }} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("renders nothing without escrow or reservation", () => {
    const { container } = render(<EscrowDeadlines />);
    expect(container).toBeEmptyDOMElement();
  });
});
