import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ESCROW_ACTIONS, EscrowActionsPanel } from "../components/issues/escrow-actions-panel";

const pick = (...names: string[]) => ESCROW_ACTIONS.filter((action) => names.includes(action.action));
const panel = (names: string[], pendingClientBps: number | null) => render(
  <EscrowActionsPanel actions={pick(...names)} available={names.map((action) => ({ action, reasonDisabled: null }))} canSubmitEvidence={false} isWorking={false}
    onRun={() => {}} onSubmitEvidence={async () => true} principalRaw={121_000_000n} decimals={6} symbol="mUSDC" pendingClientBps={pendingClientBps} />,
);

describe("settlement split preview", () => {
  it("shows the counterparty the exact split before Accept", () => {
    panel(["acceptSettlement"], 5000);
    const summary = screen.getByRole("group", { name: "Proposed settlement" });
    expect(summary.textContent).toContain("Client share: 50% of the bounty (unused fee is refunded)");
    expect(summary.textContent).toContain("The other party proposed");
    expect(summary.textContent).toContain("Client receives66.55 mUSDC");
    expect(summary.textContent).toContain("Developer receives60.5 mUSDC");
    expect(summary.textContent).toContain("Platform fee6.05 mUSDC");
  });

  it("shows the proposer the split next to Revoke", () => {
    panel(["revokeSettlement"], 10000);
    const summary = screen.getByRole("group", { name: "Proposed settlement" });
    expect(summary.textContent).toContain("You proposed");
    expect(summary.textContent).toContain("Client receives133.1 mUSDC");
    expect(summary.textContent).toContain("Developer receives0 mUSDC");
    expect(summary.textContent).toContain("Platform fee0 mUSDC");
  });

  it("previews the split while a percentage is typed", () => {
    panel(["proposeSettlement"], null);
    expect(screen.getByRole("group", { name: "Settlement preview" }).textContent).toContain("Client receives66.55 mUSDC");
    fireEvent.change(screen.getByLabelText("Client share (%)"), { target: { value: "0" } });
    const preview = screen.getByRole("group", { name: "Settlement preview" }).textContent;
    expect(preview).toContain("Client receives0 mUSDC");
    expect(preview).toContain("Developer receives121 mUSDC");
    expect(preview).toContain("Platform fee12.1 mUSDC");
    fireEvent.change(screen.getByLabelText("Client share (%)"), { target: { value: "150" } });
    expect(screen.queryByRole("group", { name: "Settlement preview" })).toBeNull();
    expect(screen.getByRole("button", { name: "Propose settlement" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Client share (%)"), { target: { value: "" } });
    expect(screen.getByRole("button", { name: "Propose settlement" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Client share (%)"), { target: { value: "30" } });
    expect(screen.getByRole("button", { name: "Propose settlement" })).toBeEnabled();
  });
});
