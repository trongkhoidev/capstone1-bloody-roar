import React from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChatRoom } from "../components/chat/chat-room";
import { InboxView } from "../components/chat/inbox-view";

const { request, session, authApi, listeners, emit } = vi.hoisted(() => {
  const session = { user: { id: "dev", role: "DEVELOPER" }, status: "authenticated" };
  return {
  request: vi.fn(),
  session,
  authApi: { getState: () => session },
  listeners: {} as Record<string, (...args: unknown[]) => void>,
  emit: vi.fn(),
  };
});
vi.mock("../lib/graphql-client", async (original) => ({ ...await original<object>(), graphqlRequest: request }));
vi.mock("../lib/store/use-auth-store", () => ({
  useAuthStore: (selector: (state: typeof session) => unknown) => selector(session),
  useAuthStoreApi: () => authApi,
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock("socket.io-client", () => ({
  io: () => ({
    connected: true,
    emit,
    on: (event: string, handler: (...args: unknown[]) => void) => { listeners[event] = handler; },
    off: vi.fn(),
    disconnect: vi.fn(),
  }),
}));

const node = (id: string, content: string, extra: Record<string, unknown> = {}) => ({
  id, content, type: "TEXT", wasModified: false, conversationId: "conv", issueId: "issue", senderId: "client", replyToId: null, createdAt: `2026-12-05T10:0${id.slice(-1)}:00Z`,
  sender: { name: "Client", avatar: null }, attachments: [], pinnedById: null, isDeleted: false, editedAt: null, ...extra,
});

afterEach(() => { cleanup(); request.mockReset(); emit.mockReset(); vi.unstubAllGlobals(); });

async function renderRoom(nodes: unknown[]) {
  request.mockImplementation(async (query: string) => {
    if (query.includes("TaskMessages")) return { messages: { edges: nodes.map((n, index) => ({ cursor: String(index), node: n })), pageInfo: { hasNextPage: false, startCursor: null } } };
    if (query.includes("CanPinMessages")) return { canPinMessages: true };
    if (query.includes("PinnedMessages")) return { pinnedMessages: [] };
    if (query.includes("editMessage")) return { editMessage: { id: "m2" } };
    if (query.includes("deleteMessage")) return { deleteMessage: true };
    return {};
  });
  emit.mockImplementation((event: string, ...args: unknown[]) => {
    const callback = args.at(-1);
    if ((event === "conversation:join" || event === "message:send") && typeof callback === "function") callback();
  });
  await act(async () => { render(<ChatRoom issueId="issue" conversationId="conv" kind="ISSUE_WORK" />); });
  await act(async () => { listeners.connect?.(); });
}
const article = async (text: string) => (await screen.findByText(text)).closest("article") as HTMLElement;
const more = async (text: string) => fireEvent.click(within(await article(text)).getByRole("button", { name: "More actions" }));

describe("chat message actions", () => {
  it("replies to a message and shows the quote on the reply", async () => {
    await renderRoom([node("m1", "Can you share the logs?"), node("m2", "Here they are", { senderId: "dev", replyToId: "m1", sender: { name: "Dev", avatar: null } })]);
    expect(within(await article("Here they are")).getByRole("button", { name: /Can you share the logs\?/ })).toBeInTheDocument();
    fireEvent.click(within(await article("Can you share the logs?")).getByRole("button", { name: "Reply" }));
    expect(screen.getByText(/Replying to Client/)).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText("Write a message…"), { target: { value: "Sure" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Send message" })); });
    expect(emit).toHaveBeenCalledWith("message:send", expect.objectContaining({ content: "Sure", replyToId: "m1" }), expect.any(Function));
    expect(screen.queryByText(/Replying to/)).toBeNull();
  });

  it("recalls only your own message and shows the placeholder", async () => {
    vi.stubGlobal("confirm", () => true);
    await renderRoom([node("m1", "From the client"), node("m2", "wrong link", { senderId: "dev" })]);
    await more("From the client");
    expect(screen.queryByRole("menuitem", { name: "Recall" })).toBeNull();
    await more("wrong link");
    await act(async () => { fireEvent.click(screen.getByRole("menuitem", { name: "Recall" })); });
    expect(request).toHaveBeenCalledWith(expect.stringContaining("deleteMessage"), { id: "m2" });
    expect(screen.getByText("You recalled a message")).toBeInTheDocument();
    expect(screen.queryByText("wrong link")).toBeNull();
  });

  it("edits your own message from the composer", async () => {
    await renderRoom([node("m2", "Deliver on Fri", { senderId: "dev" })]);
    await more("Deliver on Fri");
    fireEvent.click(screen.getByRole("menuitem", { name: "Edit" }));
    const box = screen.getByPlaceholderText("Write a message…");
    expect(box).toHaveValue("Deliver on Fri");
    fireEvent.change(box, { target: { value: "Deliver on Thu" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Send message" })); });
    expect(request).toHaveBeenCalledWith(expect.stringContaining("editMessage"), { id: "m2", content: "Deliver on Thu" });
    expect(screen.getByText("Deliver on Thu")).toBeInTheDocument();
    expect(screen.getByText("Edited")).toBeInTheDocument();
  });
});

describe("inbox", () => {
  it("deletes a conversation for me after confirming", async () => {
    vi.stubGlobal("confirm", () => true);
    const row = { id: "conv", kind: "ISSUE_WORK", issueId: "issue", issue: { title: "Fix login", status: "IN_PROGRESS" }, applicationStatus: null, counterpart: { name: "Alice", walletAddress: "0xabc" }, lastMessage: { content: "hi", type: "TEXT" }, lastMessageAt: "2026-12-05T10:00:00Z", unreadCount: 0, canWrite: true };
    let rows = [row];
    request.mockImplementation(async (query: string) => {
      if (query.includes("clearConversation")) { rows = []; return { clearConversation: true }; }
      if (query.includes("myConversations")) return { myConversations: rows };
      return {};
    });
    await act(async () => { render(<InboxView />); });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Delete conversation with Alice" })); });
    expect(request).toHaveBeenCalledWith(expect.stringContaining("clearConversation"), { id: "conv" });
    expect(screen.queryByText("Fix login")).toBeNull();
  });
});
