import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { BugBriefForm } from "../components/issues/bug-brief-form";
import { graphqlRequest } from "../lib/graphql-client";

vi.mock("../lib/graphql-client", () => ({ graphqlRequest: vi.fn() }));

it("requires examples and displays warnings returned by the server", async () => {
  vi.mocked(graphqlRequest).mockResolvedValueOnce({ issueBrief: null }).mockResolvedValueOnce({
    saveIssueBrief: { errors: [], warnings: ["Check the name?"], briefHash: "hash" },
  });
  render(<BugBriefForm issueId="issue" fileTree={[{ path: "src/cart.ts" }]} />);
  const save = await screen.findByRole("button", { name: "Save brief" });
  expect(save).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Current behavior"), { target: { value: "The current fee is too low." } });
  fireEvent.change(screen.getByLabelText("Expected behavior"), { target: { value: "The fee should be two and a half." } });
  fireEvent.change(screen.getByLabelText("Step 1"), { target: { value: "Call fee(100)" } });
  fireEvent.click(screen.getByRole("button", { name: "Add example" }));
  fireEvent.change(screen.getByLabelText("EX-1 Input"), { target: { value: "fee(100)" } });
  fireEvent.change(screen.getByLabelText("EX-1 Expected result"), { target: { value: "2.5" } });
  fireEvent.change(screen.getByLabelText("EX-1 Actual result"), { target: { value: "2" } });
  fireEvent.change(screen.getByLabelText("Add a source file"), { target: { value: "src/cart.ts" } });
  expect(save).toBeEnabled();
  fireEvent.click(save);
  expect(await screen.findByText("Check the name?")).toBeVisible();
});

it("lists what is missing and fills the brief from the answers the owner picks", async () => {
  const questions = [
    { question: "What does fee(100) return today?", target: "example", options: [{ label: "2 instead of 2.5", example: { input: "fee(100)", expected: "2.5", actual: "2" } }, { label: "0", example: { input: "fee(100)", expected: "2.5", actual: "0" } }] },
    { question: "Which file holds the fee?", target: "focusFile", options: [{ label: "src/fee.ts" }, { label: "src/cart.ts" }] },
  ];
  vi.mocked(graphqlRequest).mockReset().mockResolvedValueOnce({ issueBrief: null }).mockResolvedValueOnce({ clarifyBugBrief: JSON.stringify(questions) });
  render(<BugBriefForm issueId="issue" fileTree={[{ path: "src/fee.ts" }, { path: "src/cart.ts" }]} />);
  expect(await screen.findByText("Add one example: the call or action, the result you get now and the result you expect.")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Help me fill this in" }));
  fireEvent.click(await screen.findByRole("button", { name: "2 instead of 2.5" }));
  fireEvent.click(screen.getByRole("button", { name: "src/fee.ts" }));
  fireEvent.click(screen.getByRole("button", { name: "Add answers to the brief" }));
  expect(screen.getByLabelText("EX-1 Input")).toHaveValue("fee(100)");
  expect(screen.getByLabelText("EX-1 Actual result")).toHaveValue("2");
  expect(screen.getByText("src/fee.ts")).toBeVisible();
  expect(screen.queryByText(/Add one example/)).toBeNull();
});
