import { create } from "zustand";

export type ConfirmOptions = { title: string; description?: string; confirmLabel?: string; cancelLabel?: string; tone?: "danger" | "default" };
type Pending = ConfirmOptions & { resolve: (ok: boolean) => void };

export const useConfirmStore = create<{ pending: Pending | null }>(() => ({ pending: null }));

export function confirmAction(options: ConfirmOptions) {
  useConfirmStore.getState().pending?.resolve(false);
  return new Promise<boolean>((resolve) => useConfirmStore.setState({ pending: { ...options, resolve } }));
}

export function settleConfirm(ok: boolean) {
  const { pending } = useConfirmStore.getState();
  if (!pending) return;
  useConfirmStore.setState({ pending: null });
  pending.resolve(ok);
}
