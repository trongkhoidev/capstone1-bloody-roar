"use client";
import { useEffect, useState } from "react";

type Escrow = { deliveryDeadline: string; reviewDeadline: string; deliveryHash: string | null };
export type Deadline = { until: string; label: string; expired: string; note?: string };

export function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  return now;
}

export function Countdown({ until, label, expired, note, now }: Deadline & { now: number }) {
  const left = Math.floor((Date.parse(until) - now) / 1000);
  const [d, h, m, s] = [Math.floor(left / 86_400), Math.floor(left / 3600) % 24, Math.floor(left / 60) % 60, left % 60];
  return <div>
    {left > 0
      ? <p><span className="text-[var(--ink-3)]">{label}</span> <b className="mono">{d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m ${s}s`}</b></p>
      : <p className="font-semibold text-[var(--bad)]">{expired}</p>}
    <p className="text-xs text-[var(--ink-3)]"><time dateTime={until}>{new Date(until).toLocaleString()}</time>{note && <> · <span>{note}</span></>}</p>
  </div>;
}

export function EscrowDeadlines({ status, escrow, fundBy }: { status?: string; escrow?: Escrow | null; fundBy?: string | null }) {
  const now = useNow();
  const live = status === "IN_PROGRESS" ? escrow : null;
  const rows = [
    fundBy && { until: fundBy, label: "Fund within", expired: "Funding reservation expired" },
    live && !live.deliveryHash && { until: live.deliveryDeadline, label: "Delivery due in", expired: "Delivery deadline passed" },
    live?.deliveryHash && { until: live.reviewDeadline, label: "Review ends in", expired: "Review window closed", note: "7 days after the latest submission" },
  ].filter((row) => !!row);
  if (!rows.length) return null;
  return <div className="flex flex-col gap-2 text-sm">
    {rows.map((row) => <Countdown key={row.label} {...row} now={now} />)}
  </div>;
}
