import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { confirmAction } from "@/lib/confirm";

it("resolves true on confirm and false on cancel or Escape", async () => {
  render(<ConfirmDialog />);

  let answer: Promise<boolean> = Promise.resolve(false);
  act(() => { answer = confirmAction({ title: "Delete this conversation?", description: "Only for you.", confirmLabel: "Delete", tone: "danger" }); });
  expect(await screen.findByRole("alertdialog", { name: "Delete this conversation?" })).toHaveTextContent("Only for you.");
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  await expect(answer).resolves.toBe(true);
  await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());

  act(() => { answer = confirmAction({ title: "Recall?" }); });
  fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
  await expect(answer).resolves.toBe(false);

  act(() => { answer = confirmAction({ title: "Recall?" }); });
  fireEvent.keyDown(await screen.findByRole("alertdialog"), { key: "Escape" });
  await expect(answer).resolves.toBe(false);
});
