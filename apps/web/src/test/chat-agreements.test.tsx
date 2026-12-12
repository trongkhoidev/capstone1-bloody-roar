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

const node = (id: string, senderId: string, content: string, agreement: { agreementProposedById?: string | null; agreementConfirmedById?: string | null } = {}) => ({
  id, content, type: "TEXT", wasModified: false, conversationId: "conv", issueId: "issue", senderId, replyToId: null, createdAt: `2026-12-05T10:0${id.slice(-1)}:00Z`,
  sender: { name: senderId === "dev" ? "Dev" : "Client", avatar: null }, attachments: [], agreementProposedById: null, agreementConfirmedById: null, ...agreement,
});

afterEach(() => { cleanup(); request.mockReset(); emit.mockReset(); });

async function renderRoom(nodes: unknown[], props: { readOnly?: boolean } = {}) {
  request.mockImplementation(async (query: string, variables: { id?: string }) => {
    if (query.includes("TaskMessages")) return { messages: { edges: nodes.map((n, index) => ({ cursor: String(index), node: n })), pageInfo: { hasNextPage: false, startCursor: null } } };
    if (query.includes("proposeAgreement")) return { proposeAgreement: { id: variables.id, agreementProposedById: "dev", agreementConfirmedById: null } };
    if (query.includes("confirmAgreement")) return { confirmAgreement: { id: variables.id, agreementProposedById: "client", agreementConfirmedById: "dev" } };
    if (query.includes("withdrawAgreement")) return { withdrawAgreement: { id: variables.id, agreementProposedById: null, agreementConfirmedById: null } };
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
const called = (name: string) => request.mock.calls.some(([query]) => String(query).includes(name));

describe("chat agreements (US-173)", () => {
  it("proposes a message as an agreement", async () => {
    await renderRoom([node("m1", "dev", "Deadline moves to Friday")]);
    await act(async () => { fireEvent.click(within(await article("Deadline moves to Friday")).getByRole("button", { name: "Propose as agreement" })); });
    expect(called("proposeAgreement")).toBe(true);
    expect(within(await article("Deadline moves to Friday")).getByText("Awaiting confirmation")).toBeInTheDocument();
    expect(within(await article("Deadline moves to Friday")).getByRole("button", { name: "Withdraw" })).toBeInTheDocument();
  });

  it("lets the other side confirm a pending agreement and pins it", async () => {
    await renderRoom([node("m1", "client", "Scope drops the export page", { agreementProposedById: "client" })]);
    const pending = await article("Scope drops the export page");
    expect(within(pending).getByText("Awaiting confirmation")).toBeInTheDocument();
    await act(async () => { fireEvent.click(within(pending).getByRole("button", { name: "Confirm" })); });
    expect(called("confirmAgreement")).toBe(true);
    expect(screen.getByRole("button", { name: /Agreements \(1\)/ })).toBeInTheDocument();
  });

  it("scrolls to a confirmed agreement from the pinned bar", async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    await renderRoom([node("m1", "client", "Accept with screenshots only", { agreementProposedById: "client", agreementConfirmedById: "dev" })]);
    fireEvent.click(screen.getByRole("button", { name: /Agreements \(1\)/ }));
    fireEvent.click(screen.getByRole("button", { name: /Accept with screenshots only/ }));
    expect(scroll).toHaveBeenCalled();
  });

  it("updates the pinned bar when a live message:modified confirms an agreement", async () => {
    await renderRoom([node("m1", "dev", "Two more days", { agreementProposedById: "dev" })]);
    expect(screen.queryByRole("button", { name: /Agreements/ })).toBeNull();
    act(() => listeners["message:modified"]!({ id: "m1", content: "Two more days", type: "TEXT", senderId: "dev", senderName: "Dev", issueId: "issue", conversationId: "conv", wasModified: false, agreementProposedById: "dev", agreementConfirmedById: "client", createdAt: "2026-12-05T10:01:00Z" }));
    expect(screen.getByRole("button", { name: /Agreements \(1\)/ })).toBeInTheDocument();
  });

  it("shows no agreement actions in a read-only room", async () => {
    await renderRoom([node("m1", "dev", "Deadline moves to Friday")], { readOnly: true });
    expect(within(await article("Deadline moves to Friday")).queryByRole("button", { name: "Propose as agreement" })).toBeNull();
  });
});
