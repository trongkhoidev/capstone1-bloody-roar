import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CreateIssueForm, draftStorageKey } from "@/components/issues/create-issue-form";
import { GraphQLRequestError } from "@/lib/graphql-client";
import { useAuthStore } from "@/lib/store/use-auth-store";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { acceptanceCriteria } from "@bloody-roar/shared/testgen/focus";

const { request, push, mock, upload } = vi.hoisted(() => ({
  upload: vi.fn(async () => ({ attachmentId: "att", sha256: "", fileUrl: "" })),
  mock: { source: null as unknown, images: [] as unknown[] },
  request: vi.fn(async (query: string, _variables?: { input: { description: string } }): Promise<unknown> => {
    if (query.includes("mutation CreateIssue")) return { createIssue: { id: "new-issue", title: "A valid title", status: "OPEN" } };
    if (query.includes("mutation UpdateIssue")) return { updateIssue: { id: "new-issue" } };
    if (query.includes("mutation PublishIssue")) return { publishIssue: { id: "new-issue" } };
    if (query.includes("mutation DraftCriteria")) return { generateTestCases: [] };
    if (query.includes("query Source")) return { issueSource: mock.source };
    if (query.includes("query DraftImages")) return { issue: { attachments: mock.images } };
    if (query.includes("mutation DetachIssueImage")) return { detachIssueImage: true };
    if (query.includes("query TaskTestCases")) return { testCases: [] };
    return { tokens: [{ id: "token", symbol: "USDC", name: "USD", decimals: 6, chainId: 1 }] };
  }),
  push: vi.fn(),
}));
vi.mock("@/lib/graphql-client", async (importOriginal) => ({ ...await importOriginal<object>(), graphqlRequest: request }));
vi.mock("@/lib/upload", async (importOriginal) => ({ ...await importOriginal<object>(), uploadFile: upload }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

function renderForm() {
  const client = new QueryClient();
  return { ...render(<QueryClientProvider client={client}><CreateIssueForm /></QueryClientProvider>), client };
}

const calls = (name: string) => (request.mock.calls as unknown as [string, unknown][]).filter(([query]) => query.includes(name));

async function fillStepOne() {
  await waitFor(() => expect(screen.getByRole("button", { name: "Continue" })).not.toBeDisabled());
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "A valid issue title" } });
  fireEvent.change(screen.getByLabelText("Description"), { target: { value: "A sufficiently detailed scope for this bounty." } });
}

describe("post bounty wizard", () => {
  beforeEach(() => {
    request.mockClear();
    push.mockClear();
    mock.source = null;
    mock.images = [];
    window.localStorage.clear();
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
  });

  it("shows field errors when invalid fields are submitted or blurred", async () => {
    renderForm();
    await waitFor(() => expect(screen.getByRole("button", { name: "Continue" })).not.toBeDisabled());
    fireEvent.invalid(screen.getByLabelText("Title"));
    fireEvent.blur(screen.getByLabelText("Description"));
    expect(screen.getByText("Title must contain 10–120 characters.")).toBeTruthy();
    expect(screen.getByText("Scope must contain 30–5000 characters.")).toBeTruthy();
  });

  it.each(["          ", "  short  "])("rejects a title that is too short after trimming: %j", async (title) => {
    renderForm();
    await waitFor(() => expect(screen.getByRole("button", { name: "Continue" })).not.toBeDisabled());
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: title } });
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "A sufficiently detailed scope for this bounty." } });
    fireEvent.submit(screen.getByRole("button", { name: "Continue" }).closest("form")!);
    expect(screen.getByText("Title must contain 10–120 characters.")).toBeTruthy();
    expect(calls("mutation CreateIssue")).toHaveLength(0);
  });

  it("clears a field error while the value is being fixed, before the field loses focus", async () => {
    renderForm();
    await waitFor(() => expect(screen.getByRole("button", { name: "Continue" })).not.toBeDisabled());
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByText("Title must contain 10–120 characters.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "still bad" } });
    expect(screen.getByText("Title must contain 10–120 characters.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "A valid bounty title" } });
    expect(screen.queryByText("Title must contain 10–120 characters.")).toBeNull();
  });

  it("rejects a repository outside GitHub before saving the draft", async () => {
    renderForm();
    await fillStepOne();
    fireEvent.change(screen.getByLabelText("GitHub repository (optional)"), { target: { value: "https://example.com/owner/repo" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByText("Enter a full repository URL, such as https://github.com/owner/repo.")).toBeTruthy();
    expect(calls("mutation CreateIssue")).toHaveLength(0);
  });

  it("suggests similar bounties after the description is filled in, and never blocks posting", async () => {
    renderForm();
    await waitFor(() => expect(screen.getByRole("button", { name: "Continue" })).not.toBeDisabled());
    const title = screen.getByLabelText("Title"), description = screen.getByLabelText("Description");
    fireEvent.change(title, { target: { value: "Coupon total turns negative" } });
    fireEvent.blur(title);
    expect(calls("SimilarIssues")).toHaveLength(0);
    fireEvent.change(description, { target: { value: "Applying one coupon twice makes the total negative." } });
    request.mockImplementationOnce(async () => ({ similarIssues: [
      { id: "old", title: "Negative total after coupon", status: "COMPLETED", verdict: "RELATED", mine: false },
      { id: "own", title: "Coupon applied twice", status: "OPEN", verdict: "DUPLICATE", mine: true },
    ] }));
    fireEvent.blur(description);
    const box = await screen.findByRole("region", { name: "Similar bounties" });
    expect(within(box).getByRole("link", { name: /Coupon applied twice/ })).toHaveAttribute("href", "/issues/own");
    expect(box).toHaveTextContent("Possible duplicate");
    expect(box).toHaveTextContent("Your bounty");
    fireEvent.blur(description);
    expect(calls("SimilarIssues")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("heading", { name: "Draft criteria with AI" })).toBeTruthy();
  });

  it("keeps the duplicate warning when a later check fails, and checks the same text again", async () => {
    renderForm();
    await waitFor(() => expect(screen.getByRole("button", { name: "Continue" })).not.toBeDisabled());
    const description = screen.getByLabelText("Description");
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Coupon total turns negative" } });
    fireEvent.change(description, { target: { value: "Applying one coupon twice makes the total negative." } });
    request.mockImplementationOnce(async () => ({ similarIssues: [{ id: "own", title: "Coupon applied twice", status: "OPEN", verdict: "DUPLICATE", mine: true }] }));
    fireEvent.blur(description);
    await screen.findByRole("region", { name: "Similar bounties" });
    fireEvent.change(description, { target: { value: "Applying one coupon twice makes the order total negative." } });
    request.mockRejectedValueOnce(new Error("Too many similarity checks. Try again later."));
    fireEvent.blur(description);
    await waitFor(() => expect(calls("SimilarIssues")).toHaveLength(2));
    await new Promise((resolve) => setTimeout(resolve));
    expect(screen.getByRole("region", { name: "Similar bounties" })).toBeInTheDocument();
    request.mockImplementationOnce(async () => ({ similarIssues: [] }));
    fireEvent.blur(description);
    await waitFor(() => expect(screen.queryByRole("region", { name: "Similar bounties" })).toBeNull());
    expect(calls("SimilarIssues")).toHaveLength(3);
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
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("A valid issue title"));
    expect(screen.getByLabelText("Description")).toHaveValue("A sufficiently detailed scope for this bounty.");
  });

  it("does not load another account's draft", async () => {
    window.localStorage.setItem(draftStorageKey("someone-else"), JSON.stringify({ title: "Somebody else's bounty", draftId: "their-issue" }));
    renderForm();
    await waitFor(() => expect(screen.getByRole("button", { name: "Continue" })).not.toBeDisabled());
    expect(screen.getByLabelText("Title")).toHaveValue("");
  });

  it("drops a restored draft and starts an empty bounty", async () => {
    window.localStorage.setItem(draftStorageKey("u"), JSON.stringify({ title: "A valid issue title", description: "A sufficiently detailed scope for this bounty.", draftId: "old-issue" }));
    renderForm();
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("A valid issue title"));
    expect(screen.getByRole("note").children).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Start a new bounty" }));
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue(""));
    expect(screen.queryByRole("button", { name: "Start a new bounty" })).toBeNull();
    await fillStepOne();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("heading", { name: "Draft criteria with AI" })).toBeTruthy();
    expect(calls("mutation CreateIssue")).toHaveLength(1);
    expect(calls("mutation UpdateIssue")).toHaveLength(0);
  });

  it("stays on step 1 with the failed image and a lasting error until the upload works", async () => {
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:preview"), revokeObjectURL: vi.fn() }));
    upload.mockRejectedValueOnce(new Error("Failed to fetch"));
    renderForm();
    await fillStepOne();
    fireEvent.change(screen.getByLabelText(/Images \(optional/), { target: { files: [new File(["x"], "shot.png", { type: "image/png" })] } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByText(/shot.png could not be uploaded/)).toBeVisible();
    expect(calls("mutation CreateIssue")).toHaveLength(1);
    expect(screen.queryByRole("heading", { name: "Draft criteria with AI" })).toBeNull();
    expect(screen.getByRole("img", { name: "shot.png" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("heading", { name: "Draft criteria with AI" })).toBeTruthy();
    expect(upload).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/shot.png could not be uploaded/)).toBeNull();
  });

  it("starts a new draft when the saved one can no longer be edited", async () => {
    window.localStorage.setItem(draftStorageKey("u"), JSON.stringify({ title: "A valid issue title", description: "A sufficiently detailed scope for this bounty.", draftId: "taken-issue", savedInput: "stale" }));
    renderForm();
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("A valid issue title"));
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
    expect(screen.getByLabelText("Title")).toHaveValue("A valid issue title");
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

  it("saves an edited reward before publishing when the stepper skips to review", async () => {
    renderForm();
    await fillStepOne();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(await screen.findByRole("button", { name: "Back" }));
    fireEvent.change(screen.getByLabelText("Reward amount"), { target: { value: "500" } });
    fireEvent.click(screen.getByRole("button", { name: /Review and publish/ }));
    const publish = await screen.findByRole("button", { name: "Publish bounty" });
    await waitFor(() => expect(publish).not.toBeDisabled());
    fireEvent.click(publish);
    await waitFor(() => expect(push).toHaveBeenCalledWith("/issues/new-issue"));
    expect(calls("mutation UpdateIssue")[0]?.[1]).toMatchObject({ input: { id: "new-issue", bountyAmount: "500" } });
  });

  it("clears the repository, duration and deadline when their fields are emptied", async () => {
    renderForm();
    await fillStepOne();
    fireEvent.change(screen.getByLabelText("GitHub repository (optional)"), { target: { value: "https://github.com/org/repo" } });
    fireEvent.change(screen.getByLabelText("Estimated duration"), { target: { value: "3 days" } });
    fireEvent.change(screen.getByLabelText("Application deadline"), { target: { value: "2999-01-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(await screen.findByRole("button", { name: "Back" }));
    fireEvent.change(screen.getByLabelText("GitHub repository (optional)"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Estimated duration"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Application deadline"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await screen.findByRole("heading", { name: "Draft criteria with AI" });
    expect(calls("mutation UpdateIssue")[0]?.[1]).toMatchObject({ input: { githubRepo: null, timeEstimate: null, expiresAt: null } });
  });

  it("keeps the note for AI after a reload and sends it when drafting", async () => {
    const first = renderForm();
    await fillStepOne();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.change(await screen.findByLabelText("Note for AI (optional)"), { target: { value: "Round half up." } });
    await waitFor(() => expect(window.localStorage.getItem(draftStorageKey("u"))).toContain("Round half up."));
    first.unmount();
    renderForm();
    expect(await screen.findByLabelText("Note for AI (optional)")).toHaveValue("Round half up.");
    expect(screen.queryByLabelText("Title")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Draft criteria with AI" }));
    await waitFor(() => expect(calls("mutation DraftCriteria")[0]?.[1]).toEqual({ issueId: "new-issue", hint: "Round half up." }));
  });

  it("shows a restored draft's saved images, lists them before publishing and removes one", async () => {
    mock.images = [{ id: "img1", fileName: "image.png", fileUrl: "https://files.test/image.png" }];
    window.localStorage.setItem(draftStorageKey("u"), JSON.stringify({ title: "A valid issue title", description: "A sufficiently detailed scope for this bounty.", draftId: "new-issue", step: 3 }));
    renderForm();
    expect(await screen.findByText(/1 image will be public with this bounty: image.png/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /Describe/ }));
    expect(await screen.findByRole("img", { name: "image.png" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Remove image.png" }));
    await waitFor(() => expect(screen.queryByRole("img", { name: "image.png" })).toBeNull());
    expect(calls("mutation DetachIssueImage")[0]?.[1]).toEqual({ issue: "new-issue", attachment: "img1" });
  });

  it("hides AI criteria drafting for a bug fix with runnable source", async () => {
    mock.source = { status: "READY", framework: "vitest", repoUrl: null, ref: null, commitSha: null, error: null, fileTree: [{ path: "src/fee.ts" }] };
    renderForm();
    await fillStepOne();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByText(/fill in the bug brief/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Draft criteria with AI" })).toBeNull();
  });

  it("loads the saved source when a restored draft goes straight to review", async () => {
    mock.source = { status: "READY", framework: "vitest", repoUrl: null, ref: null, commitSha: null, error: null, fileTree: [{ path: "src/fee.ts" }] };
    const input = { title: "A valid issue title", description: "A sufficiently detailed scope for this bounty.", category: "BUG_FIX", bountyAmount: "100", tokenId: "token", requiredSkills: [], difficulty: "Hard", timeEstimate: null, expiresAt: null, githubRepo: null };
    window.localStorage.setItem(draftStorageKey("u"), JSON.stringify({ title: input.title, description: input.description, category: "BUG_FIX", amount: 100, skills: [], difficulty: "Hard", draftId: "new-issue", savedInput: JSON.stringify(input) }));
    renderForm();
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("A valid issue title"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Continue" })).not.toBeDisabled());
    fireEvent.click(screen.getByRole("button", { name: /Review and publish/ }));
    await screen.findByRole("button", { name: "Publish bounty" });
    await waitFor(() => expect(screen.queryByText(/Without source code/)).toBeNull());
  });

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
    await waitFor(() => expect(screen.getByRole("button", { name: "Continue" })).not.toBeDisabled());
    const choices = within(screen.getByRole("radiogroup", { name: "Difficulty" }));
    expect(choices.getByRole("radio", { name: "Hard" })).toHaveAttribute("aria-checked", "false");
    fireEvent.click(choices.getByRole("radio", { name: "Expert" }));
    expect(choices.getByRole("radio", { name: "Expert" })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(choices.getByRole("radio", { name: "Expert" }));
    expect(choices.getByRole("radio", { name: "Expert" })).toHaveAttribute("aria-checked", "false");
  });
  it("appends entered acceptance criteria to the submitted description", async () => {
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
    renderForm();
    await waitFor(() => expect(screen.getByRole("button", { name: "Continue" })).not.toBeDisabled());
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "A valid issue title" } });
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "A sufficiently detailed scope for this bounty." } });
    fireEvent.change(screen.getByLabelText("Acceptance criteria"), { target: { value: "- First outcome\n2. Second outcome" } });
    fireEvent.submit(screen.getByRole("button", { name: "Continue" }).closest("form")!);
    await waitFor(() => expect(request.mock.calls.some(([query]) => query.includes("mutation CreateIssue"))).toBe(true));
    const call = request.mock.calls.filter(([query]) => query.includes("mutation CreateIssue")).at(-1);
    expect(call?.[1]?.input.description).toBe("A sufficiently detailed scope for this bounty.\n\n## Acceptance criteria\n- First outcome\n- Second outcome");
  });

  it("keeps entered criteria readable when the description has an empty criteria heading", async () => {
    request.mockClear();
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
    renderForm();
    await waitFor(() => expect(screen.getByRole("button", { name: "Continue" })).not.toBeDisabled());
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "A valid issue title" } });
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "A sufficiently detailed scope for this bounty.\n\n## Acceptance criteria\nSee below" } });
    fireEvent.change(screen.getByLabelText("Acceptance criteria"), { target: { value: "Decline expired card" } });
    fireEvent.submit(screen.getByRole("button", { name: "Continue" }).closest("form")!);
    await waitFor(() => expect(request.mock.calls.some(([query]) => query.includes("mutation CreateIssue"))).toBe(true));
    const call = request.mock.calls.filter(([query]) => query.includes("mutation CreateIssue")).at(-1);
    expect(acceptanceCriteria(call?.[1]?.input.description ?? "")).toEqual(["Decline expired card"]);
  });

  it("uses criteria already present in the description", async () => {
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
    renderForm();
    await waitFor(() => expect(screen.getByRole("button", { name: "Continue" })).not.toBeDisabled());
    const description = "A sufficiently detailed scope for this bounty.\n\n**Acceptance criteria**\n- Existing outcome";
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "A valid issue title" } });
    fireEvent.change(screen.getByLabelText("Acceptance criteria"), { target: { value: "Ignored outcome" } });
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: description } });
    expect(screen.getByText(/the lines below will not be saved/i)).toBeTruthy();
    fireEvent.submit(screen.getByRole("button", { name: "Continue" }).closest("form")!);
    await waitFor(() => expect(request.mock.calls.some(([query]) => query.includes("mutation CreateIssue"))).toBe(true));
    const call = request.mock.calls.filter(([query]) => query.includes("mutation CreateIssue")).at(-1);
    expect(call?.[1]?.input.description).toBe(description);
  });

  it("does not validate ignored criteria when the description already has a list", async () => {
    request.mockClear();
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
    renderForm();
    await waitFor(() => expect(screen.getByRole("button", { name: "Continue" })).not.toBeDisabled());
    const description = "A sufficiently detailed scope for this bounty.\n\n## Acceptance criteria\n- Existing outcome";
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "A valid issue title" } });
    fireEvent.change(screen.getByLabelText("Acceptance criteria"), { target: { value: Array.from({ length: 21 }, (_, index) => `Ignored ${index}`).join("\n") } });
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: description } });
    fireEvent.submit(screen.getByRole("button", { name: "Continue" }).closest("form")!);
    await waitFor(() => expect(request.mock.calls.some(([query]) => query.includes("mutation CreateIssue"))).toBe(true));
    expect(request.mock.calls.filter(([query]) => query.includes("mutation CreateIssue")).at(-1)?.[1]?.input.description).toBe(description);
  });

  it("blocks an empty amount and omits unselected difficulty", async () => {
    request.mockClear();
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
    renderForm();
    await waitFor(() => expect(screen.getByRole("button", { name: "Continue" })).not.toBeDisabled());
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "A valid issue title" } });
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "A sufficiently detailed scope for this bounty." } });
    fireEvent.change(screen.getByLabelText("Reward amount"), { target: { value: "" } });
    fireEvent.submit(screen.getByRole("button", { name: "Continue" }).closest("form")!);
    expect(screen.getByText(/Reward must be between/)).toBeInTheDocument();
    expect(request.mock.calls.every(([query]) => !query.includes("mutation CreateIssue"))).toBe(true);
    fireEvent.change(screen.getByLabelText("Reward amount"), { target: { value: "100" } });
    fireEvent.submit(screen.getByRole("button", { name: "Continue" }).closest("form")!);
    await waitFor(() => expect(request.mock.calls.some(([query]) => query.includes("mutation CreateIssue"))).toBe(true));
    const call = request.mock.calls.filter(([query]) => query.includes("mutation CreateIssue")).at(-1);
    expect(call?.[1]?.input).not.toHaveProperty("difficulty");
  });

  it("accepts a whole amount for a token without decimals", async () => {
    request.mockImplementationOnce(async () => ({ tokens: [{ id: "token", symbol: "WHOLE", name: "Whole", decimals: 0, chainId: 1 }] }) as never);
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
    renderForm();
    await waitFor(() => expect(screen.getByRole("button", { name: "Continue" })).not.toBeDisabled());
    const amount = screen.getByLabelText("Reward amount") as HTMLInputElement;
    fireEvent.change(amount, { target: { value: "100" } });
    expect(amount.validity.valid).toBe(true);
    fireEvent.change(amount, { target: { value: "100.5" } });
    fireEvent.blur(amount);
    expect(screen.getByText(/at most 0 decimal places|Reward must be between/)).toBeInTheDocument();
  });

  it("renders Markdown headings in the description preview", async () => {
    useAuthStore.setState({ user: { id: "u", role: "CLIENT" } as never, status: "authenticated" });
    renderForm();
    await waitFor(() => expect(screen.getByRole("button", { name: "Continue" })).not.toBeDisabled());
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
    await waitFor(() => expect(screen.getByRole("button", { name: "Continue" })).not.toBeDisabled());
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "A valid issue title" } });
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: description } });
    fireEvent.change(screen.getByLabelText("Acceptance criteria"), { target: { value: criteria } });
    fireEvent.submit(screen.getByRole("button", { name: "Continue" }).closest("form")!);
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(request.mock.calls.every(([query]) => !query.includes("mutation CreateIssue"))).toBe(true);
  });
});
