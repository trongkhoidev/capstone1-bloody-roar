import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CreateIssueForm, draftStorageKey } from "@/components/issues/create-issue-form";
import { GraphQLRequestError } from "@/lib/graphql-client";
import { useAuthStore } from "@/lib/store/use-auth-store";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const { request, push } = vi.hoisted(() => ({
  request: vi.fn(async (query: string): Promise<unknown> => {
    if (query.includes("mutation CreateIssue")) return { createIssue: { id: "new-issue", title: "A valid title", status: "OPEN" } };
    if (query.includes("mutation UpdateIssue")) return { updateIssue: { id: "new-issue" } };
    if (query.includes("mutation PublishIssue")) return { publishIssue: { id: "new-issue" } };
    if (query.includes("mutation DraftCriteria")) return { generateTestCases: [] };
    if (query.includes("query Source")) return { issueSource: null };
    if (query.includes("query TaskTestCases")) return { testCases: [] };
    return { tokens: [{ id: "token", symbol: "USDC", name: "USD", decimals: 6, chainId: 1 }] };
  }),
  push: vi.fn(),
}));
vi.mock("@/lib/graphql-client", async (importOriginal) => ({ ...await importOriginal<object>(), graphqlRequest: request }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/lib/ui-preferences", () => ({ useUiPreferences: () => ({ language: "en", theme: "light", t: (key: string) => key }) }));

function renderForm() {
  const client = new QueryClient();
  return { ...render(<QueryClientProvider client={client}><CreateIssueForm /></QueryClientProvider>), client };
}

const calls = (name: string) => (request.mock.calls as unknown as [string, unknown][]).filter(([query]) => query.includes(name));

async function fillStepOne() {
  await waitFor(() => expect(screen.getByRole("button", { name: "Continue" })).not.toBeDisabled());
  fireEvent.change(screen.getByLabelText("titleLabel"), { target: { value: "A valid issue title" } });
  fireEvent.change(screen.getByLabelText("descriptionLabel"), { target: { value: "A sufficiently detailed scope for this bounty." } });
}

describe("post bounty wizard", () => {
  beforeEach(() => {
    request.mockClear();
    push.mockClear();
    window.localStorage.clear();
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
  });

  it("shows field errors when invalid fields are submitted or blurred", async () => {
    renderForm();
    await waitFor(() => expect(screen.getByRole("button", { name: "Continue" })).not.toBeDisabled());
    fireEvent.invalid(screen.getByLabelText("titleLabel"));
    fireEvent.blur(screen.getByLabelText("descriptionLabel"));
    expect(screen.getByText("Title must contain 10–120 characters.")).toBeTruthy();
    expect(screen.getByText("Scope must contain 30–5000 characters.")).toBeTruthy();
  });

  it.each(["          ", "  short  "])("rejects a title that is too short after trimming: %j", async (title) => {
    renderForm();
    await waitFor(() => expect(screen.getByRole("button", { name: "Continue" })).not.toBeDisabled());
    fireEvent.change(screen.getByLabelText("titleLabel"), { target: { value: title } });
    fireEvent.change(screen.getByLabelText("descriptionLabel"), { target: { value: "A sufficiently detailed scope for this bounty." } });
    fireEvent.submit(screen.getByRole("button", { name: "Continue" }).closest("form")!);
    expect(screen.getByText("Title must contain 10–120 characters.")).toBeTruthy();
    expect(calls("mutation CreateIssue")).toHaveLength(0);
  });

  it("saves a private draft and moves to the source step", async () => {
    renderForm();
    await fillStepOne();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("heading", { name: "Draft criteria with AI" })).toBeTruthy();
    expect(calls("mutation CreateIssue")[0]?.[1]).toMatchObject({ input: { title: "A valid issue title", isDraft: true } });
    expect(push).not.toHaveBeenCalled();
  });

  it("keeps typed content after a reload", async () => {
    const first = renderForm();
    await fillStepOne();
    await waitFor(() => expect(window.localStorage.getItem(draftStorageKey("u"))).toContain("A valid issue title"));
    first.unmount();
    renderForm();
    await waitFor(() => expect(screen.getByLabelText("titleLabel")).toHaveValue("A valid issue title"));
    expect(screen.getByLabelText("descriptionLabel")).toHaveValue("A sufficiently detailed scope for this bounty.");
  });

  it("does not load another account's draft", async () => {
    window.localStorage.setItem(draftStorageKey("someone-else"), JSON.stringify({ title: "Somebody else's bounty", draftId: "their-issue" }));
    renderForm();
    await waitFor(() => expect(screen.getByRole("button", { name: "Continue" })).not.toBeDisabled());
    expect(screen.getByLabelText("titleLabel")).toHaveValue("");
  });

  it("starts a new draft when the saved one can no longer be edited", async () => {
    window.localStorage.setItem(draftStorageKey("u"), JSON.stringify({ title: "A valid issue title", description: "A sufficiently detailed scope for this bounty.", draftId: "taken-issue", savedInput: "stale" }));
    renderForm();
    await waitFor(() => expect(screen.getByLabelText("titleLabel")).toHaveValue("A valid issue title"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Continue" })).not.toBeDisabled());
    request.mockImplementationOnce(async () => { throw new GraphQLRequestError({ message: "A bounty that has been taken cannot be edited", extensions: { code: "ISSUE_NOT_EDITABLE" } } as never); });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(calls("mutation UpdateIssue")).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("heading", { name: "Draft criteria with AI" })).toBeTruthy();
    expect(calls("mutation CreateIssue")).toHaveLength(1);
  });

  it("goes back to step 1 without losing what was typed", async () => {
    renderForm();
    await fillStepOne();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(await screen.findByRole("button", { name: "Back" }));
    expect(screen.getByLabelText("titleLabel")).toHaveValue("A valid issue title");
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await screen.findByRole("heading", { name: "Draft criteria with AI" });
    expect(calls("mutation CreateIssue")).toHaveLength(1);
    expect(calls("mutation UpdateIssue")).toHaveLength(0);
  });

  it("shows when AI is unavailable for drafting criteria", async () => {
    renderForm();
    await fillStepOne();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await screen.findByRole("heading", { name: "Draft criteria with AI" });
    request.mockImplementationOnce(async () => { throw new GraphQLRequestError({ message: "AI off", extensions: { code: "AI_UNAVAILABLE" } } as never); });
    fireEvent.click(screen.getByRole("button", { name: "Draft criteria with AI" }));
    expect(await screen.findByText("AI unavailable. Add criteria by hand in the next step.")).toBeTruthy();
  });

  it("warns about missing automated checks, publishes and opens the bounty", async () => {
    const { client } = renderForm();
    client.setQueryData(["marketplace-issues", { search: "test" }], { issues: [] });
    await fillStepOne();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await screen.findByRole("heading", { name: "Draft criteria with AI" });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    const publish = await screen.findByRole("button", { name: "Publish bounty" });
    await waitFor(() => expect(publish).not.toBeDisabled());
    expect(screen.getByText(/This bounty has no automated checks\./)).toBeTruthy();
    fireEvent.click(publish);
    await waitFor(() => expect(push).toHaveBeenCalledWith("/issues/new-issue"));
    expect(calls("mutation PublishIssue")[0]?.[1]).toEqual({ id: "new-issue" });
    expect(window.localStorage.getItem(draftStorageKey("u"))).toBeNull();
    expect(client.getQueryState(["marketplace-issues", { search: "test" }])?.isInvalidated).toBe(true);
  });

  it("shows why publishing failed next to the button", async () => {
    renderForm();
    await fillStepOne();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await screen.findByRole("heading", { name: "Draft criteria with AI" });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    const publish = await screen.findByRole("button", { name: "Publish bounty" });
    await waitFor(() => expect(publish).not.toBeDisabled());
    request.mockImplementationOnce(async () => { throw new Error("This bounty has expired. Change its expiry date before publishing"); });
    fireEvent.click(publish);
    expect(await screen.findByRole("alert")).toHaveTextContent("This bounty has expired");
    expect(push).not.toHaveBeenCalled();
  });
});
