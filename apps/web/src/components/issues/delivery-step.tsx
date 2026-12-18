"use client";
import type { ReactNode } from "react";
import { Check, Lock } from "lucide-react";

export type StepState = "done" | "current" | "locked";
const BADGES = { done: ["Done", "b-open"], current: ["In progress", "b-prog"], locked: ["Locked", "b-mut"] } as const;

export function DeliveryStep({ n, title, state, summary, open, onOpen, openLabel = "Edit", keepMounted = false, badge, children }: {
  n: number; title: string; state: StepState; summary?: ReactNode; open: boolean; onOpen?: (() => void) | undefined; openLabel?: string; keepMounted?: boolean; badge?: string | undefined; children?: ReactNode;
}) {
  return <section aria-label={`${n}. ${title}`} className={`rounded-lg border ${state === "current" ? "border-[var(--cta)]" : "border-[var(--line)]"} bg-[var(--surface)]`}>
    <div className="flex flex-wrap items-center gap-3 px-4 py-3">
      <span className={`mono grid size-6 shrink-0 place-items-center rounded-full border text-xs font-semibold ${state === "done" ? "border-[var(--ok)] bg-[var(--ok)] text-[var(--surface)]" : state === "current" ? "border-[var(--cta)] bg-[var(--cta)] text-[var(--cta-ink)]" : "border-[var(--line-2)] text-[var(--ink-3)]"}`} aria-hidden="true">
        {state === "done" ? <Check size={13} /> : state === "locked" ? <Lock size={11} /> : n}
      </span>
      <h3 className={`text-[18px] font-semibold ${state === "locked" ? "text-[var(--ink-3)]" : ""}`}>{title}</h3>
      <span className={`badge ${BADGES[state][1]}`}>{badge ?? BADGES[state][0]}</span>
      {!open && onOpen && <button type="button" className="btn btn-o btn-sm ml-auto" onClick={onOpen}>{openLabel}</button>}
    </div>
    {!open && summary && <div className="border-t border-[var(--line)] px-4 py-2.5 text-[13px] text-[var(--ink-2)]">{summary}</div>}
    {(open || keepMounted) && children && <div hidden={!open} className="flex flex-col gap-3 border-t border-[var(--line)] px-4 py-3">{children}</div>}
  </section>;
}
