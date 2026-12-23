"use client";

import { useRef } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { AlertTriangle } from "lucide-react";
import { settleConfirm, useConfirmStore } from "@/lib/confirm";
import { useUiPreferences } from "@/lib/ui-preferences";

export function ConfirmDialog() {
  const pending = useConfirmStore((state) => state.pending);
  const { t } = useUiPreferences();
  const opener = useRef<Element | null>(null);
  const danger = pending?.tone === "danger";
  return (
    <Dialog.Root open={Boolean(pending)} onOpenChange={(open) => { if (!open) settleConfirm(false); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[110] bg-black/60 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <Dialog.Content role="alertdialog" onOpenAutoFocus={() => { opener.current = document.activeElement; }} onCloseAutoFocus={(event) => { event.preventDefault(); if (opener.current instanceof HTMLElement) opener.current.focus(); }} className="br modal fixed left-1/2 top-1/2 z-[111] w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95" {...(!pending?.description && { "aria-describedby": undefined })}>
          <div className="mb">
            <div className="flex items-start gap-3">
              {danger && <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--bad-bg)] text-[var(--bad)]"><AlertTriangle className="h-4 w-4" aria-hidden /></span>}
              <div className="min-w-0">
                <Dialog.Title className="m-0 text-base font-bold text-[var(--ink)]">{pending?.title}</Dialog.Title>
                {pending?.description && <Dialog.Description className="mt-1.5 text-sm leading-relaxed text-[var(--ink-2)]">{pending.description}</Dialog.Description>}
              </div>
            </div>
            <div className="mt-2 flex justify-end gap-2">
              <button type="button" className="btn btn-o btn-sm" onClick={() => settleConfirm(false)}>{pending?.cancelLabel ?? t("Cancel")}</button>
              <button type="button" className={`btn btn-sm ${danger ? "btn-bad" : "btn-p"}`} onClick={() => settleConfirm(true)}>{pending?.confirmLabel ?? t("Confirm")}</button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
