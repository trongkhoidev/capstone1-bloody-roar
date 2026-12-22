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

function renderForm() {
  const client = new QueryClient();
  return { ...render(<QueryClientProvider client={client}><CreateIssueForm /></QueryClientProvider>), client };
}

const next = () => fireEvent.submit(screen.getByLabelText("Title").closest("form")!);
const publish = () => { next(); next(); next(); };
const ready = () => waitFor(() => expect(screen.getByLabelText("Reward token")).toHaveValue("token"));

describe("create issue validation", () => {
  it("shows criteria as a separate styled field", async () => {
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
    renderForm();
    const criteria = await screen.findByLabelText("Acceptance criteria");
    expect(criteria).toHaveClass("inp");
    expect(criteria).not.toHaveClass("ed-area");
    expect(screen.getByLabelText("Description").closest(".field")).not.toContainElement(criteria);
    expect(criteria).toHaveAttribute("aria-describedby", "issue-criteria-hint");
  });
  it("warns when description criteria would replace entered lines", async () => {
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
    renderForm();
    const criteria = await screen.findByLabelText("Acceptance criteria");
    expect(screen.getByLabelText("Description")).not.toHaveAttribute("placeholder", expect.stringContaining("Acceptance criteria"));
    fireEvent.change(criteria, { target: { value: "A successful result" } });
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "A sufficiently detailed scope for this bounty.\n\n## Acceptance criteria\n- x" } });
    expect(screen.getByText("Your description already has an Acceptance criteria section, so the lines below will not be saved. Remove that section to use this box.")).toHaveClass("text-[var(--warn)]");
  });
  it("labels the difficulty choices and selects one option at a time", async () => {
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
    renderForm();
    await ready();
    const choices = within(screen.getByRole("radiogroup", { name: "Difficulty" }));
    expect(choices.getByRole("radio", { name: "Hard" })).toHaveAttribute("aria-checked", "false");
    fireEvent.click(choices.getByRole("radio", { name: "Expert" }));
    expect(choices.getByRole("radio", { name: "Expert" })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(choices.getByRole("radio", { name: "Expert" }));
    expect(choices.getByRole("radio", { name: "Expert" })).toHaveAttribute("aria-checked", "false");
  });
  it("shows field errors when invalid fields are submitted or blurred", async () => {
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
    renderForm();
    await ready();
    fireEvent.blur(screen.getByLabelText("Title"));
    fireEvent.blur(screen.getByLabelText("Description"));
    expect(screen.getByText("Title must contain 10–120 characters.")).toBeTruthy();
    expect(screen.getByText("Scope must contain 30–5000 characters.")).toBeTruthy();
  });
  it("clears a field error while the value is being fixed, before the field loses focus", async () => {
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
    renderForm();
    await ready();
    next();
    expect(screen.getByText("Title must contain 10–120 characters.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "still bad" } });
    expect(screen.getByText("Title must contain 10–120 characters.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "A valid bounty title" } });
    expect(screen.queryByText("Title must contain 10–120 characters.")).toBeNull();
  });
  it.each(["          ", "  short  "])("rejects a title that is too short after trimming: %j", async (title) => {
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
    renderForm();
    await ready();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: title } });
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "A sufficiently detailed scope for this bounty." } });
    publish();
    expect(screen.getByText("Title must contain 10–120 characters.")).toBeTruthy();
    expect(request.mock.calls.every(([query]) => !query.includes("mutation CreateIssue"))).toBe(true);
  });

  it("invalidates marketplace pages and navigates after creating an issue", async () => {
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
    const { client } = renderForm();
    client.setQueryData(["marketplace-issues", { search: "test" }], { issues: [] });
    await ready();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "A valid issue title" } });
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "A sufficiently detailed scope for this bounty." } });
    publish();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/issues/new-issue?setup=1"));
    expect(client.getQueryState(["marketplace-issues", { search: "test" }])?.isInvalidated).toBe(true);
  });

  it("appends entered acceptance criteria to the submitted description", async () => {
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
    renderForm();
    await ready();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "A valid issue title" } });
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "A sufficiently detailed scope for this bounty." } });
    fireEvent.change(screen.getByLabelText("Acceptance criteria"), { target: { value: "- First outcome\n2. Second outcome" } });
    publish();
    await waitFor(() => expect(request.mock.calls.some(([query]) => query.includes("mutation CreateIssue"))).toBe(true));
    const call = request.mock.calls.filter(([query]) => query.includes("mutation CreateIssue")).at(-1);
    expect(call?.[1]?.input.description).toBe("A sufficiently detailed scope for this bounty.\n\n## Acceptance criteria\n- First outcome\n- Second outcome");
  });

  it("keeps entered criteria readable when the description has an empty criteria heading", async () => {
    request.mockClear();
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
    renderForm();
    await ready();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "A valid issue title" } });
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "A sufficiently detailed scope for this bounty.\n\n## Acceptance criteria\nSee below" } });
    fireEvent.change(screen.getByLabelText("Acceptance criteria"), { target: { value: "Decline expired card" } });
    publish();
    await waitFor(() => expect(request.mock.calls.some(([query]) => query.includes("mutation CreateIssue"))).toBe(true));
    const call = request.mock.calls.filter(([query]) => query.includes("mutation CreateIssue")).at(-1);
    expect(acceptanceCriteria(call?.[1]?.input.description ?? "")).toEqual(["Decline expired card"]);
  });

  it("uses criteria already present in the description", async () => {
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
    renderForm();
    await ready();
    const description = "A sufficiently detailed scope for this bounty.\n\n**Acceptance criteria**\n- Existing outcome";
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "A valid issue title" } });
    fireEvent.change(screen.getByLabelText("Acceptance criteria"), { target: { value: "Ignored outcome" } });
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: description } });
    expect(screen.getByText(/the lines below will not be saved/i)).toBeTruthy();
    publish();
    await waitFor(() => expect(request.mock.calls.some(([query]) => query.includes("mutation CreateIssue"))).toBe(true));
    const call = request.mock.calls.filter(([query]) => query.includes("mutation CreateIssue")).at(-1);
    expect(call?.[1]?.input.description).toBe(description);
  });

  it("does not validate ignored criteria when the description already has a list", async () => {
    request.mockClear();
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
    renderForm();
    await ready();
    const description = "A sufficiently detailed scope for this bounty.\n\n## Acceptance criteria\n- Existing outcome";
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "A valid issue title" } });
    fireEvent.change(screen.getByLabelText("Acceptance criteria"), { target: { value: Array.from({ length: 21 }, (_, index) => `Ignored ${index}`).join("\n") } });
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: description } });
    publish();
    await waitFor(() => expect(request.mock.calls.some(([query]) => query.includes("mutation CreateIssue"))).toBe(true));
    expect(request.mock.calls.filter(([query]) => query.includes("mutation CreateIssue")).at(-1)?.[1]?.input.description).toBe(description);
  });

  it("moves through the steps one at a time and stops at the first incomplete one", async () => {
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
    renderForm();
    await ready();
    const steps = within(screen.getByRole("list", { name: "Steps" })).getAllByRole("listitem");
    expect(steps.map((step) => step.textContent)).toEqual(["1Basics", "2Scope & criteria", "3Budget & deadlines"]);
    expect(steps[0]).toHaveClass("on");
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(steps[0]).toHaveClass("on");
    expect(screen.getByLabelText("Title")).toHaveFocus();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "A valid issue title" } });
    fireEvent.click(within(steps[2]!).getByRole("button"));
    expect(steps[0]).toHaveClass("done");
    expect(steps[1]).toHaveClass("on");
    expect(screen.getByLabelText("Description")).toHaveFocus();
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "A sufficiently detailed scope for this bounty." } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(steps[2]).toHaveClass("on");
    expect(screen.getByRole("heading", { name: "Step 3 of 3: Budget & deadlines" })).toHaveFocus();
    expect(screen.getByRole("button", { name: "Publish bounty" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(steps[1]).toHaveClass("on");
    expect(screen.getByLabelText("Description")).toHaveValue("A sufficiently detailed scope for this bounty.");
  });

  it.each([
    ["100", "100 USDC", "10 USDC", "110 USDC"],
    ["12.345678", "12.345678 USDC", "1.234567 USDC", "13.580245 USDC"],
  ])("shows the exact fee and deposit for a reward of %s", async (amount, reward, fee, total) => {
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
    renderForm();
    await ready();
    fireEvent.change(screen.getByLabelText("Reward amount"), { target: { value: amount } });
    expect(screen.getByTestId("post-reward").textContent).toBe(reward);
    expect(screen.getByTestId("post-fee").textContent).toBe(fee);
    expect(screen.getByTestId("post-total").textContent).toBe(total);
  });

  it("rejects a repository outside GitHub before publishing", async () => {
    request.mockClear();
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
    renderForm();
    await ready();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "A valid issue title" } });
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "A sufficiently detailed scope for this bounty." } });
    fireEvent.change(document.getElementById("github-repo")!, { target: { value: "github.com/owner/repo" } });
    publish();
    expect(screen.getByText("Enter a full repository URL, such as https://github.com/owner/repo.")).toBeInTheDocument();
    expect(request.mock.calls.every(([query]) => !query.includes("mutation CreateIssue"))).toBe(true);
  });

  it("blocks an empty amount and omits unselected difficulty", async () => {
    request.mockClear();
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
    renderForm();
    await ready();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "A valid issue title" } });
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "A sufficiently detailed scope for this bounty." } });
    fireEvent.change(screen.getByLabelText("Reward amount"), { target: { value: "" } });
    publish();
    expect(screen.getByText(/Reward must be between/)).toBeInTheDocument();
    expect(request.mock.calls.every(([query]) => !query.includes("mutation CreateIssue"))).toBe(true);
    fireEvent.change(screen.getByLabelText("Reward amount"), { target: { value: "100" } });
    publish();
    await waitFor(() => expect(request.mock.calls.some(([query]) => query.includes("mutation CreateIssue"))).toBe(true));
    const call = request.mock.calls.filter(([query]) => query.includes("mutation CreateIssue")).at(-1);
    expect(call?.[1]?.input).not.toHaveProperty("difficulty");
  });

  it("accepts a whole amount for a token without decimals", async () => {
    request.mockImplementationOnce(async () => ({ tokens: [{ id: "token", symbol: "WHOLE", name: "Whole", decimals: 0, chainId: 1 }] }) as never);
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
    renderForm();
    await ready();
    const amount = screen.getByLabelText("Reward amount") as HTMLInputElement;
    fireEvent.change(amount, { target: { value: "100" } });
    expect(amount.validity.valid).toBe(true);
    fireEvent.change(amount, { target: { value: "100.5" } });
    fireEvent.blur(amount);
    expect(screen.getByText(/at most 0 decimal places|Reward must be between/)).toBeInTheDocument();
  });

  it("suggests similar bounties after the description is filled in, and never blocks posting", async () => {
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
    request.mockClear();
    renderForm();
    await ready();
    const title = screen.getByLabelText("Title"), description = screen.getByLabelText("Description");
    const asked = () => request.mock.calls.filter(([query]) => query.includes("SimilarIssues"));
    fireEvent.change(title, { target: { value: "Coupon total turns negative" } });
    fireEvent.blur(title);
    expect(asked()).toHaveLength(0);
    next();
    fireEvent.change(description, { target: { value: "Applying one coupon twice makes the total negative." } });
    request.mockImplementationOnce(async () => ({ similarIssues: [
      { id: "old", title: "Negative total after coupon", status: "COMPLETED", verdict: "RELATED", mine: false },
      { id: "own", title: "Coupon applied twice", status: "OPEN", verdict: "DUPLICATE", mine: true },
    ] }) as never);
    fireEvent.blur(description);
    const box = await screen.findByRole("region", { name: "Similar bounties" });
    expect(within(box).getByRole("link", { name: /Coupon applied twice/ })).toHaveAttribute("href", "/issues/own");
    expect(box).toHaveTextContent("Possible duplicate");
    expect(box).toHaveTextContent("Your bounty");
    fireEvent.blur(description);
    expect(asked()).toHaveLength(1);
    next();
    expect(screen.getByRole("button", { name: "Publish bounty" })).not.toBeDisabled();
  });

  it("keeps the duplicate warning when a later check fails, and checks the same text again", async () => {
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
    request.mockClear();
    renderForm();
    await ready();
    const title = screen.getByLabelText("Title"), description = screen.getByLabelText("Description");
    const asked = () => request.mock.calls.filter(([query]) => query.includes("SimilarIssues"));
    fireEvent.change(title, { target: { value: "Coupon total turns negative" } });
    next();
    fireEvent.change(description, { target: { value: "Applying one coupon twice makes the total negative." } });
    request.mockImplementationOnce(async () => ({ similarIssues: [{ id: "own", title: "Coupon applied twice", status: "OPEN", verdict: "DUPLICATE", mine: true }] }) as never);
    fireEvent.blur(description);
    await screen.findByRole("region", { name: "Similar bounties" });
    fireEvent.change(description, { target: { value: "Applying one coupon twice makes the order total negative." } });
    request.mockRejectedValueOnce(new Error("Too many similarity checks. Try again later."));
    fireEvent.blur(description);
    await waitFor(() => expect(asked()).toHaveLength(2));
    await new Promise((resolve) => setTimeout(resolve));
    expect(screen.getByRole("region", { name: "Similar bounties" })).toBeInTheDocument();
    request.mockImplementationOnce(async () => ({ similarIssues: [] }) as never);
    fireEvent.blur(description);
    await waitFor(() => expect(screen.queryByRole("region", { name: "Similar bounties" })).toBeNull());
    expect(asked()).toHaveLength(3);
  });

  it("renders Markdown headings in the description preview", async () => {
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
    renderForm();
    await ready();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "A valid issue title" } });
    next();
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "## Expected result\nA sufficiently detailed scope for this bounty." } });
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
    await ready();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "A valid issue title" } });
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: description } });
    fireEvent.change(screen.getByLabelText("Acceptance criteria"), { target: { value: criteria } });
    publish();
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(request.mock.calls.every(([query]) => !query.includes("mutation CreateIssue"))).toBe(true);
  });
});
