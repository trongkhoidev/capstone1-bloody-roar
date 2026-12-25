"use client";

import { useState } from "react";
import { CircleCheck, FileUp, Gavel, Handshake, Split, TriangleAlert, Undo2, Wallet, type LucideIcon } from "lucide-react";
import { PLATFORM_FEE_BPS } from "@bloody-roar/shared/constants";
import { formatTokenAmount, splitPayout } from "@bloody-roar/shared/money";
import { FormField } from "@/components/ui/form-field";
import { useUiPreferences } from "@/lib/ui-preferences";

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

export const percentToBps = (text: string) => /^\d{1,3}(\.\d{1,2})?$/.test(text.trim()) && Number(text) <= 100 ? Math.round(Number(text) * 100) : null;

type Settlement = { principalRaw: bigint; decimals: number; symbol: string; clientBps: number | null };
function SettlementSplit({ settlement, bps }: { settlement: Settlement; bps: number }) {
  const { t, rich } = useUiPreferences();
  const split = splitPayout(settlement.principalRaw, PLATFORM_FEE_BPS, bps);
  const amount = (raw: bigint) => `${formatTokenAmount(raw, settlement.decimals)} ${settlement.symbol}`;
  return (
    <span role="group" aria-label={t("Proposed split")} className="mut" style={{ fontSize: 12 }}>{rich("Client {client} · Developer {developer} · Platform {fee}", { client: amount(split.client), developer: amount(split.developer), fee: amount(split.fee) })}
    </span>
  );
}

export const visibleEscrowActions = (capabilities: Partial<Record<CapabilityFlag, boolean>> | null | undefined, available: ActionEntry[] | undefined) =>
  ESCROW_ACTIONS.filter((action) => capabilities?.[action.flag] && available?.some((item) => item.action === action.action));

export function EscrowActionsPanel({ actions, available, canSubmitEvidence, isWorking, settlement, outcomes, evidenceInput, onRun, onSubmitEvidence }: {
  actions: EscrowAction[];
  available: ActionEntry[] | undefined;
  canSubmitEvidence: boolean;
  isWorking: boolean;
  settlement: Settlement;
  outcomes?: Record<string, string>;
  evidenceInput?: React.ReactNode;
  onRun: (action: EscrowAction, bps?: number) => void;
  onSubmitEvidence: (statement: string) => Promise<boolean>;
}) {
  const { t } = useUiPreferences();
  const [percent, setPercent] = useState("50");
  const [statement, setStatement] = useState("");
  return (
    <section id="escrow-actions" tabIndex={-1} className="card scroll-mt-20" aria-label={t("Escrow actions")}>
      <div className="card-h"><h2>{t("Escrow actions")}</h2></div>
      <div className="card-b" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {actions.map((action) => {
          const accepting = action.action === "acceptSettlement";
          const bps = action.needsPercent ? percentToBps(percent) : accepting ? settlement.clientBps : null;
          const reason = available?.find((item) => item.action === action.action)?.reasonDisabled ?? (accepting && bps === null ? "Loading proposal…" : null);
          const disabled = isWorking || Boolean(reason) || ((action.needsPercent || action.action === "acceptSettlement") && bps === null);
          return (
            <div key={action.flag} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              {action.needsPercent && <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12 }}>{t("Client share (%)")}<input className="inp" type="number" min={0} max={100} step="0.01" required style={{ height: 32, width: 90, fontSize: 12 }} value={percent} onChange={(e) => setPercent(e.target.value)} /></label>}
              <button type="button" className="btn btn-o btn-sm" disabled={disabled} title={reason ? t(reason) : undefined} onClick={() => onRun(action, bps ?? undefined)}><action.icon aria-hidden="true" />{t(action.label)}</button>
              {bps !== null && <SettlementSplit settlement={settlement} bps={bps} />}
              {reason && <span className="mut" style={{ fontSize: 12 }}>{t(reason)}</span>}
              {action.needsPercent && bps === null ? <p style={{ margin: 0, fontSize: 12.5, flexBasis: "100%", color: "var(--ink-2)" }}>{t("Enter a share between 0 and 100.")}</p>
                : outcomes?.[action.action] && <p style={{ margin: 0, fontSize: 12.5, flexBasis: "100%", color: "var(--ink-2)" }}>{outcomes[action.action]}</p>}
            </div>
          );
        })}
        {canSubmitEvidence && (
          <form onSubmit={(e) => { e.preventDefault(); void onSubmitEvidence(statement.trim()).then((sent) => { if (sent) setStatement(""); }); }} style={{ display: "flex", flexDirection: "column", gap: 8, width: "100%" }}>
            <FormField label={t("Your statement")} hint={t("At least 10 characters. Be specific and factual.")} required>
              <textarea className="inp" rows={4} minLength={10} maxLength={5000} required value={statement} onChange={(e) => setStatement(e.target.value)} placeholder={t("Explain your side of the dispute and what the evidence shows.")} />
            </FormField>
            {evidenceInput}
            <button type="submit" className="btn btn-o btn-sm" disabled={isWorking || statement.trim().length < 10}><FileUp aria-hidden="true" />{t("Submit counterparty evidence")}</button>
          </form>
        )}
      </div>
    </section>
  );
}
