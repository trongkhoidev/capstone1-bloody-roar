import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { ImageZoom } from "../components/ui/image-zoom";

it("opens the full image in a dialog instead of following a download link", () => {
  render(<ImageZoom src="/api/uploads?key=a.png" alt="Attached" className="thumb" />);
  expect(screen.queryByRole("link")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "View image: Attached" }));
  const dialog = screen.getByRole("dialog", { name: "Attached" });
  expect(dialog.querySelector("img")).toHaveAttribute("src", "/api/uploads?key=a.png");
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
});
