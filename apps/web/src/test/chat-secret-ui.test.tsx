import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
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
  io: () => ({ connected: true, emit, on: (event: string, handler: (...args: unknown[]) => void) => { listeners[event] = handler; }, off: vi.fn(), disconnect: vi.fn() }),
}));

const secretNode = { id: "s1", content: "", type: "SECRET", wasModified: false, conversationId: "conv", issueId: "issue", senderId: "client", replyToId: null, createdAt: "2026-12-12T10:00:00Z", sender: { name: "Client", avatar: null }, attachments: [] };

afterEach(() => { cleanup(); request.mockReset(); emit.mockReset(); });

async function renderRoom() {
  request.mockImplementation(async (query: string) => query.includes("revealSecretMessage")
    ? { revealSecretMessage: "sk_live_demo" }
    : { messages: { edges: [{ cursor: "0", node: secretNode }], pageInfo: { hasNextPage: false, startCursor: null } } });
  emit.mockImplementation((event: string, ...args: unknown[]) => {
    const callback = args.at(-1);
    if ((event === "conversation:join" || event === "message:send") && typeof callback === "function") callback();
  });
  await act(async () => { render(<ChatRoom issueId="issue" conversationId="conv" kind="ISSUE_WORK" />); });
  await act(async () => { listeners.connect?.(); });
}

describe("secret chat messages (US-190)", () => {
  it("hides a secret until the reader reveals it", async () => {
    await renderRoom();
    expect(screen.queryByText("sk_live_demo")).toBeNull();
    await act(async () => { fireEvent.click(await screen.findByRole("button", { name: "Reveal" })); });
    expect(screen.getByText("sk_live_demo")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    expect(screen.queryByText("sk_live_demo")).toBeNull();
  });

  it("sends a SECRET message when secret mode is on", async () => {
    await renderRoom();
    fireEvent.click(screen.getByRole("button", { name: "Send as secret" }));
    fireEvent.change(screen.getByPlaceholderText(/only the two of you/i), { target: { value: "API_KEY=abc" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Send message" })); });
    expect(emit).toHaveBeenCalledWith("message:send", expect.objectContaining({ type: "SECRET", content: "API_KEY=abc" }), expect.any(Function));
  });

  it("refuses a dropped file while secret mode is on, so the typed secret is not sent as a file message", async () => {
    await renderRoom();
    fireEvent.click(screen.getByRole("button", { name: "Send as secret" }));
    const box = screen.getByPlaceholderText(/only the two of you/i);
    fireEvent.change(box, { target: { value: "Staging#2026" } });
    const dataTransfer = { files: [new File(["x"], "shot.png", { type: "image/png" })], types: ["Files"], dropEffect: "none" };
    fireEvent.dragOver(box, { dataTransfer });
    fireEvent.drop(box, { dataTransfer });
    expect(screen.queryByText(/Attached: shot\.png/)).toBeNull();
    await act(async () => { fireEvent.drop(screen.getByLabelText("Messages"), { dataTransfer }); });
    expect(emit).not.toHaveBeenCalledWith("message:send", expect.anything(), expect.anything());
  });

  it("says when copying the secret fails", async () => {
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText: vi.fn().mockRejectedValue(new Error("blocked")) } });
    await renderRoom();
    await act(async () => { fireEvent.click(await screen.findByRole("button", { name: "Reveal" })); });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Copy" })); });
    expect(screen.getByText(/copy failed/i)).toHaveAttribute("role", "alert");
    vi.unstubAllGlobals();
  });

  it("drops a revealed secret once the sender deletes it", async () => {
    await renderRoom();
    await act(async () => { fireEvent.click(await screen.findByRole("button", { name: "Reveal" })); });
    expect(screen.getByText("sk_live_demo")).toBeInTheDocument();
    await act(async () => { listeners["message:modified"]?.({ ...secretNode, isDeleted: true }); });
    expect(screen.queryByText("sk_live_demo")).toBeNull();
    expect(screen.queryByRole("button", { name: "Reveal" })).toBeNull();
  });

  it("sends a secret with its leading and trailing spaces", async () => {
    await renderRoom();
    fireEvent.click(screen.getByRole("button", { name: "Send as secret" }));
    fireEvent.change(screen.getByPlaceholderText(/only the two of you/i), { target: { value: "  pa ss  " } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Send message" })); });
    expect(emit).toHaveBeenCalledWith("message:send", expect.objectContaining({ type: "SECRET", content: "  pa ss  " }), expect.any(Function));
  });

  it("confirms a successful copy", async () => {
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
    await renderRoom();
    await act(async () => { fireEvent.click(await screen.findByRole("button", { name: "Reveal" })); });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Copy" })); });
    expect(screen.getByRole("button", { name: "Copied" })).toBeInTheDocument();
    vi.unstubAllGlobals();
  });
});
