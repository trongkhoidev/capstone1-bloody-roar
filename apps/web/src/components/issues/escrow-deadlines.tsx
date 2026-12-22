"use client";
import { useEffect, useState } from "react";
import { useUiPreferences } from "@/lib/ui-preferences";

type Escrow = { deliveryDeadline: string; reviewDeadline: string; deliveryHash: string | null };

export function EscrowDeadlines({ status, escrow, fundBy }: { status?: string; escrow?: Escrow | null; fundBy?: string | null }) {
  const { t, locale } = useUiPreferences();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  const live = status === "IN_PROGRESS" ? escrow : null;
  const rows = [
    fundBy && { until: fundBy, label: "Fund within", expired: "Funding reservation expired" },
    live && !live.deliveryHash && { until: live.deliveryDeadline, label: "Delivery due in", expired: "Delivery deadline passed" },
    live?.deliveryHash && { until: live.reviewDeadline, label: "Review ends in", expired: "Review window closed", note: "7 days after the latest submission" },
  ].filter((row) => !!row);
  if (!rows.length) return null;
  return <div className="flex flex-col gap-2 text-sm">
    {rows.map(({ until, label, expired, note }) => {
      const left = Math.floor((Date.parse(until) - now) / 1000);
      const [d, h, m, s] = [Math.floor(left / 86_400), Math.floor(left / 3600) % 24, Math.floor(left / 60) % 60, left % 60];
      return <div key={label}>
        {left > 0
          ? <p><span className="text-[var(--ink-3)]">{t(label)}</span> <b className="mono">{d ? t("{d}d {h}h", { d, h }) : h ? t("{h}h {m}m", { h, m }) : t("{m}m {s}s", { m, s })}</b></p>
          : <p className="font-semibold text-[var(--bad)]">{t(expired)}</p>}
        <p className="text-xs text-[var(--ink-3)]"><time dateTime={until}>{new Date(until).toLocaleString(locale)}</time>{note && <> · <span>{t(note)}</span></>}</p>
      </div>;
    })}
  </div>;
}
