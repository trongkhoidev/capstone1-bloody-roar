import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ConfirmDialog } from "../components/ui/confirm-dialog";
import { IssueDetailView } from "../components/marketplace/issue-detail-view";

const { request, replace, session, uploadFile, source } = vi.hoisted(() => ({ request: vi.fn(), replace: vi.fn(), uploadFile: vi.fn(), source: { current: null as { status: string; framework?: string | null } | null }, session: { user: { id: "client", role: "CLIENT", walletAddress: "0x1111111111111111111111111111111111111111" } } }));
vi.mock("../lib/graphql-client", async (original) => ({ ...await original<object>(), graphqlRequest: request }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace }), usePathname: () => "/issues/issue", useSearchParams: () => new URLSearchParams(window.location.search) }));
vi.mock("../lib/upload", () => ({ uploadFile }));
vi.mock("../lib/store/use-auth-store", () => ({ useAuthStore: (selector: (state: typeof session) => unknown) => selector(session) }));
vi.mock("socket.io-client", () => ({ io: () => ({ emit: vi.fn(), on: vi.fn(), disconnect: vi.fn() }) }));
vi.mock("../components/issues/source-panel", () => ({ SourcePanel: ({ onSourceChange }: { onSourceChange?: (value: { status: string; framework?: string | null } | null) => void }) => { React.useEffect(() => { if (source.current) onSourceChange?.(source.current); }, [onSourceChange]); return <input aria-label="Repository URL" />; } }));
vi.mock("../components/issues/test-run-panel", () => ({ TestRunPanel: () => null }));
vi.mock("../components/chat/chat-room", () => ({ IssueChatRoom: () => null }));

const headline = "This bounty has no automated checks.";
const explanation = "No automated patch checks or secret screening are enforced for this bounty.";
const person = (id: string) => ({ id, name: id, walletAddress: "0x1111111111111111111111111111111111111111", reputationScore: 0, isGithubVerified: false });
const criterion = { id: "case", title: "Addition works", description: "Verify addition", given: "two numbers", when: "adding", bddThen: "returns sum", isEdgeCase: false, priority: "NORMAL", isApproved: false, testCode: "test()", testFilePath: "__bloodyroar__/sum.test.ts", baseStatus: "passed", expectBaseFail: false };
let noChecks: boolean;
let cases: Array<typeof criterion>;
function renderIssue(queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } }), discussion?: string) {
  return render(<QueryClientProvider client={queryClient}><IssueDetailView issueId="issue" discussion={discussion} /><ConfirmDialog /></QueryClientProvider>);
}
async function showIssue() {
  await act(async () => { renderIssue(); });
}

beforeEach(() => {
  noChecks = true; cases = []; source.current = null; session.user = { ...session.user, id: "client", role: "CLIENT" };
  window.localStorage.clear();
  request.mockReset();
  replace.mockReset();
  request.mockImplementation(async (query: string) => {
    if (query.includes("query IssueDetail") || query.includes("query IssueActions")) return { issue: {
      id: "issue", title: "Fix addition", description: "Fix the sum function.", category: "BUG_FIX", status: "OPEN",
      noExecutableTests: noChecks, bountyAmount: { formatted: "100", raw: "100000000", decimals: 6 },
      clientId: "client", developerId: "developer", client: person("client"), developer: person("developer"),
      token: { symbol: "USDC", name: "USD Coin" }, requiredSkills: [], createdAt: "2026-11-17T00:00:00Z", viewCount: 0,
      attachments: [], viewerCapabilities: {}, escrow: { availableActions: [] },
    } };
    if (query.includes("TaskTestCases")) return { testCases: cases };
    if (query.includes("UpdateTestCase")) { noChecks = false; cases = [{ ...criterion, isApproved: true }]; return { updateTestCase: cases[0] }; }
    if (query.includes("DeleteTestCase")) { noChecks = true; cases = []; return { deleteTestCase: true }; }
    if (query.includes("Reservation")) return { reservation: null };
    if (query.includes("IssueApplications")) return { applications: [] };
    if (query.includes("MyApplications")) return { myApplications: [] };
    if (query.includes("TaskSubmissions")) return { submissions: [] };
    if (query.includes("UnreadMessages")) return { unreadMessageCount: 0 };
    if (query.includes("UnreadDiscussion")) return { unreadNotificationIds: ["notice"] };
    if (query.includes("MarkDiscussionRead")) return { markAllNotificationsRead: 1 };
    if (query.includes("CheckIssueScope")) return { checkIssueScope: { status: "OK", ambiguities: ["Which rounding?"], openQuestions: [], difficulty: "EASY" } };
    if (query.includes("query IssueComments")) return { issueComments: [{ id: "comment-1", body: "Are decimals in scope?", createdAt: "2026-11-17T00:00:00Z", user: person("developer") }] };
    throw new Error(`Unexpected query: ${query}`);
  });
});
afterEach(() => { cleanup(); window.history.replaceState(null, "", "/"); });

describe("workroom discussion and bounty management", () => {
  it("shows the abbreviated fee in the escrow summary", async () => {
    await showIssue();
    const escrow = await screen.findByRole("region", { name: "Escrow summary" });
    expect(within(escrow).getByText("10% fee · client pays")).toBeVisible();
    expect(screen.queryByText("10% platform fee paid by the client")).not.toBeInTheDocument();
  });

  it("shows a profile avatar with the comment and falls back to the wallet when the profile is empty", async () => {
    const handler = request.getMockImplementation()!;
    request.mockImplementation(async (query: string) => {
      if (query.includes("query IssueComments")) return { issueComments: [
        { id: "named-comment", body: "Use decimals.", createdAt: "2026-11-17T00:00:00Z", user: { ...person("client"), name: "Kiho", avatar: "/kiho.png" } },
        { id: "wallet-comment", body: "What precision?", createdAt: "2026-11-17T00:00:00Z", user: { ...person("developer"), name: null, avatar: null } },
      ] };
      return handler(query);
    });
    await showIssue();
    const named = (await screen.findByText("Use decimals.")).closest("article");
    expect(named?.querySelector("img")).toHaveAttribute("src", "/kiho.png");
    expect(named).toHaveTextContent("Kiho");
    expect(named).toHaveTextContent("Owner");
    expect(named?.querySelector("time")).toHaveAttribute("datetime", "2026-11-17T00:00:00Z");
    const wallet = screen.getByText("What precision?").closest("article");
    expect(wallet?.querySelector("[aria-hidden='true']")).toHaveTextContent("1");
    expect(wallet).toHaveTextContent("0x1111…1111");
  });

  it("keeps the checks card between Description and Discussion and reaches it and the scope check from the owner menu", async () => {
    noChecks = false; cases = [{ ...criterion, isApproved: true }];
    await showIssue();
    await screen.findByText("Addition works");
    const discussion = await screen.findByRole("heading", { name: "Discussion" });
    const card = screen.getByRole("heading", { name: "Automated checks" });
    expect(screen.getByRole("heading", { name: "Description" }).compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(card.compareDocumentPosition(discussion) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(card.closest("section")!).queryByRole("button", { name: "Check my scope" })).toBeNull();
    fireEvent.click(screen.getByLabelText("Manage bounty"));
    fireEvent.click(screen.getByRole("button", { name: "Manage source & checks" }));
    await waitFor(() => expect(card).toHaveFocus());
    fireEvent.click(screen.getByLabelText("Manage bounty"));
    fireEvent.click(screen.getByRole("button", { name: "Check my scope" }));
    expect(await screen.findByText("Which rounding?")).toBeVisible();
    fireEvent.click(screen.getByLabelText("Manage bounty"));
    fireEvent.click(screen.getByRole("button", { name: "Edit bounty" }));
    expect(screen.getByRole("heading", { name: "Edit Bounty" })).toBeVisible();
  });

  it("warns about and shows unapproved criteria after the category changes", async () => {
    noChecks = false; cases = [{ ...criterion, isApproved: true }];
    let category = "BUG_FIX";
    const handler = request.getMockImplementation()!;
    request.mockImplementation(async (query: string, variables?: unknown) => {
      if (query.includes("mutation UpdateIssue")) { category = "FEATURE"; cases = [{ ...criterion, isApproved: false }]; return { updateIssue: { id: "issue" } }; }
      const result = await handler(query, variables);
      return result?.issue ? { issue: { ...result.issue, category } } : result;
    });
    await showIssue();
    expect(await screen.findByText("Approved")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Manage bounty"));
    fireEvent.click(screen.getByRole("button", { name: "Edit bounty" }));
    fireEvent.change(screen.getByLabelText("Category"), { target: { value: "FEATURE" } });
    expect(screen.getByText("Changing the category unapproves every criterion.")).toBeVisible();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save changes" })); });
    await screen.findByRole("heading", { name: "Acceptance criteria" });
    await waitFor(() => expect(screen.queryByText("Approved")).not.toBeInTheDocument());
  });

  it("links the unread count to Discussion and marks the displayed notifications read", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderIssue(client);
    await screen.findByText("Are decimals in scope?");
    const handler = request.getMockImplementation()!;
    request.mockImplementation(async (query: string) => {
      if (query.includes("UnreadDiscussion")) return { unreadNotificationIds: ["notice", "next-notice"] };
      if (query.includes("query IssueComments")) {
        const { issueComments } = await handler(query);
        return { issueComments: [...issueComments, { ...issueComments[0], id: "comment-2", body: "What about rounding?" }] };
      }
      return handler(query);
    });
    await act(async () => { await client.invalidateQueries({ queryKey: ["notifications", "client"] }); });
    await screen.findByText("What about rounding?");
    fireEvent.click(await screen.findByRole("button", { name: /Discussion \(2\).*2 new/ }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Discussion" })).toHaveFocus());
    expect(request).toHaveBeenCalledWith(expect.stringContaining("MarkDiscussionRead"), { ids: ["notice", "next-notice"] });
  });

  it("posts a reply under the selected comment and preserves the new-comment draft", async () => {
    const handler = request.getMockImplementation()!;
    request.mockImplementation(async (query: string) => {
      if (query.includes("mutation AddIssueComment")) return { createIssueComment: { id: "reply-1", parentId: "comment-1", body: "Yes, two places.", createdAt: "2026-11-17T00:01:00Z", user: person("client") } };
      return handler(query);
    });
    await showIssue();
    fireEvent.change(screen.getByRole("textbox", { name: "Ask about scope, criteria or timing..." }), { target: { value: "Keep this draft." } });
    fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
    const replyField = screen.getByRole("textbox", { name: "Write a reply…" });
    expect(replyField).toHaveFocus();
    fireEvent.change(replyField, { target: { value: "Yes, two places." } });
    fireEvent.click(screen.getByRole("button", { name: "Post reply" }));
    const thread = await screen.findByRole("group", { name: "Replies" });
    expect(within(thread).getByText("Yes, two places.")).toBeVisible();
    expect(request).toHaveBeenCalledWith(expect.stringContaining("mutation AddIssueComment"), { input: { issueId: "issue", body: "Yes, two places.", parentId: "comment-1" } });
    expect(screen.getByRole("textbox", { name: "Ask about scope, criteria or timing..." })).toHaveValue("Keep this draft.");
  });

  it("focuses the exact reply when opened from a Bell link", async () => {
    const handler = request.getMockImplementation()!;
    request.mockImplementation(async (query: string) => {
      if (query.includes("query IssueComments")) {
        const { issueComments } = await handler(query);
        return { issueComments: [...issueComments, { ...issueComments[0], id: "reply-1", parentId: "comment-1", body: "Round to two places." }] };
      }
      return handler(query);
    });
    renderIssue(undefined, "reply-1");
    const comment = await screen.findByText("Round to two places.");
    await waitFor(() => expect(comment.closest("article")).toHaveFocus());
    expect(within(screen.getByRole("group", { name: "Replies" })).getByText("Round to two places.")).toBe(comment);
  });

  it("opens a discussion link on overview and replaces it with the next selected tab", async () => {
    window.history.replaceState(null, "", "/issues/issue?tab=delivery&discussion=comment-1");
    renderIssue(undefined, "comment-1");
    expect(await screen.findByRole("tab", { name: /overview/i })).toHaveAttribute("aria-selected", "true");
    fireEvent.click(screen.getByRole("tab", { name: /delivery/i }));
    expect(replace).toHaveBeenCalledWith("/issues/issue?tab=delivery", { scroll: false });
  });

  it("follows the chat's criteria link from the Chat tab to the expanded source and checks", async () => {
    window.history.replaceState(null, "", "/issues/issue?tab=chat");
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = renderIssue(client);
    expect(await screen.findByRole("tab", { name: /bounty chat/i })).toHaveAttribute("aria-selected", "true");
    window.history.pushState(null, "", "/issues/issue?tab=overview&checks=open");
    view.rerender(<QueryClientProvider client={client}><IssueDetailView issueId="issue" /><ConfirmDialog /></QueryClientProvider>);
    expect(screen.getByRole("tab", { name: /overview/i })).toHaveAttribute("aria-selected", "true");
    await waitFor(() => expect(document.getElementById("test-case-heading")).toHaveFocus());
  });

  it("focuses the checks from the Chat tab after they were loaded once before (US-194)", async () => {
    let release = () => {};
    let gate = Promise.resolve();
    const handler = request.getMockImplementation()!;
    request.mockImplementation(async (query: string) => {
      if (query.includes("TaskTestCases")) await gate;
      return handler(query);
    });
    window.history.replaceState(null, "", "/issues/issue?tab=overview");
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = renderIssue(client);
    await waitFor(() => expect(document.getElementById("test-case-heading")).not.toBeNull());
    gate = new Promise<void>((resolve) => { release = resolve; });
    window.history.pushState(null, "", "/issues/issue?tab=chat");
    view.rerender(<QueryClientProvider client={client}><IssueDetailView issueId="issue" /><ConfirmDialog /></QueryClientProvider>);
    expect(await screen.findByRole("tab", { name: /bounty chat/i })).toHaveAttribute("aria-selected", "true");
    window.history.pushState(null, "", "/issues/issue?tab=overview&checks=open");
    view.rerender(<QueryClientProvider client={client}><IssueDetailView issueId="issue" /><ConfirmDialog /></QueryClientProvider>);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 100)); release(); });
    await waitFor(() => expect(document.getElementById("test-case-heading")).toHaveFocus());
    expect(new URLSearchParams(window.location.search).get("checks")).toBeNull();
  });

  it("waits for the checks to load before focusing them, then drops the link parameter", async () => {
    let release = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const handler = request.getMockImplementation()!;
    request.mockImplementation(async (query: string) => {
      if (query.includes("TaskTestCases")) await gate;
      return handler(query);
    });
    window.history.replaceState(null, "", "/issues/issue?tab=overview&checks=open");
    renderIssue();
    expect(await screen.findByRole("tab", { name: /overview/i })).toHaveAttribute("aria-selected", "true");
    expect(document.getElementById("test-case-heading")).toBeNull();
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 100)); release(); });
    await waitFor(() => expect(document.getElementById("test-case-heading")).toHaveFocus());
    expect(new URLSearchParams(window.location.search).get("checks")).toBeNull();
  });

  it("saves the selected tab in the URL", async () => {
    await showIssue();
    fireEvent.click(await screen.findByRole("tab", { name: /delivery/i }));
    expect(window.location.search).toBe("?tab=delivery");
    expect(replace).not.toHaveBeenCalled();
  });

  it.each(["Discussion", "Manage source & checks", "Edit bounty"])("saves overview in the URL when %s leaves another tab", async (name) => {
    window.history.replaceState(null, "", "/issues/issue?tab=delivery");
    await showIssue();
    expect(await screen.findByRole("tab", { name: /delivery/i })).toHaveAttribute("aria-selected", "true");
    if (name !== "Discussion") fireEvent.click(screen.getByLabelText("Manage bounty"));
    fireEvent.click(screen.getByRole("button", { name: name === "Discussion" ? /^Discussion/ : name }));
    expect(screen.getByRole("tab", { name: /overview/i })).toHaveAttribute("aria-selected", "true");
    expect(window.location.search).toBe("?tab=overview");
  });

  it("previews attached images outside the reply text and only posts images still in the draft", async () => {
    uploadFile.mockImplementation(async (file: File) => ({ fileUrl: `/api/uploads?key=${file.name}` }));
    const handler = request.getMockImplementation()!;
    request.mockImplementation(async (query: string, variables?: { input: { body: string } }) => {
      if (query.includes("mutation AddIssueComment")) return { createIssueComment: { id: "reply-1", parentId: "comment-1", body: variables?.input.body, createdAt: "2026-11-17T00:01:00Z", user: person("client") } };
      return handler(query);
    });
    await showIssue();
    fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
    const replyField = screen.getByRole("textbox", { name: "Write a reply…" });
    fireEvent.change(replyField, { target: { value: "Here is the screenshot." } });
    fireEvent.paste(replyField, { clipboardData: { files: [new File(["image"], "pasted.png", { type: "image/png" })] } });
    expect(await screen.findByRole("img", { name: "pasted.png" })).toBeVisible();
    fireEvent.change(screen.getByLabelText("Add image"), { target: { files: [new File(["image"], "chosen.png", { type: "image/png" })] } });
    expect(await screen.findByRole("img", { name: "chosen.png" })).toBeVisible();
    expect(replyField).toHaveValue("Here is the screenshot.");
    fireEvent.click(screen.getByRole("button", { name: "Remove pasted.png" }));
    expect(screen.queryByRole("img", { name: "pasted.png" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Post reply" }));
    expect(await screen.findByRole("img", { name: "Attached" })).toHaveAttribute("src", "/api/uploads?key=chosen.png");
    expect(request).toHaveBeenCalledWith(expect.stringContaining("mutation AddIssueComment"), {
      input: { issueId: "issue", parentId: "comment-1", body: "Here is the screenshot.\n![image](/api/uploads?key=chosen.png)" },
    });
  });
});

describe("automated checks warning on the issue page", () => {
  it("shows the warning and explanation to a developer across tabs without the setup card", async () => {
    session.user = { ...session.user, id: "developer", role: "DEVELOPER" };
    await showIssue();
    expect(await screen.findByText(headline)).toBeInTheDocument();
    expect(screen.getByText(explanation)).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Set up checks" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Automated checks" })).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Next step" })).not.toHaveTextContent("Add your source code");
    expect(request).toHaveBeenCalledWith(expect.stringContaining("noExecutableTests"), { id: "issue", initial: true, includeApplications: true });
    await act(async () => { fireEvent.click(screen.getByRole("tab", { name: /delivery/i })); });
    expect(screen.getByText(headline)).toBeInTheDocument();
  });

  it("loads the issue and viewer data together while unread and view tracking run separately", async () => {
    await showIssue();
    await screen.findByText("Fix addition");
    const operations = request.mock.calls.map(([query]) => String(query));
    const issueRequests = operations.filter((query) => query.includes("query IssueDetail"));
    expect(issueRequests).toHaveLength(1);
    for (const field of ["reservation", "ownerApplications", "viewerApplication", "viewerSubmissions"]) {
      expect(issueRequests[0]).toContain(field + " @include");
    }
    expect(operations.filter((query) => query.includes("query UnreadMessages"))).toHaveLength(1);
    expect(operations.filter((query) => query.includes("mutation RecordIssueView"))).toHaveLength(1);
  });

  it("renders the bounty while escrow availability is pending or unavailable", async () => {
    const handler = request.getMockImplementation()!;
    let failAvailability: (error: Error) => void = () => { throw new Error("Availability query did not start"); };
    request.mockImplementation((query: string) => {
      if (query.includes("query IssueActions")) {
        return new Promise((_resolve, reject) => { failAvailability = reject; });
      }
      if (query.includes("query IssueDetail") && query.includes("availableActions")) {
        return new Promise(() => undefined);
      }
      return handler(query);
    });

    renderIssue();
    expect(await screen.findByText("Fix addition")).toBeInTheDocument();
    await act(async () => failAvailability(new Error("Chain RPC unavailable")));
    expect(screen.getByText("Fix addition")).toBeInTheDocument();
    expect(screen.getByText("Bounty actions could not be loaded.")).toBeInTheDocument();
  });

  it("does not warn about missing checks or show the setup card when approved code exists", async () => {
    noChecks = false; cases = [{ ...criterion, isApproved: true }];
    await showIssue();
    await screen.findByText("Fix addition");
    await screen.findByText("Addition works");
    expect(screen.queryByText(headline)).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Set up checks" })).not.toBeInTheDocument();
  });

  it("labels the missing checks for the owner and refreshes the server field after approving executable code", async () => {
    cases = [criterion];
    await showIssue();
    expect(screen.getByText("No automated checks")).toBeInTheDocument();
    await act(async () => { fireEvent.click(await screen.findByRole("button", { name: "Approve" })); });
    await waitFor(() => expect(request).toHaveBeenCalledWith(expect.stringContaining("query IssueDetail"), { id: "issue", initial: false, includeApplications: false }));
    expect(screen.queryByText("No automated checks")).not.toBeInTheDocument();
  });

  it("keeps cached applicants visible after an overview-only refresh", async () => {
    cases = [criterion];
    let deferInitialLoad = false;
    const handler = request.getMockImplementation()!;
    request.mockImplementation(async (query: string, variables?: { initial?: boolean; includeApplications?: boolean }) => {
      if (query.includes("query IssueDetail") && variables?.initial && deferInitialLoad) return new Promise(() => undefined);
      const result = await handler(query);
      if (!query.includes("query IssueDetail") || !variables?.includeApplications) return result;
      return { issue: { ...result.issue, ownerApplications: [{ id: "app", status: "PENDING", message: "Applicant cover note", developer: person("developer") }] } };
    });
    const queryClient = new QueryClient();
    const view = renderIssue(queryClient);
    expect(await screen.findByText("Applicant cover note")).toBeInTheDocument();
    const approve = await screen.findByRole("button", { name: "Approve" });
    await act(async () => { fireEvent.click(approve); });
    await waitFor(() => expect(request).toHaveBeenCalledWith(expect.stringContaining("query IssueDetail"), { id: "issue", initial: false, includeApplications: false }));
    view.unmount();
    deferInitialLoad = true;
    await act(async () => { renderIssue(queryClient); });
    expect(screen.getByText("Applicant cover note")).toBeInTheDocument();
  });

  it("reopens setup after deleting the last approved executable check", async () => {
    noChecks = false; cases = [{ ...criterion, isApproved: true }];
    await showIssue();
    await act(async () => { fireEvent.click(await screen.findByRole("button", { name: "Delete" })); });
    await act(async () => { fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Delete" })); });
    expect(await screen.findByText("Add your source code so submissions can be tested automatically.")).toBeVisible();
    expect(screen.queryByText(headline)).not.toBeInTheDocument();
  });

  it("keeps the server field authoritative when loading criteria fails", async () => {
    noChecks = false;
    const handler = request.getMockImplementation()!;
    request.mockImplementation((query: string) => {
      if (query.includes("TaskTestCases")) return Promise.reject(new Error("offline"));
      return handler(query);
    });
    await showIssue();
    expect(screen.getByText("Fix addition")).toBeInTheDocument();
    expect(screen.queryByText(headline)).not.toBeInTheDocument();
  });
});

describe("set up checks for the bounty owner", () => {
  it("opens one Automated checks card with the source step above Discussion instead of a checklist or warning", async () => {
    await showIssue();
    const heading = await screen.findByRole("heading", { name: "Automated checks" });
    const card = heading.closest("section")!;
    expect(within(card).getByLabelText("Repository URL")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Set up checks" })).not.toBeInTheDocument();
    expect(screen.queryByText("Source & checks")).not.toBeInTheDocument();
    expect(screen.queryByText(headline)).not.toBeInTheDocument();
    const discussion = await screen.findByRole("heading", { name: "Discussion" });
    expect(heading.compareDocumentPosition(discussion) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const next = screen.getByRole("region", { name: "Next step" });
    expect(next).toHaveTextContent("Add your source code so submissions can be tested automatically.");
  });

  it("points the next step at review once drafts exist and at applicants once a check is approved", async () => {
    cases = [criterion];
    await showIssue();
    const next = await screen.findByRole("region", { name: "Next step" });
    await waitFor(() => expect(next).toHaveTextContent("Review and approve the tests."));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Approve" })); });
    await waitFor(() => expect(next).toHaveTextContent("Wait for applicants, then select a developer."));
  });

  it("focuses the checks card after posting and drops setup=1 from the URL", async () => {
    window.history.replaceState(null, "", "/issues/issue?setup=1");
    await showIssue();
    await waitFor(() => expect(screen.getByRole("heading", { name: "Automated checks" })).toHaveFocus());
    expect(window.location.search).toBe("");
  });

  function withApplicant() {
    const handler = request.getMockImplementation()!;
    request.mockImplementation(async (query: string, variables?: { includeApplications?: boolean }) => {
      const result = await handler(query);
      if (query.includes("query IssueActions")) return { issue: { ...result.issue, viewerCapabilities: { canSelect: true } } };
      if (!query.includes("query IssueDetail") || !variables?.includeApplications) return result;
      return { issue: { ...result.issue, viewerCapabilities: { canSelect: true }, ownerApplications: [{ id: "app", status: "PENDING", message: "Applicant cover note", developer: person("developer") }] } };
    });
  }

  it("blocks developer selection while no check is approved", async () => {
    withApplicant();
    await showIssue();
    const applicants = (await screen.findByRole("heading", { name: "Review Applicants" })).closest("section")!;
    await waitFor(() => expect(applicants).toHaveTextContent("No approved checks yet. Approve one before selecting a developer."));
    expect(within(applicants).queryByRole("button", { name: "Select developer" })).not.toBeInTheDocument();
    expect(within(applicants).getByRole("button", { name: "Reject" })).toBeVisible();
    fireEvent.click(within(applicants).getByRole("button", { name: "Set up checks" }));
    await waitFor(() => expect(screen.getByLabelText("Repository URL")).toHaveFocus());
  });

  it("blocks developer selection on a source-backed bounty until an approved check has test code", async () => {
    source.current = { status: "READY", framework: "VITEST" };
    cases = [{ ...criterion, isApproved: true, testCode: null as unknown as string, testFilePath: null as unknown as string }];
    withApplicant();
    await showIssue();
    const applicants = (await screen.findByRole("heading", { name: "Review Applicants" })).closest("section")!;
    await waitFor(() => expect(applicants).toHaveTextContent("No approved test with code yet. Approve one before selecting a developer."));
    expect(within(applicants).queryByRole("button", { name: "Select developer" })).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Next step" })).toHaveTextContent("Approve a test with code, then select a developer.");
  });

  it("allows developer selection on text-only checks when the source has no supported test framework", async () => {
    source.current = { status: "READY", framework: null };
    cases = [{ ...criterion, isApproved: true, testCode: null as unknown as string, testFilePath: null as unknown as string }];
    withApplicant();
    await showIssue();
    const applicants = (await screen.findByRole("heading", { name: "Review Applicants" })).closest("section")!;
    await waitFor(() => expect(within(applicants).getByRole("button", { name: "Select developer" })).toBeVisible());
  });

  it("allows developer selection once an approved check has test code", async () => {
    source.current = { status: "READY", framework: "VITEST" };
    noChecks = false;
    cases = [{ ...criterion, isApproved: true }];
    withApplicant();
    await showIssue();
    const applicants = (await screen.findByRole("heading", { name: "Review Applicants" })).closest("section")!;
    await waitFor(() => expect(within(applicants).getByRole("button", { name: "Select developer" })).toBeVisible());
    expect(applicants).not.toHaveTextContent("Approve one before selecting a developer.");
  });
});

describe("approving a delivery", () => {
  it("opens the delivery to review from the sidebar and disables release without a delivery hash", async () => {
    const handler = request.getMockImplementation()!;
    request.mockImplementation(async (query: string) => {
      if (query.includes("query IssueDetail") || query.includes("query IssueActions")) {
        const { issue } = await handler(query) as { issue: object };
        return { issue: { ...issue, status: "IN_PROGRESS", viewerCapabilities: { canRelease: true }, escrow: { availableActions: [{ action: "releaseFunds", reasonDisabled: null }] }, viewerSubmissions: [{ id: "submission", status: "SUBMITTED", deliveryHash: null, submittedAt: "2026-11-17T00:00:00Z", developer: { name: "developer", walletAddress: "0x1111111111111111111111111111111111111111" } }] } };
      }
      return handler(query);
    });
    await showIssue();
    await screen.findByText("Fix addition");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Review delivery" })); });
    expect(await screen.findByRole("button", { name: "Release" })).toBeDisabled();
  });
});

describe("funding reservation deadline", () => {
  it("still shows an expired reservation to the client after a reload removes the fund action", async () => {
    const handler = request.getMockImplementation()!;
    request.mockImplementation(async (query: string) => {
      if (query.includes("query IssueDetail") || query.includes("query IssueActions")) {
        const { issue } = await handler(query) as { issue: object };
        return { issue: { ...issue, viewerCapabilities: { canFund: false }, reservation: { id: "reservation", status: "AWAITING_FUNDING", amountRaw: "100000000", expiresAt: "2026-11-17T00:00:00Z" } } };
      }
      return handler(query);
    });
    await showIssue();
    expect(await screen.findByText("Funding reservation expired")).toBeVisible();
    expect(screen.queryByRole("button", { name: /Fund escrow/ })).not.toBeInTheDocument();
  });
});
