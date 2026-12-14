import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CreateIssueForm } from "@/components/issues/create-issue-form";
import { useAuthStore } from "@/lib/store/use-auth-store";
import { acceptanceCriteria } from "@bloody-roar/shared/testgen/focus";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const { request, push } = vi.hoisted(() => ({ request: vi.fn(async (query: string, _variables?: { input: { description: string } }) => query.includes("mutation CreateIssue")
  ? { createIssue: { id: "new-issue", title: "A valid title", status: "OPEN" } }
  : { tokens: [{ id: "token", symbol: "USDC", name: "USD", decimals: 6, chainId: 1 }] }), push: vi.fn() }));
vi.mock("@/lib/graphql-client", () => ({ graphqlRequest: request }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/lib/ui-preferences", () => ({ useUiPreferences: () => ({ language: "en", theme: "light", t: (key: string) => key }) }));

function renderForm() {
  const client = new QueryClient();
  return { ...render(<QueryClientProvider client={client}><CreateIssueForm /></QueryClientProvider>), client };
}

describe("create issue validation", () => {
  it("shows criteria as a separate styled field", async () => {
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
    renderForm();
    const criteria = await screen.findByLabelText("Acceptance criteria");
    expect(criteria).toHaveClass("inp");
    expect(criteria).not.toHaveClass("ed-area");
    expect(screen.getByLabelText("descriptionLabel").closest(".field")).not.toContainElement(criteria);
    expect(criteria).toHaveAttribute("aria-describedby", "issue-criteria-hint");
  });
  it("warns when description criteria would replace entered lines", async () => {
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
    renderForm();
    const criteria = await screen.findByLabelText("Acceptance criteria");
    expect(screen.getByLabelText("descriptionLabel")).not.toHaveAttribute("placeholder", expect.stringContaining("Acceptance criteria"));
    fireEvent.change(criteria, { target: { value: "A successful result" } });
    fireEvent.change(screen.getByLabelText("descriptionLabel"), { target: { value: "A sufficiently detailed scope for this bounty.\n\n## Acceptance criteria\n- x" } });
    expect(screen.getByText("Your description already has an Acceptance criteria section, so the lines below will not be saved. Remove that section to use this box.")).toHaveClass("text-[var(--warn)]");
  });
  it("labels the difficulty choices and selects one option at a time", async () => {
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
    renderForm();
    await waitFor(() => expect(screen.getByRole("button", { name: "publishBounty" })).not.toBeDisabled());
    const choices = within(screen.getByRole("radiogroup", { name: "difficultyLabel" }));
    expect(choices.getByRole("radio", { name: "Hard" })).toHaveAttribute("aria-checked", "false");
    fireEvent.click(choices.getByRole("radio", { name: "Expert" }));
    expect(choices.getByRole("radio", { name: "Expert" })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(choices.getByRole("radio", { name: "Expert" }));
    expect(choices.getByRole("radio", { name: "Expert" })).toHaveAttribute("aria-checked", "false");
  });
  it("shows field errors when invalid fields are submitted or blurred", async () => {
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
    renderForm();
    await waitFor(() => expect(screen.getByRole("button", { name: "publishBounty" })).not.toBeDisabled());
    fireEvent.invalid(screen.getByLabelText("titleLabel"));
    fireEvent.blur(screen.getByLabelText("descriptionLabel"));
    expect(screen.getByText("Title must contain 10–120 characters.")).toBeTruthy();
    expect(screen.getByText("Scope must contain 30–5000 characters.")).toBeTruthy();
  });
  it.each(["          ", "  short  "])("rejects a title that is too short after trimming: %j", async (title) => {
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
    renderForm();
    await waitFor(() => expect(screen.getByRole("button", { name: "publishBounty" })).not.toBeDisabled());
    fireEvent.change(screen.getByLabelText("titleLabel"), { target: { value: title } });
    fireEvent.change(screen.getByLabelText("descriptionLabel"), { target: { value: "A sufficiently detailed scope for this bounty." } });
    fireEvent.submit(screen.getByRole("button", { name: "publishBounty" }).closest("form")!);
    expect(screen.getByText("Title must contain 10–120 characters.")).toBeTruthy();
    expect(request.mock.calls.every(([query]) => !query.includes("mutation CreateIssue"))).toBe(true);
  });

  it("invalidates marketplace pages and navigates after creating an issue", async () => {
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
    const { client } = renderForm();
    client.setQueryData(["marketplace-issues", { search: "test" }], { issues: [] });
    await waitFor(() => expect(screen.getByRole("button", { name: "publishBounty" })).not.toBeDisabled());
    fireEvent.change(screen.getByLabelText("titleLabel"), { target: { value: "A valid issue title" } });
    fireEvent.change(screen.getByLabelText("descriptionLabel"), { target: { value: "A sufficiently detailed scope for this bounty." } });
    fireEvent.submit(screen.getByRole("button", { name: "publishBounty" }).closest("form")!);
    await waitFor(() => expect(push).toHaveBeenCalledWith("/issues/new-issue?setup=1"));
    expect(client.getQueryState(["marketplace-issues", { search: "test" }])?.isInvalidated).toBe(true);
  });

  it("appends entered acceptance criteria to the submitted description", async () => {
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
    renderForm();
    await waitFor(() => expect(screen.getByRole("button", { name: "publishBounty" })).not.toBeDisabled());
    fireEvent.change(screen.getByLabelText("titleLabel"), { target: { value: "A valid issue title" } });
    fireEvent.change(screen.getByLabelText("descriptionLabel"), { target: { value: "A sufficiently detailed scope for this bounty." } });
    fireEvent.change(screen.getByLabelText("Acceptance criteria"), { target: { value: "- First outcome\n2. Second outcome" } });
    fireEvent.submit(screen.getByRole("button", { name: "publishBounty" }).closest("form")!);
    await waitFor(() => expect(request.mock.calls.some(([query]) => query.includes("mutation CreateIssue"))).toBe(true));
    const call = request.mock.calls.filter(([query]) => query.includes("mutation CreateIssue")).at(-1);
    expect(call?.[1]?.input.description).toBe("A sufficiently detailed scope for this bounty.\n\n## Acceptance criteria\n- First outcome\n- Second outcome");
  });

  it("keeps entered criteria readable when the description has an empty criteria heading", async () => {
    request.mockClear();
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
    renderForm();
    await waitFor(() => expect(screen.getByRole("button", { name: "publishBounty" })).not.toBeDisabled());
    fireEvent.change(screen.getByLabelText("titleLabel"), { target: { value: "A valid issue title" } });
    fireEvent.change(screen.getByLabelText("descriptionLabel"), { target: { value: "A sufficiently detailed scope for this bounty.\n\n## Acceptance criteria\nSee below" } });
    fireEvent.change(screen.getByLabelText("Acceptance criteria"), { target: { value: "Decline expired card" } });
    fireEvent.submit(screen.getByRole("button", { name: "publishBounty" }).closest("form")!);
    await waitFor(() => expect(request.mock.calls.some(([query]) => query.includes("mutation CreateIssue"))).toBe(true));
    const call = request.mock.calls.filter(([query]) => query.includes("mutation CreateIssue")).at(-1);
    expect(acceptanceCriteria(call?.[1]?.input.description ?? "")).toEqual(["Decline expired card"]);
  });

  it("uses criteria already present in the description", async () => {
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
    renderForm();
    await waitFor(() => expect(screen.getByRole("button", { name: "publishBounty" })).not.toBeDisabled());
    const description = "A sufficiently detailed scope for this bounty.\n\n**Acceptance criteria**\n- Existing outcome";
    fireEvent.change(screen.getByLabelText("titleLabel"), { target: { value: "A valid issue title" } });
    fireEvent.change(screen.getByLabelText("Acceptance criteria"), { target: { value: "Ignored outcome" } });
    fireEvent.change(screen.getByLabelText("descriptionLabel"), { target: { value: description } });
    expect(screen.getByText(/the lines below will not be saved/i)).toBeTruthy();
    fireEvent.submit(screen.getByRole("button", { name: "publishBounty" }).closest("form")!);
    await waitFor(() => expect(request.mock.calls.some(([query]) => query.includes("mutation CreateIssue"))).toBe(true));
    const call = request.mock.calls.filter(([query]) => query.includes("mutation CreateIssue")).at(-1);
    expect(call?.[1]?.input.description).toBe(description);
  });

  it("does not validate ignored criteria when the description already has a list", async () => {
    request.mockClear();
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
    renderForm();
    await waitFor(() => expect(screen.getByRole("button", { name: "publishBounty" })).not.toBeDisabled());
    const description = "A sufficiently detailed scope for this bounty.\n\n## Acceptance criteria\n- Existing outcome";
    fireEvent.change(screen.getByLabelText("titleLabel"), { target: { value: "A valid issue title" } });
    fireEvent.change(screen.getByLabelText("Acceptance criteria"), { target: { value: Array.from({ length: 21 }, (_, index) => `Ignored ${index}`).join("\n") } });
    fireEvent.change(screen.getByLabelText("descriptionLabel"), { target: { value: description } });
    fireEvent.submit(screen.getByRole("button", { name: "publishBounty" }).closest("form")!);
    await waitFor(() => expect(request.mock.calls.some(([query]) => query.includes("mutation CreateIssue"))).toBe(true));
    expect(request.mock.calls.filter(([query]) => query.includes("mutation CreateIssue")).at(-1)?.[1]?.input.description).toBe(description);
  });

  it("updates the stepper when basics become complete", async () => {
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
    renderForm();
    await waitFor(() => expect(screen.getByRole("button", { name: "publishBounty" })).not.toBeDisabled());
    const steps = within(screen.getByRole("list", { name: "Steps" })).getAllByRole("listitem");
    expect(steps.map((step) => step.textContent)).toEqual(["1Basics", "2Scope & criteria", "3Budget & deadlines"]);
    expect(steps[0]).toHaveClass("on");
    expect(steps[1]).not.toHaveClass("done");
    expect(steps[2]).not.toHaveClass("done");
    fireEvent.change(screen.getByLabelText("titleLabel"), { target: { value: "A valid issue title" } });
    expect(steps[0]).toHaveClass("done");
    expect(steps[1]).toHaveClass("on");
    fireEvent.change(screen.getByLabelText("descriptionLabel"), { target: { value: "A sufficiently detailed scope for this bounty." } });
    expect(steps[2]).not.toHaveClass("done");
    fireEvent.change(screen.getByLabelText("bountyAmount"), { target: { value: "101" } });
    expect(steps[2]).toHaveClass("done");
    fireEvent.change(screen.getByLabelText("applicationDeadline"), { target: { value: new Date().toISOString().slice(0, 10) } });
    expect(steps[2]).toHaveClass("on");
  });

  it("blocks an empty amount and omits unselected difficulty", async () => {
    request.mockClear();
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
    renderForm();
    await waitFor(() => expect(screen.getByRole("button", { name: "publishBounty" })).not.toBeDisabled());
    fireEvent.change(screen.getByLabelText("titleLabel"), { target: { value: "A valid issue title" } });
    fireEvent.change(screen.getByLabelText("descriptionLabel"), { target: { value: "A sufficiently detailed scope for this bounty." } });
    fireEvent.change(screen.getByLabelText("bountyAmount"), { target: { value: "" } });
    fireEvent.submit(screen.getByRole("button", { name: "publishBounty" }).closest("form")!);
    expect(screen.getByText(/Reward must be between/)).toBeInTheDocument();
    expect(request.mock.calls.every(([query]) => !query.includes("mutation CreateIssue"))).toBe(true);
    fireEvent.change(screen.getByLabelText("bountyAmount"), { target: { value: "100" } });
    fireEvent.submit(screen.getByRole("button", { name: "publishBounty" }).closest("form")!);
    await waitFor(() => expect(request.mock.calls.some(([query]) => query.includes("mutation CreateIssue"))).toBe(true));
    const call = request.mock.calls.filter(([query]) => query.includes("mutation CreateIssue")).at(-1);
    expect(call?.[1]?.input).not.toHaveProperty("difficulty");
  });

  it("accepts a whole amount for a token without decimals", async () => {
    request.mockImplementationOnce(async () => ({ tokens: [{ id: "token", symbol: "WHOLE", name: "Whole", decimals: 0, chainId: 1 }] }) as never);
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
    renderForm();
    await waitFor(() => expect(screen.getByRole("button", { name: "publishBounty" })).not.toBeDisabled());
    const amount = screen.getByLabelText("bountyAmount") as HTMLInputElement;
    fireEvent.change(amount, { target: { value: "100" } });
    expect(amount.validity.valid).toBe(true);
    fireEvent.change(amount, { target: { value: "100.5" } });
    fireEvent.blur(amount);
    expect(screen.getByText(/at most 0 decimal places|Reward must be between/)).toBeInTheDocument();
  });

  it("renders Markdown headings in the description preview", async () => {
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
    renderForm();
    await waitFor(() => expect(screen.getByRole("button", { name: "publishBounty" })).not.toBeDisabled());
    fireEvent.change(screen.getByLabelText("descriptionLabel"), { target: { value: "## Expected result\nA sufficiently detailed scope for this bounty." } });
    fireEvent.click(screen.getByRole("tab", { name: "Preview" }));
    expect(within(screen.getByTestId("description-preview")).getByRole("heading", { name: "Expected result" })).toBeInTheDocument();
  });

  it.each([
    ["too many criteria", "A sufficiently detailed scope for this bounty.", Array.from({ length: 21 }, (_, index) => `Outcome ${index + 1}`).join("\n"), "Enter at most 20 acceptance criteria."],
    ["combined description too long", "A".repeat(4980), "The final outcome must be documented.", "Description and acceptance criteria must fit within 5000 characters."],
  ])("rejects %s before publishing", async (_reason, description, criteria, message) => {
    request.mockClear();
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
    renderForm();
    await waitFor(() => expect(screen.getByRole("button", { name: "publishBounty" })).not.toBeDisabled());
    fireEvent.change(screen.getByLabelText("titleLabel"), { target: { value: "A valid issue title" } });
    fireEvent.change(screen.getByLabelText("descriptionLabel"), { target: { value: description } });
    fireEvent.change(screen.getByLabelText("Acceptance criteria"), { target: { value: criteria } });
    fireEvent.submit(screen.getByRole("button", { name: "publishBounty" }).closest("form")!);
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(request.mock.calls.every(([query]) => !query.includes("mutation CreateIssue"))).toBe(true);
  });
});
