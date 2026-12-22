"use client";

import { useRef } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { useUiPreferences } from "@/lib/ui-preferences";

export type Confirmation = { title: string; text: string; action: string; danger?: boolean; run: () => void };

export function ConfirmDialog({ ask, onClose }: { ask: Confirmation | null; onClose: () => void }) {
  const { t } = useUiPreferences();
  const opener = useRef<Element | null>(null);
  return (
    <Dialog.Root open={ask !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
      {ask && <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[100] bg-black/60" />
        <Dialog.Content role="alertdialog" onOpenAutoFocus={() => { opener.current = document.activeElement; }} onCloseAutoFocus={(event) => { event.preventDefault(); if (opener.current instanceof HTMLElement) opener.current.focus(); }} className="br fixed left-1/2 top-1/2 z-[101] max-h-[90vh] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-xl !bg-[var(--surface)] p-5 text-[var(--ink)] shadow-xl">
          <Dialog.Title className="text-lg font-semibold">{ask.title}</Dialog.Title>
          <Dialog.Description className="mt-2 text-sm text-[var(--ink-2)]">{ask.text}</Dialog.Description>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Dialog.Close type="button" className="btn btn-o">{t("Go back")}</Dialog.Close>
            <button type="button" className={`btn ${ask.danger ? "btn-bad" : "btn-p"}`} onClick={() => { onClose(); ask.run(); }}>{ask.action}</button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>}
    </Dialog.Root>
  );
}
