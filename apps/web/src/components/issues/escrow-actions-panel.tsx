"use client";

import { useState } from "react";
import { CircleCheck, FileUp, Gavel, Handshake, Split, TriangleAlert, Undo2, Wallet, type LucideIcon } from "lucide-react";
import { FormField } from "@/components/ui/form-field";

export type CapabilityFlag = "canRevokeSettlement" | "canAcceptSettlement" | "canChallengeRuling" | "canFinalizeRuling" | "canFinalizeArbiterTimeoutSplit" | "canClaimMissedDeliveryRefund" | "canClaimReviewTimeout" | "canProposeSettlement";
export type EscrowAction = { action: string; flag: CapabilityFlag; label: string; icon: LucideIcon; mutation: string; field: string; needsPercent?: boolean };
type ActionEntry = { action: string; reasonDisabled: string | null };

export const ESCROW_ACTIONS: EscrowAction[] = [
  { action: "revokeSettlement", flag: "canRevokeSettlement", label: "Revoke settlement", icon: Undo2, mutation: "mutation($issue: ID!) { prepareRevokeSettlement(issueId: $issue) { intentId method contractAddress data value } }", field: "prepareRevokeSettlement" },
  { action: "acceptSettlement", flag: "canAcceptSettlement", label: "Accept settlement", icon: CircleCheck, mutation: "mutation($issue: ID!) { prepareAcceptSettlement(issueId: $issue) { intentId method contractAddress data value } }", field: "prepareAcceptSettlement" },
  { action: "challengeRuling", flag: "canChallengeRuling", label: "Challenge ruling", icon: TriangleAlert, mutation: "mutation($issue: ID!) { prepareChallengeRuling(issueId: $issue) { intentId method contractAddress data value } }", field: "prepareChallengeRuling" },
  { action: "finalizeRuling", flag: "canFinalizeRuling", label: "Finalize ruling", icon: Gavel, mutation: "mutation($issue: ID!) { prepareFinalizeRuling(issueId: $issue) { intentId method contractAddress data value } }", field: "prepareFinalizeRuling" },
  { action: "finalizeArbiterTimeoutSplit", flag: "canFinalizeArbiterTimeoutSplit", label: "Split after arbiter timeout", icon: Split, mutation: "mutation($issue: ID!) { prepareFinalizeArbiterTimeoutSplit(issueId: $issue) { intentId method contractAddress data value } }", field: "prepareFinalizeArbiterTimeoutSplit" },
  { action: "claimMissedDeliveryRefund", flag: "canClaimMissedDeliveryRefund", label: "Claim missed-delivery refund", icon: Wallet, mutation: "mutation($issue: ID!) { prepareClaimMissedDeliveryRefund(issueId: $issue) { intentId method contractAddress data value } }", field: "prepareClaimMissedDeliveryRefund" },
  { action: "claimReviewTimeout", flag: "canClaimReviewTimeout", label: "Claim review timeout", icon: Wallet, mutation: "mutation($issue: ID!) { prepareClaimReviewTimeout(issueId: $issue) { intentId method contractAddress data value } }", field: "prepareClaimReviewTimeout" },
  { action: "proposeSettlement", flag: "canProposeSettlement", label: "Propose settlement", icon: Handshake, mutation: "mutation($issue: ID!, $bps: Int!) { prepareProposeSettlement(issueId: $issue, clientBps: $bps) { intentId method contractAddress data value } }", field: "prepareProposeSettlement", needsPercent: true },
];

export const visibleEscrowActions = (capabilities: Partial<Record<CapabilityFlag, boolean>> | null | undefined, available: ActionEntry[] | undefined) =>
  ESCROW_ACTIONS.filter((action) => capabilities?.[action.flag] && available?.some((item) => item.action === action.action));

export function EscrowActionsPanel({ actions, available, canSubmitEvidence, isWorking, onRun, onSubmitEvidence }: {
  actions: EscrowAction[];
  available: ActionEntry[] | undefined;
  canSubmitEvidence: boolean;
  isWorking: boolean;
  onRun: (action: EscrowAction, percent?: string) => void;
  onSubmitEvidence: (statement: string) => Promise<boolean>;
}) {
  const [percent, setPercent] = useState("50");
  const [statement, setStatement] = useState("");
  return (
    <section className="card" aria-label="Escrow actions">
      <div className="card-h"><h2>Escrow actions</h2></div>
      <div className="card-b" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {actions.map((action) => {
          const reason = available?.find((item) => item.action === action.action)?.reasonDisabled ?? null;
          const disabled = isWorking || Boolean(reason);
          return (
            <div key={action.flag} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              {action.needsPercent && <input className="inp" type="number" min={0} max={100} step="0.01" style={{ height: 32, width: 90, fontSize: 12 }} value={percent} onChange={(e) => setPercent(e.target.value)} aria-label="Client share (%)" />}
              <button type="button" className="btn btn-o btn-sm" disabled={disabled} title={reason ?? undefined} onClick={() => onRun(action, action.needsPercent ? percent : undefined)}><action.icon aria-hidden="true" />{action.label}</button>
              {reason && <span className="mut" style={{ fontSize: 12 }}>{reason}</span>}
            </div>
          );
        })}
        {canSubmitEvidence && (
          <form onSubmit={(e) => { e.preventDefault(); void onSubmitEvidence(statement.trim()).then((sent) => { if (sent) setStatement(""); }); }} style={{ display: "flex", flexDirection: "column", gap: 8, width: "100%" }}>
            <FormField label="Your statement" hint="At least 10 characters. Be specific and factual." required>
              <textarea className="inp" rows={4} minLength={10} maxLength={5000} required value={statement} onChange={(e) => setStatement(e.target.value)} placeholder="Explain your side of the dispute and what the evidence shows." />
            </FormField>
            <button type="submit" className="btn btn-o btn-sm" disabled={isWorking || statement.trim().length < 10}><FileUp aria-hidden="true" />Submit counterparty evidence</button>
          </form>
        )}
      </div>
    </section>
  );
}
