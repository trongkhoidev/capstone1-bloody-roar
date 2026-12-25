"use client";

import { useUiPreferences } from "@/lib/ui-preferences";

export function BountyProgress({ status, delivered, skippedDelivery, refunded }: { status: string; delivered: boolean; skippedDelivery: boolean; refunded: boolean }) {
  const { t } = useUiPreferences();
  if (status === "CANCELLED") return null;
  const disputed = status === "DISPUTED";
  const current = status === "COMPLETED" ? 6 : disputed || (status === "IN_PROGRESS" && delivered) ? 4 : status === "IN_PROGRESS" ? 3 : status === "AWAITING_FUNDING" ? 2 : 1;
  const stages = [t("Post"), t("Select"), t("Fund"), t("Deliver"), disputed ? t("Dispute") : t("Review"), refunded ? t("Refunded") : t("Payout")];
  return (
    <ol className="stepper" aria-label={t("Bounty progress")}>
      {stages.map((label, index) => {
        const skipped = skippedDelivery && (index === 3 || index === 4);
        return <li key={index} aria-current={index === current ? "step" : undefined} className={index === current ? "on" : index < current && !skipped ? "done" : ""}><span className="n mono">{index + 1}</span>{label}</li>;
      })}
    </ol>
  );
}
