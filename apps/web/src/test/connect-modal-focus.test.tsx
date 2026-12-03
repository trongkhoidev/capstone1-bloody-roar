import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ConnectModal } from "../components/auth/connect-modal";

vi.mock("@/lib/web3/in-app", () => ({ connectGoogle: vi.fn(), isInAppConfigured: vi.fn(() => false) }));

function focusables(dialog: HTMLElement) {
  return [...dialog.querySelectorAll<HTMLElement>("button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex='-1'])")];
}

it("moves focus into the dialog, keeps Tab inside it and closes on Escape from anywhere", () => {
  const trigger = document.createElement("button");
  document.body.append(trigger);
  trigger.focus();
  const onClose = vi.fn();
  render(<ConnectModal isOpen onClose={onClose} />);

  const dialog = screen.getByRole("dialog");
  expect(dialog.contains(document.activeElement)).toBe(true);

  const items = focusables(dialog);
  items.at(-1)!.focus();
  fireEvent.keyDown(document.activeElement!, { key: "Tab" });
  expect(document.activeElement).toBe(items[0]);

  items[0]!.focus();
  fireEvent.keyDown(document.activeElement!, { key: "Tab", shiftKey: true });
  expect(document.activeElement).toBe(items.at(-1));

  fireEvent.keyDown(document, { key: "Escape" });
  expect(onClose).toHaveBeenCalledTimes(1);
  trigger.remove();
});
