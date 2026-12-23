import { describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { EscrowActionsPanel, ESCROW_ACTIONS, percentToBps } from "../components/issues/escrow-actions-panel";

const settlement = (clientBps: number | null) => ({ principalRaw: 100_000_000n, decimals: 6, symbol: "USDC", clientBps });
const action = (name: string) => ESCROW_ACTIONS.find((item) => item.action === name)!;
const panel = (name: string, clientBps: number | null, onRun = vi.fn()) => render(
  <EscrowActionsPanel actions={[action(name)]} available={[{ action: name, reasonDisabled: null }]} canSubmitEvidence={false} isWorking={false}
    settlement={settlement(clientBps)} onRun={onRun} onSubmitEvidence={async () => true} />,
);

describe("settlement panel (US-202)", () => {
  it.each([
    [0, "0 USDC", "100 USDC", "10 USDC"],
    [3000, "33 USDC", "70 USDC", "7 USDC"],
    [5000, "55 USDC", "50 USDC", "5 USDC"],
    [10000, "110 USDC", "0 USDC", "0 USDC"],
  ])("shows the exact payout of a %i bps proposal next to Accept", (bps, client, developer, platform) => {
    panel("acceptSettlement", bps);
    const split = screen.getByRole("group", { name: "Proposed split" });
    expect(split.textContent).toContain(`Client ${client}`);
    expect(split.textContent).toContain(`Developer ${developer}`);
    expect(split.textContent).toContain(`Platform ${platform}`);
  });

  it("labels the percent field and blocks empty or out-of-range input", () => {
    const onRun = vi.fn();
    panel("proposeSettlement", null, onRun);
    expect(screen.getByText("Client share (%)")).toBeTruthy();
    const input = screen.getByLabelText("Client share (%)");
    const button = screen.getByRole("button", { name: "Propose settlement" }) as HTMLButtonElement;
    for (const value of ["", "-1", "100.5", "1.234"]) {
      fireEvent.change(input, { target: { value } });
      expect(button.disabled).toBe(true);
    }
    fireEvent.change(input, { target: { value: "50" } });
    expect(screen.getByRole("group", { name: "Proposed split" }).textContent).toContain("Client 55 USDC");
    fireEvent.click(button);
    expect(onRun).toHaveBeenCalledWith(action("proposeSettlement"), 5000);
  });

  it("passes the displayed proposal to Accept and explains why Accept waits for it", () => {
    const onRun = vi.fn();
    panel("acceptSettlement", 3000, onRun);
    fireEvent.click(screen.getByRole("button", { name: "Accept settlement" }));
    expect(onRun).toHaveBeenCalledWith(action("acceptSettlement"), 3000);
    cleanup();
    panel("acceptSettlement", null);
    expect((screen.getByRole("button", { name: "Accept settlement" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Loading proposal…")).toBeTruthy();
  });

  it("converts percent text to basis points only when it is valid", () => {
    expect(percentToBps("")).toBeNull();
    expect(percentToBps("abc")).toBeNull();
    expect(percentToBps("100.01")).toBeNull();
    expect(percentToBps("0")).toBe(0);
    expect(percentToBps("12.34")).toBe(1234);
    expect(percentToBps("100")).toBe(10000);
  });
});
