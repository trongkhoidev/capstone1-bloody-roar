import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChatRoom, IssueChatRoom } from "../components/chat/chat-room";
import { callRooms } from "../components/chat/voice-call";

type Handler = (...args: unknown[]) => void;
const { request, session, handlers, emit } = vi.hoisted(() => ({
  request: vi.fn(),
  session: { user: { id: "client", role: "CLIENT" } },
  handlers: new Map<string, Handler>(),
  emit: vi.fn((_event: string, _arg: unknown, callback?: () => void) => callback?.()),
}));
vi.mock("../lib/graphql-client", async (original) => ({ ...await original<object>(), graphqlRequest: request }));
vi.mock("../lib/store/use-auth-store", () => ({ useAuthStore: (selector: (state: typeof session) => unknown) => selector(session) }));
vi.mock("socket.io-client", () => ({ io: () => ({ connected: true, emit, on: (event: string, handler: Handler) => handlers.set(event, handler), off: vi.fn(), disconnect: vi.fn() }) }));

type Issue = { clientId: string; status: string; deliveryDeadline: string | null; escrow: { deliveryDeadline: string } | null; reservation: { deliveryDeadline: string } | null; latestSubmission: { status: string; changesRequested: boolean } | null };
let issue: Issue;
let canWrite: boolean;
let pageVisible: boolean;
let cases: Array<{ title: string; isApproved: boolean }>;
beforeEach(() => {
  issue = { clientId: "client", status: "IN_PROGRESS", deliveryDeadline: "2026-12-15T10:00:00Z", escrow: { deliveryDeadline: "2026-12-20T10:00:00Z" }, reservation: null, latestSubmission: null };
  canWrite = true;
  pageVisible = true;
  cases = [{ title: "Duplicate retries are ignored", isApproved: true }, { title: "Draft case", isApproved: false }];
});

const message = (senderId: string, type = "TEXT", id = `m-${senderId}-${type}`) => ({ id, content: "Hello", type, wasModified: false, conversationId: "conv", issueId: "issue", senderId, replyToId: null, createdAt: "2026-12-11T10:00:00Z", sender: { name: senderId, avatar: null }, attachments: [] });
const page = (...nodes: ReturnType<typeof message>[]) => ({ messages: { edges: nodes.map((node) => ({ cursor: node.id, node })), pageInfo: { hasNextPage: false, startCursor: null } } });

async function open(props: Partial<React.ComponentProps<typeof ChatRoom>> = {}, history = page()) {
  request.mockImplementation(async (query: string) => query.includes("TaskMessages") ? history : query.includes("ChatContext") ? { conversation: { canWrite, issue }, issue: pageVisible ? { id: "issue" } : null, testCases: cases } : {});
  await act(async () => { render(<ChatRoom issueId="issue" conversationId="conv" kind="ISSUE_WORK" {...props} />); });
  await act(async () => { handlers.get("connect")?.(); });
}

afterEach(() => { cleanup(); handlers.clear(); request.mockReset(); emit.mockClear(); session.user.id = "client"; });

describe("chat room context and prompts (US-172)", () => {
  it("names the work room and shows status, the on-chain delivery deadline and approved criteria", async () => {
    await open();
    expect(screen.getByText(/Work room/)).toBeInTheDocument();
    expect(screen.queryByText(/private workroom/)).toBeNull();
    expect(await screen.findByText("In progress")).toBeInTheDocument();
    expect(screen.getByText(/^Due /)).toHaveTextContent(/20, 2026/);
    expect(screen.getByRole("link", { name: /1 criterion/ })).toHaveAttribute("href", "/issues/issue?tab=overview&checks=open");
  });

  it("shows the escrow deadline in a funded room when the issue has none", async () => {
    issue = { ...issue, deliveryDeadline: null, reservation: { deliveryDeadline: "2026-12-18T10:00:00Z" } };
    await open();
    expect(await screen.findByText(/^Due /)).toHaveTextContent(/20, 2026/);
  });

  it("shows the agreed deadline from the funding reservation while the bounty awaits funding", async () => {
    issue = { ...issue, status: "AWAITING_FUNDING", deliveryDeadline: null, escrow: null, reservation: { deliveryDeadline: "2026-12-18T10:00:00Z" } };
    await open();
    expect(await screen.findByText("Awaiting funding")).toBeInTheDocument();
    expect(screen.getByText(/^Due /)).toHaveTextContent(/18, 2026/);
  });

  it("still links to the criteria when none is approved yet", async () => {
    cases = [];
    await open();
    expect(await screen.findByRole("link", { name: /0 criteria/ })).toHaveAttribute("href", "/issues/issue?tab=overview&checks=open");
  });

  it("keeps the call panel mounted while the room socket reconnects (US-200)", async () => {
    const released = vi.fn();
    window.addEventListener("voice-call:released", released);
    try {
      await open();
      expect(callRooms.mounted.has("conv")).toBe(true);
      await act(async () => { handlers.get("disconnect")?.(); });
      await act(async () => { handlers.get("connect")?.(); });
      expect(callRooms.mounted.has("conv")).toBe(true);
      expect(released).not.toHaveBeenCalled();
    } finally { window.removeEventListener("voice-call:released", released); }
  });

  it("moves an open task chat to the new work room when the developer changes (US-201)", async () => {
    let room = "conv";
    request.mockImplementation(async (query: string) => query.includes("WorkRoom") ? { workConversation: room } : query.includes("TaskMessages") ? page() : query.includes("ChatContext") ? { conversation: { canWrite, issue }, issue: { id: "issue" }, testCases: cases } : {});
    await act(async () => { render(<IssueChatRoom issueId="issue" />); });
    room = "conv-2";
    await act(async () => { handlers.get("conversation:changed")?.(); });
    expect(request.mock.calls.some(([query, variables]) => String(query).includes("TaskMessages") && (variables as { conversationId?: string }).conversationId === "conv-2")).toBe(true);
  });

  it("refreshes status and prompts when the server reports a change", async () => {
    issue = { ...issue, status: "AWAITING_FUNDING", escrow: null, reservation: { deliveryDeadline: "2026-12-18T10:00:00Z" } };
    await open();
    expect(await screen.findByRole("button", { name: "Is the delivery deadline still realistic for you?" })).toBeInTheDocument();
    issue = { ...issue, status: "IN_PROGRESS", escrow: { deliveryDeadline: "2026-12-18T10:00:00Z" } };
    await act(async () => { handlers.get("conversation:changed")?.(); });
    expect(await screen.findByText("In progress")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Were you able to reproduce the bug?" })).toBeInTheDocument();
  });

  it("names an application chat as such", async () => {
    await open({ kind: "APPLICATION" });
    expect(screen.getByText(/Application chat/)).toBeInTheDocument();
  });

  it("puts a prompt into the message box without sending it", async () => {
    await open();
    fireEvent.click(await screen.findByRole("button", { name: 'Does the fix meet "Duplicate retries are ignored"?' }));
    expect(screen.getByPlaceholderText("Write a message…")).toHaveValue('Does the fix meet "Duplicate retries are ignored"?');
    expect(emit).not.toHaveBeenCalledWith("message:send", expect.anything(), expect.anything());
    expect(screen.queryByRole("group", { name: "Suggested questions" })).toBeNull();
  });

  it("hides the openers in secret mode so a prompt is never sent encrypted", async () => {
    await open();
    await screen.findByRole("group", { name: "Suggested questions" });
    fireEvent.click(screen.getByRole("button", { name: "Send as secret" }));
    expect(screen.queryByRole("group", { name: "Suggested questions" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Send as secret" }));
    expect(screen.getByRole("group", { name: "Suggested questions" })).toBeInTheDocument();
  });

  it("shows the developer prompts to the developer", async () => {
    session.user.id = "dev";
    await open();
    expect(await screen.findByRole("button", { name: "I am blocked on:" })).toBeInTheDocument();
  });

  it("offers no openers once the other side has written", async () => {
    await open({}, page(message("dev")));
    await screen.findByText("In progress");
    expect(screen.queryByRole("group", { name: "Suggested questions" })).toBeNull();
  });

  it("offers no openers once you have written in the room", async () => {
    await open({}, page(message("client")));
    await screen.findByText("In progress");
    expect(screen.queryByRole("group", { name: "Suggested questions" })).toBeNull();
  });

  it("hides the openers after your first message arrives", async () => {
    await open();
    await screen.findByRole("group", { name: "Suggested questions" });
    await act(async () => { handlers.get("message:new")?.({ ...message("client"), senderName: "client" }); });
    expect(screen.queryByRole("group", { name: "Suggested questions" })).toBeNull();
  });

  it("does not count a system message under your name as your own message", async () => {
    await open({}, page(message("client", "SYSTEM")));
    expect(await screen.findByRole("group", { name: "Suggested questions" })).toBeInTheDocument();
  });

  it("does not reopen openers when a system message follows a conversation", async () => {
    await open({}, page({ ...message("dev"), createdAt: "2026-12-11T09:00:00Z" }, message("client", "SYSTEM")));
    await screen.findByText("In progress");
    expect(screen.queryByRole("group", { name: "Suggested questions" })).toBeNull();
  });

  it("asks review questions once the delivery is submitted", async () => {
    issue = { ...issue, latestSubmission: { status: "SUBMITTED", changesRequested: false } };
    await open();
    expect(await screen.findByRole("button", { name: "I am reviewing your delivery. A question about:" })).toBeInTheDocument();
  });

  it("updates an open application chat when the bounty moves on", async () => {
    issue = { ...issue, status: "OPEN", escrow: null };
    await open({ kind: "APPLICATION" });
    expect(await screen.findByText("Open")).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Suggested questions" })).toBeInTheDocument();
    issue = { ...issue, status: "AWAITING_FUNDING" };
    canWrite = false;
    await act(async () => { handlers.get("conversation:changed")?.(); });
    expect(await screen.findByText("Awaiting funding")).toBeInTheDocument();
    expect(screen.getByText(/Read-only now/)).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Suggested questions" })).toBeNull();
  });

  it("ignores the page's read-only reason when the room locks live after loading", async () => {
    issue = { ...issue, status: "OPEN", escrow: null };
    await open({ kind: "APPLICATION", readOnlyReason: "You can read this room but cannot post in it." });
    expect(await screen.findByText("Open")).toBeInTheDocument();
    issue = { ...issue, status: "AWAITING_FUNDING" };
    canWrite = false;
    await act(async () => { handlers.get("conversation:changed")?.(); });
    expect(await screen.findByText("Awaiting funding")).toBeInTheDocument();
    expect(screen.getByText(/Read-only now/)).toBeInTheDocument();
    expect(screen.queryByText("You can read this room but cannot post in it.")).toBeNull();
  });

  it("shows the page's read-only reason when the page itself locks the room", async () => {
    canWrite = false;
    await open({ readOnly: true, readOnlyReason: "Read-only now. The bounty is complete, or a dispute is under review." });
    expect(await screen.findByText("Read-only now. The bounty is complete, or a dispute is under review.")).toBeInTheDocument();
  });

  it("keeps the criteria count but drops the link when the bounty page is hidden from you", async () => {
    pageVisible = false;
    await open({ kind: "APPLICATION" });
    expect((await screen.findByText("1", { selector: ".mono" })).parentElement).toHaveTextContent(/^1 criterion$/);
    expect(screen.queryByRole("link", { name: /criterion/ })).toBeNull();
  });

  it("removes the call button when the server says the work room is read-only now", async () => {
    await open();
    expect(await screen.findByRole("button", { name: "Call" })).toBeInTheDocument();
    issue = { ...issue, status: "COMPLETED" };
    canWrite = false;
    await act(async () => { handlers.get("conversation:changed")?.(); });
    expect(await screen.findByText(/Read-only now/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Call" })).toBeNull();
  });

  it("reloads the room context after a reconnect (US-194)", async () => {
    await open();
    await screen.findByText("In progress");
    issue = { ...issue, status: "COMPLETED" };
    canWrite = false;
    await act(async () => { handlers.get("connect")?.(); });
    expect(await screen.findByText(/Read-only now/)).toBeInTheDocument();
  });

  it("says when the room context cannot be loaded (US-194)", async () => {
    request.mockImplementation(async (query: string) => { if (query.includes("ChatContext")) throw new Error("boom"); return query.includes("TaskMessages") ? page() : {}; });
    await act(async () => { render(<ChatRoom issueId="issue" conversationId="conv" kind="ISSUE_WORK" />); });
    expect(await screen.findByText("Could not load the bounty status.")).toBeInTheDocument();
  });

  it("reopens the message box when the server says the room is writable again (US-194)", async () => {
    await open({ readOnly: true });
    expect(await screen.findByPlaceholderText("Write a message…")).toBeInTheDocument();
  });

  it("hides Pin once the room turns read-only (US-194)", async () => {
    let canPin = true;
    request.mockImplementation(async (query: string) => query.includes("TaskMessages") ? page(message("developer")) : query.includes("ChatContext") ? { conversation: { canWrite, issue }, issue: { id: "issue" }, testCases: cases } : query.includes("CanPinMessages") ? { canPinMessages: canPin } : query.includes("PinnedMessages") ? { pinnedMessages: [] } : {});
    await act(async () => { render(<ChatRoom issueId="issue" conversationId="conv" kind="ISSUE_WORK" />); });
    await act(async () => { handlers.get("connect")?.(); });
    expect(await screen.findByRole("button", { name: "Pin" })).toBeInTheDocument();
    issue = { ...issue, status: "CANCELLED" };
    canWrite = false;
    canPin = false;
    await act(async () => { handlers.get("conversation:changed")?.(); });
    expect(await screen.findByText(/Read-only now/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Pin" })).toBeNull();
  });

  it("shows no prompts in a read-only room", async () => {
    canWrite = false;
    await open({ readOnly: true });
    await screen.findByText("In progress");
    expect(screen.queryByRole("group", { name: "Suggested questions" })).toBeNull();
  });
});
