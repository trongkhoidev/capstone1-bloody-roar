import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Badge } from "../components/ui/badge";
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "../components/ui/sheet";

describe("Button", () => {
  it("calls onClick when pressed", () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Apply</Button>);
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("is disabled and shows a hidden spinner while loading", () => {
    const onClick = vi.fn();
    const { container } = render(<Button isLoading onClick={onClick}>Deposit</Button>);
    const button = screen.getByRole("button", { name: "Deposit" });
    expect(button).toBeDisabled();
    expect(container.querySelector("svg[aria-hidden='true']")).not.toBeNull();
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("does not fire onClick when disabled", () => {
    const onClick = vi.fn();
    render(<Button disabled onClick={onClick}>Release</Button>);
    fireEvent.click(screen.getByRole("button", { name: "Release" }));
    expect(onClick).not.toHaveBeenCalled();
  });

  it("applies variant and size classes", () => {
    render(<Button variant="destructive" size="sm">Raise dispute</Button>);
    const button = screen.getByRole("button", { name: "Raise dispute" });
    expect(button.className).toContain("bg-[hsl(var(--destructive))]");
    expect(button.className).toContain("h-8");
  });
});

describe("Input", () => {
  it("forwards the ref and reports typed values", () => {
    const ref = React.createRef<HTMLInputElement>();
    const onChange = vi.fn();
    render(<Input ref={ref} aria-label="Bounty title" onChange={onChange} />);
    fireEvent.change(screen.getByLabelText("Bounty title"), { target: { value: "Fix reentrancy" } });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(ref.current?.value).toBe("Fix reentrancy");
  });

  it("respects the disabled state", () => {
    render(<Input aria-label="Wallet" disabled />);
    expect(screen.getByLabelText("Wallet")).toBeDisabled();
  });
});

describe("Badge", () => {
  it("renders its text with the chosen variant", () => {
    render(<Badge variant="success">COMPLETED</Badge>);
    expect(screen.getByText("COMPLETED").className).toContain("text-[hsl(var(--success))]");
  });
});

describe("Sheet", () => {
  it("opens from the trigger and closes with the labelled close button", () => {
    render(
      <Sheet>
        <SheetTrigger>Fund escrow</SheetTrigger>
        <SheetContent>
          <SheetTitle>Confirm deposit</SheetTitle>
          <SheetDescription>Funds stay locked until release.</SheetDescription>
        </SheetContent>
      </Sheet>
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Fund escrow" }));
    expect(screen.getByRole("dialog", { name: "Confirm deposit" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
