import React from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChatRoom } from "../components/chat/chat-room";

const { request, session, listeners, emit } = vi.hoisted(() => ({
  request: vi.fn(),
  session: { user: { id: "dev", role: "DEVELOPER" }, status: "authenticated" },
  listeners: {} as Record<string, (...args: unknown[]) => void>,
  emit: vi.fn(),
}));
vi.mock("../lib/graphql-client", async (original) => ({ ...await original<object>(), graphqlRequest: request }));
vi.mock("../lib/store/use-auth-store", () => ({ useAuthStore: (selector: (state: typeof session) => unknown) => selector(session) }));
vi.mock("socket.io-client", () => ({
  io: () => ({
    connected: true,
    emit,
    on: (event: string, handler: (...args: unknown[]) => void) => { listeners[event] = handler; },
    disconnect: vi.fn(),
  }),
}));

const node = (id: string, content: string, pinnedById: string | null = null) => ({
  id, content, type: "TEXT", wasModified: false, conversationId: "conv", issueId: "issue", senderId: "client", replyToId: null, createdAt: `2026-12-05T10:0${id.slice(-1)}:00Z`,
  sender: { name: "Client", avatar: null }, attachments: [], pinnedById,
});

afterEach(() => { cleanup(); request.mockReset(); emit.mockReset(); });

async function renderRoom(nodes: unknown[], props: { readOnly?: boolean } = {}) {
  request.mockImplementation(async (query: string) => {
    if (query.includes("TaskMessages")) return { messages: { edges: nodes.map((n, index) => ({ cursor: String(index), node: n })), pageInfo: { hasNextPage: false, startCursor: null } } };
    if (query.includes("unpinMessage")) return { unpinMessage: { pinnedById: null } };
    if (query.includes("pinMessage")) return { pinMessage: { pinnedById: "dev" } };
    return {};
  });
  emit.mockImplementation((event: string, ...args: unknown[]) => {
    const callback = args.at(-1);
    if (event === "conversation:join" && typeof callback === "function") callback();
  });
  await act(async () => { render(<ChatRoom issueId="issue" conversationId="conv" kind="ISSUE_WORK" {...props} />); });
  await act(async () => { listeners.connect?.(); });
}

const article = async (text: string) => (await screen.findByText(text)).closest("article") as HTMLElement;

describe("pinned chat messages (US-173)", () => {
  it("pins a message and lists it in the pinned bar", async () => {
    await renderRoom([node("m1", "Deadline moves to Friday")]);
    expect(screen.queryByRole("button", { name: /Pinned/ })).toBeNull();
    await act(async () => { fireEvent.click(within(await article("Deadline moves to Friday")).getByRole("button", { name: "Pin" })); });
    expect(request.mock.calls.some(([query]) => String(query).includes("pinMessage"))).toBe(true);
    expect(screen.getByRole("button", { name: /Pinned \(1\)/ })).toBeInTheDocument();
  });

  it("unpins a pinned message", async () => {
    await renderRoom([node("m1", "Deadline moves to Friday", "client")]);
    await act(async () => { fireEvent.click(within(await article("Deadline moves to Friday")).getByRole("button", { name: "Unpin" })); });
    expect(screen.queryByRole("button", { name: /Pinned/ })).toBeNull();
  });

  it("scrolls to a pinned message from the bar", async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    await renderRoom([node("m1", "Accept with screenshots only", "client")]);
    fireEvent.click(screen.getByRole("button", { name: /Pinned \(1\)/ }));
    fireEvent.click(screen.getByRole("button", { name: /Accept with screenshots only/ }));
    expect(scroll).toHaveBeenCalled();
  });

  it("updates the bar when the other side pins live", async () => {
    await renderRoom([node("m1", "Two more days")]);
    act(() => listeners["message:modified"]!({ id: "m1", content: "Two more days", type: "TEXT", senderId: "client", senderName: "Client", issueId: "issue", conversationId: "conv", wasModified: false, pinnedById: "client", createdAt: "2026-12-05T10:01:00Z" }));
    expect(screen.getByRole("button", { name: /Pinned \(1\)/ })).toBeInTheDocument();
  });

  it("shows pins but no pin buttons in a read-only room", async () => {
    await renderRoom([node("m1", "Deadline moves to Friday", "client")], { readOnly: true });
    expect(within(await article("Deadline moves to Friday")).queryByRole("button", { name: /Pin|Unpin/ })).toBeNull();
    expect(screen.getByRole("button", { name: /Pinned \(1\)/ })).toBeInTheDocument();
  });
});
