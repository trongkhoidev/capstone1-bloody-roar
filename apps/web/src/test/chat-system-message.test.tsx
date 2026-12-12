import React from "react";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChatRoom } from "../components/chat/chat-room";

type Handler = (...args: unknown[]) => void;
const { request, session, handlers, emit } = vi.hoisted(() => ({
  request: vi.fn(),
  session: { user: { id: "dev", role: "DEVELOPER" } },
  handlers: new Map<string, Handler>(),
  emit: vi.fn((_event: string, _arg: unknown, callback?: () => void) => callback?.()),
}));
vi.mock("../lib/graphql-client", async (original) => ({ ...await original<object>(), graphqlRequest: request }));
vi.mock("../lib/store/use-auth-store", () => ({ useAuthStore: (selector: (state: typeof session) => unknown) => selector(session) }));
vi.mock("socket.io-client", () => ({ io: () => ({ connected: true, emit, on: (event: string, handler: Handler) => handlers.set(event, handler), off: vi.fn(), disconnect: vi.fn() }) }));

const node = (id: string, content: string, type: "TEXT" | "SYSTEM", createdAt: string) => ({
  id, content, type, wasModified: false, conversationId: "conv", issueId: "issue", senderId: "client", replyToId: null, createdAt,
  sender: { name: "Client Co", avatar: null }, attachments: [],
});
const page = (...nodes: ReturnType<typeof node>[]) => ({ messages: { edges: nodes.map((n) => ({ cursor: n.id, node: n })), pageInfo: { hasNextPage: false, startCursor: null } } });

afterEach(() => { cleanup(); handlers.clear(); request.mockReset(); emit.mockClear(); });

describe("chat SYSTEM messages (US-87)", () => {
  it("renders a SYSTEM message as a plain centered row without avatar or sender", async () => {
    request.mockImplementation(async (query: string) => query.includes("TaskMessages") ? page(node("m1", "Hello", "TEXT", "2026-11-27T10:00:00Z"), node("s1", "Escrow funded", "SYSTEM", "2026-11-27T10:01:00Z")) : {});
    await act(async () => { render(<ChatRoom issueId="issue" conversationId="conv" />); });
    const row = (await screen.findByText("Escrow funded")).closest("[data-message-type]");
    expect(row).toHaveAttribute("data-message-type", "SYSTEM");
    expect(within(row as HTMLElement).queryByText("Client Co")).toBeNull();
    expect(within(row as HTMLElement).queryByText("CC")).toBeNull();
    expect(screen.getByText("Hello").closest("[data-message-type]")).toHaveAttribute("data-message-type", "TEXT");
  });

  it("joins the task room and reloads messages on escrow:invalidate", async () => {
    let released = false;
    request.mockImplementation(async (query: string) => query.includes("TaskMessages")
      ? page(node("s1", "Escrow funded", "SYSTEM", "2026-11-27T10:01:00Z"), ...(released ? [node("s2", "Funds released", "SYSTEM", "2026-11-27T11:00:00Z")] : []))
      : {});
    await act(async () => { render(<ChatRoom issueId="issue" conversationId="conv" kind="ISSUE_WORK" />); });
    await act(async () => { handlers.get("connect")?.(); });
    expect(emit).toHaveBeenCalledWith("task:join", "issue", expect.any(Function));
    released = true;
    await act(async () => { handlers.get("escrow:invalidate")?.({ escrowId: "esc", projectionVersion: 2 }); });
    expect(await screen.findByText("Funds released")).toBeInTheDocument();
    expect(screen.getByText("Escrow funded")).toBeInTheDocument();
  });

  it("drops a SYSTEM line the worker removed after a reorg when escrow:invalidate reloads", async () => {
    let released = true;
    request.mockImplementation(async (query: string) => query.includes("TaskMessages")
      ? page(node("s1", "Escrow funded", "SYSTEM", "2026-11-27T10:01:00Z"), ...(released ? [node("s2", "Funds released", "SYSTEM", "2026-11-27T11:00:00Z")] : []), node("m1", "Thanks", "TEXT", "2026-11-27T12:00:00Z"))
      : {});
    await act(async () => { render(<ChatRoom issueId="issue" conversationId="conv" kind="ISSUE_WORK" />); });
    expect(await screen.findByText("Funds released")).toBeInTheDocument();
    released = false;
    await act(async () => { handlers.get("escrow:invalidate")?.({ escrowId: "esc", projectionVersion: 3 }); });
    await act(async () => { await Promise.resolve(); });
    expect(screen.queryByText("Funds released")).toBeNull();
    expect(screen.getByText("Escrow funded")).toBeInTheDocument();
    expect(screen.getByText("Thanks")).toBeInTheDocument();
  });

  it("drops a removed line that was the newest in the page, and every line when the reloaded page is empty", async () => {
    let pageNodes = [node("s1", "Escrow funded", "SYSTEM", "2026-11-27T10:01:00Z"), node("m1", "Thanks", "TEXT", "2026-11-27T12:00:00Z"), node("s2", "Funds released", "SYSTEM", "2026-11-27T13:00:00Z")];
    request.mockImplementation(async (query: string) => query.includes("TaskMessages") ? page(...pageNodes) : {});
    await act(async () => { render(<ChatRoom issueId="issue" conversationId="conv" kind="ISSUE_WORK" />); });
    expect(await screen.findByText("Funds released")).toBeInTheDocument();
    pageNodes = pageNodes.slice(0, 2);
    await act(async () => { handlers.get("escrow:invalidate")?.({ escrowId: "esc", projectionVersion: 3 }); });
    expect(screen.queryByText("Funds released")).toBeNull();
    expect(screen.getByText("Thanks")).toBeInTheDocument();
    pageNodes = [];
    await act(async () => { handlers.get("escrow:invalidate")?.({ escrowId: "esc", projectionVersion: 4 }); });
    expect(screen.queryByText("Escrow funded")).toBeNull();
    expect(screen.queryByText("Thanks")).toBeNull();
  });

  it("drops the oldest line when it is removed and the page has no older messages", async () => {
    let pageNodes = [node("s1", "Escrow funded", "SYSTEM", "2026-11-27T10:01:00Z"), node("m1", "Thanks", "TEXT", "2026-11-27T12:00:00Z")];
    request.mockImplementation(async (query: string) => query.includes("TaskMessages") ? page(...pageNodes) : {});
    await act(async () => { render(<ChatRoom issueId="issue" conversationId="conv" kind="ISSUE_WORK" />); });
    expect(await screen.findByText("Escrow funded")).toBeInTheDocument();
    pageNodes = pageNodes.slice(1);
    await act(async () => { handlers.get("escrow:invalidate")?.({ escrowId: "esc", projectionVersion: 3 }); });
    expect(screen.queryByText("Escrow funded")).toBeNull();
    expect(screen.getByText("Thanks")).toBeInTheDocument();
  });

  it("loads earlier messages from the reloaded cursor when the removed line was the cursor", async () => {
    let removed = false;
    const latest = () => ({ messages: { ...page(...(removed ? [] : [node("s1", "Escrow funded", "SYSTEM", "2026-11-27T10:01:00Z")]), node("m1", "Thanks", "TEXT", "2026-11-27T12:00:00Z")).messages, pageInfo: { hasNextPage: true, startCursor: removed ? "m1" : "s1" } } });
    request.mockImplementation(async (query: string, variables: { after: string | null }) => !query.includes("TaskMessages") ? {} : variables.after ? page(node("m0", "Earlier", "TEXT", "2026-11-27T09:00:00Z")) : latest());
    await act(async () => { render(<ChatRoom issueId="issue" conversationId="conv" kind="ISSUE_WORK" />); });
    expect(await screen.findByText("Escrow funded")).toBeInTheDocument();
    removed = true;
    await act(async () => { handlers.get("escrow:invalidate")?.({ escrowId: "esc", projectionVersion: 3 }); });
    await act(async () => { screen.getByText("Load earlier messages").click(); });
    expect(request).toHaveBeenLastCalledWith(expect.stringContaining("TaskMessages"), { conversationId: "conv", after: "m1" });
    expect(await screen.findByText("Earlier")).toBeInTheDocument();
    expect(screen.queryByText("Escrow funded")).toBeNull();
  });

  it("applies only the newest reload and keeps socket messages that arrive while it runs", async () => {
    const pending: Array<(value: unknown) => void> = [];
    let first = true;
    request.mockImplementation((query: string) => {
      if (!query.includes("TaskMessages")) return Promise.resolve({});
      if (first) { first = false; return Promise.resolve(page(node("m1", "Thanks", "TEXT", "2026-11-27T12:00:00Z"), node("s2", "Funds released", "SYSTEM", "2026-11-27T13:00:00Z"))); }
      return new Promise((resolve) => { pending.push(resolve); });
    });
    await act(async () => { render(<ChatRoom issueId="issue" conversationId="conv" kind="ISSUE_WORK" />); });
    expect(await screen.findByText("Funds released")).toBeInTheDocument();
    await act(async () => { handlers.get("escrow:invalidate")?.({ escrowId: "esc", projectionVersion: 4 }); });
    await act(async () => { handlers.get("escrow:invalidate")?.({ escrowId: "esc", projectionVersion: 5 }); });
    await act(async () => { handlers.get("message:new")?.({ ...node("m2", "Just sent", "TEXT", "2026-11-27T14:00:00Z"), senderName: "Client Co" }); });
    await act(async () => { pending[1]!(page(node("m1", "Thanks", "TEXT", "2026-11-27T12:00:00Z"))); });
    await act(async () => { pending[0]!(page(node("m1", "Thanks", "TEXT", "2026-11-27T12:00:00Z"), node("s2", "Funds released", "SYSTEM", "2026-11-27T13:00:00Z"))); });
    expect(screen.queryByText("Funds released")).toBeNull();
    expect(screen.getByText("Thanks")).toBeInTheDocument();
    expect(screen.getByText("Just sent")).toBeInTheDocument();
  });

  it("does not join the task room or listen for escrow updates in an application conversation", async () => {
    request.mockImplementation(async (query: string) => query.includes("TaskMessages") ? page(node("m1", "Hello", "TEXT", "2026-11-27T10:00:00Z")) : {});
    await act(async () => { render(<ChatRoom issueId="issue" conversationId="conv" kind="APPLICATION" />); });
    await act(async () => { handlers.get("connect")?.(); });
    expect(emit).toHaveBeenCalledWith("conversation:join", "conv", expect.any(Function));
    expect(emit).not.toHaveBeenCalledWith("task:join", expect.anything(), expect.anything());
    expect(handlers.has("escrow:invalidate")).toBe(false);
  });
});
