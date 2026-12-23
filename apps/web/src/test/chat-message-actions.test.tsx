import React from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChatRoom } from "../components/chat/chat-room";
import { InboxView } from "../components/chat/inbox-view";
import { useToastStore } from "../lib/toast";
import { ConfirmDialog } from "../components/ui/confirm-dialog";

const { request, session, authApi, listeners, emit, search } = vi.hoisted(() => {
  const session = { user: { id: "dev", role: "DEVELOPER" }, status: "authenticated" };
  return {
  request: vi.fn(),
  session,
  authApi: { getState: () => session },
  listeners: {} as Record<string, (...args: unknown[]) => void>,
  emit: vi.fn(),
  search: { value: "" },
  };
});
vi.mock("../lib/graphql-client", async (original) => ({ ...await original<object>(), graphqlRequest: request }));
vi.mock("../lib/store/use-auth-store", () => ({
  useAuthStore: (selector: (state: typeof session) => unknown) => selector(session),
  useAuthStoreApi: () => authApi,
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(search.value) }));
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

const payload = (id: string, content: string, extra: Record<string, unknown> = {}) => ({
  id, content, type: "TEXT", senderId: "client", senderName: "Client", issueId: "issue", conversationId: "conv", wasModified: false, createdAt: `2026-12-05T10:0${id.slice(-1)}:00Z`, ...extra,
});

afterEach(() => { cleanup(); search.value = ""; request.mockReset(); emit.mockReset(); vi.unstubAllGlobals(); });

async function renderRoom(nodes: unknown[], status?: { value: string } | string) {
  request.mockImplementation(async (query: string, variables?: { content?: string }) => {
    if (status && query.includes("ChatContext")) return { conversation: { canWrite: true, issue: { clientId: "client", status: typeof status === "string" ? status : status.value, deliveryDeadline: null, escrow: null, reservation: null, latestSubmission: null } }, issue: { id: "issue" }, testCases: [] };
    if (query.includes("TaskMessages")) return { messages: { edges: nodes.map((n, index) => ({ cursor: String(index), node: n })), pageInfo: { hasNextPage: false, startCursor: null } } };
    if (query.includes("CanPinMessages")) return { canPinMessages: true };
    if (query.includes("PinnedMessages")) return { pinnedMessages: [] };
    if (query.includes("editMessage")) return { editMessage: { id: "m2", content: variables?.content, wasModified: false, editedAt: "2026-12-05T11:00:00Z" } };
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
  it("shows admins the original text and file of a recalled message", async () => {
    session.user.role = "ADMIN";
    await renderRoom([
      node("m1", "", { isDeleted: true, recalledContent: "I never agreed to 50%" }),
      node("m2", "", { isDeleted: true, type: "FILE", attachments: [{ id: "a1", fileName: "terms.pdf", fileUrl: "/api/uploads/a1", fileSize: 10, fileMime: "application/pdf" }] }),
      node("m3", "", { isDeleted: true }),
    ]);
    expect(await screen.findByText("I never agreed to 50%")).toBeTruthy();
    expect(screen.getAllByText("Original, shown to admins only")).toHaveLength(2);
    expect(screen.getByRole("link", { name: /terms\.pdf/ }).getAttribute("href")).toBe("/api/uploads/a1");    session.user.role = "DEVELOPER";
  });

  it("does not show the admin-only block after a party recalls their own file", async () => {
    await renderRoom([node("m1", "contract", { senderId: "dev", type: "FILE", attachments: [{ id: "a1", fileName: "terms.pdf", fileUrl: "/api/uploads/a1", fileSize: 10, fileMime: "application/pdf" }] })]);
    await more("contract");
    fireEvent.click(screen.getByRole("menuitem", { name: /Recall/ }));
    render(<ConfirmDialog />);
    fireEvent.click(await screen.findByRole("button", { name: "Recall" }));
    expect(await screen.findByText("You recalled a message")).toBeTruthy();
    expect(screen.queryByText("Original, shown to admins only")).toBeNull();
    expect(screen.queryByRole("link", { name: /terms\.pdf/ })).toBeNull();
  });

  it("groups messages one sender sends within two minutes, like Messenger", async () => {
    const at = (time: string) => ({ createdAt: `2026-12-05T10:${time}Z` });
    await renderRoom([
      node("m1", "hi", { senderId: "dev", ...at("00:00") }),
      node("m2", "are you there", { senderId: "dev", ...at("01:30") }),
      node("m3", "ping", { senderId: "dev", ...at("05:00") }),
      node("m4", "yes", at("05:20")),
      node("m5", "here", at("05:40")),
    ]);
    const header = (text: string) => within(screen.getByText(text).closest("article") as HTMLElement);
    expect(header("hi").getByText("You")).toBeInTheDocument();
    expect(header("are you there").queryByText("You")).toBeNull();
    expect(header("ping").getByText("You")).toBeInTheDocument();
    expect(header("hi").queryByText("Sent")).toBeNull();
    expect(header("are you there").getByText("Sent")).toBeInTheDocument();
    expect(header("ping").getByText("Sent")).toBeInTheDocument();
    expect(header("yes").getByText("Client")).toBeInTheDocument();
    expect(header("here").queryByText("Client")).toBeNull();
    expect((document.querySelector("[aria-label=\"Messages\"]") as HTMLElement).className).not.toMatch(/space-y-/);
    expect((await article("are you there")).className).toMatch(/(^| )mt-0\.5( |$)/);
    expect((await article("ping")).className).toMatch(/(^| )mt-4( |$)/);
    expect((await article("here")).className).toMatch(/(^| )mt-0\.5( |$)/);
  });

  it.each([
    ["a long message whose actions sit near the left edge", 20, "left-0"],
    ["a short message whose actions sit near the right edge", 230, "right-0"],
  ])("opens the actions menu inside the chat for %s", async (_, barLeft, side) => {
    await renderRoom([node("m1", "mine", { senderId: "dev" })]);
    const list = document.querySelector("[aria-label=\"Messages\"]") as HTMLElement;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const [left, right] = this === list ? [0, 320] : [barLeft, barLeft + 50];
      return { left, right, width: right - left, top: 0, bottom: 20, height: 20, x: left, y: 0, toJSON: () => ({}) } as DOMRect;
    });
    await more("mine");
    expect(screen.getByRole("menu").className).toMatch(new RegExp(`(^| )${side}( |$)`));
    vi.restoreAllMocks();
  });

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
    render(<ConfirmDialog />);
    await renderRoom([node("m1", "From the client"), node("m2", "wrong link", { senderId: "dev" })]);
    await more("From the client");
    expect(screen.queryByRole("menuitem", { name: "Recall" })).toBeNull();
    await more("wrong link");
    await act(async () => { fireEvent.click(screen.getByRole("menuitem", { name: "Recall" })); });
    await act(async () => { fireEvent.click(await screen.findByRole("button", { name: "Recall" })); });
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

  it("leaves secret mode when editing a normal message", async () => {
    await renderRoom([node("m2", "Deliver on Fri", { senderId: "dev" })]);
    fireEvent.click(screen.getByRole("button", { name: "Send as secret" }));
    await more("Deliver on Fri");
    fireEvent.click(screen.getByRole("menuitem", { name: "Edit" }));
    fireEvent.change(screen.getByPlaceholderText("Write a message…"), { target: { value: "" } });
    expect(screen.queryByPlaceholderText(/Paste a key or password/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancel edit" }));
    expect(screen.getByPlaceholderText(/Paste a key or password/)).toBeInTheDocument();
  });

  it("drops the reply bar when the quoted message is recalled", async () => {
    await renderRoom([node("m1", "Can you share the logs?")]);
    fireEvent.click(within(await article("Can you share the logs?")).getByRole("button", { name: "Reply" }));
    expect(screen.getByText(/Replying to Client/)).toBeInTheDocument();
    await act(async () => { listeners["message:modified"]?.(payload("m1", "", { isDeleted: true })); });
    expect(screen.queryByText(/Replying to/)).toBeNull();
    expect(screen.queryByText(/Can you share the logs\?/)).toBeNull();
  });

  it("shows the quoted message's latest edit in the reply bar", async () => {
    await renderRoom([node("m1", "Offer 100")]);
    fireEvent.click(within(await article("Offer 100")).getByRole("button", { name: "Reply" }));
    await act(async () => { listeners["message:modified"]?.(payload("m1", "Offer 200", { editedAt: "2026-12-05T11:00:00Z" })); });
    expect(screen.getByText("Replying to Client: Offer 200")).toBeInTheDocument();
  });

  it("drops the reply bar when history reloaded after a reconnect shows the quote recalled", async () => {
    const nodes = [node("m1", "Offer 100")];
    await renderRoom(nodes);
    fireEvent.click(within(await article("Offer 100")).getByRole("button", { name: "Reply" }));
    nodes[0] = node("m1", "", { isDeleted: true });
    await act(async () => { listeners.connect?.(); });
    expect(await screen.findByText("Client recalled a message")).toBeInTheDocument();
    expect(screen.queryByText(/Replying to/)).toBeNull();
  });

  it("hides Edit and Recall during a dispute but keeps Reply", async () => {
    await renderRoom([node("m2", "Evidence", { senderId: "dev" })], "DISPUTED");
    await screen.findByText("Evidence");
    await act(async () => {});
    expect(within(await article("Evidence")).getByRole("button", { name: "Reply" })).toBeInTheDocument();
    await more("Evidence");
    expect(screen.queryByRole("menuitem", { name: "Edit" })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: "Recall" })).toBeNull();
  });

  it("restores the unsent draft when an edit is cancelled", async () => {
    await renderRoom([node("m2", "Deliver on Fri", { senderId: "dev" })]);
    const box = screen.getByPlaceholderText("Write a message…");
    fireEvent.change(box, { target: { value: "my draft" } });
    await more("Deliver on Fri");
    fireEvent.click(screen.getByRole("menuitem", { name: "Edit" }));
    expect(box).toHaveValue("Deliver on Fri");
    fireEvent.click(screen.getByRole("button", { name: "Cancel edit" }));
    expect(box).toHaveValue("my draft");
  });

  it("does not carry the edited text into a reply", async () => {
    await renderRoom([node("m1", "Can you share the logs?"), node("m2", "Deliver on Fri", { senderId: "dev" })]);
    const box = screen.getByPlaceholderText("Write a message…");
    fireEvent.change(box, { target: { value: "my draft" } });
    await more("Deliver on Fri");
    fireEvent.click(screen.getByRole("menuitem", { name: "Edit" }));
    fireEvent.click(within(await article("Can you share the logs?")).getByRole("button", { name: "Reply" }));
    expect(screen.getByText(/Replying to Client/)).toBeInTheDocument();
    expect(box).toHaveValue("my draft");
  });

  it("leaves edit mode when the edited message is recalled", async () => {
    await renderRoom([node("m2", "Deliver on Fri", { senderId: "dev" })]);
    await more("Deliver on Fri");
    fireEvent.click(screen.getByRole("menuitem", { name: "Edit" }));
    await act(async () => { listeners["message:modified"]?.(payload("m2", "", { senderId: "dev", isDeleted: true })); });
    expect(screen.queryByText("Editing message")).toBeNull();
    expect(screen.getByPlaceholderText("Write a message…")).toHaveValue("");
    expect(request).not.toHaveBeenCalledWith(expect.stringContaining("editMessage"), expect.anything());
  });

  it("leaves edit mode when a dispute starts", async () => {
    const status = { value: "IN_PROGRESS" };
    await renderRoom([node("m2", "Deliver on Fri", { senderId: "dev" })], status);
    await more("Deliver on Fri");
    fireEvent.click(screen.getByRole("menuitem", { name: "Edit" }));
    expect(screen.getByText("Editing message")).toBeInTheDocument();
    status.value = "DISPUTED";
    await act(async () => { listeners["conversation:changed"]?.(); });
    await act(async () => {});
    expect(screen.queryByText("Editing message")).toBeNull();
    expect(screen.getByPlaceholderText("Write a message…")).toHaveValue("");
  });

  it("keeps a secret draft secret after leaving edit by cancel, reply or save", async () => {
    await renderRoom([node("m1", "Can you share the logs?"), node("m2", "Deliver on Fri", { senderId: "dev" })]);
    const box = screen.getByPlaceholderText("Write a message…");
    const secretOn = () => expect(screen.getByRole("button", { name: "Send as secret" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Send as secret" }));
    fireEvent.change(box, { target: { value: "pw-123" } });
    const edit = async () => { await more("Deliver on Fri"); fireEvent.click(screen.getByRole("menuitem", { name: "Edit" })); };

    await edit();
    fireEvent.click(screen.getByRole("button", { name: "Cancel edit" }));
    secretOn();
    expect(box).toHaveValue("pw-123");

    await edit();
    fireEvent.click(within(await article("Can you share the logs?")).getByRole("button", { name: "Reply" }));
    secretOn();
    fireEvent.click(screen.getByRole("button", { name: "Cancel reply" }));

    await edit();
    fireEvent.change(box, { target: { value: "Deliver on Thu" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Send message" })); });
    secretOn();
    expect(box).toHaveValue("pw-123");
  });

  it("keeps the second edit's text when the first edit finishes late", async () => {
    await renderRoom([node("m1", "First", { senderId: "dev" }), node("m2", "Second", { senderId: "dev" })]);
    const base = request.getMockImplementation()!;
    let finish: () => void = () => undefined;
    request.mockImplementation((query: string, variables: { content?: string }) => query.includes("editMessage")
      ? new Promise((resolve) => { finish = () => resolve({ editMessage: { id: "m1", content: variables.content, wasModified: false, editedAt: "2026-12-05T11:00:00Z" } }); })
      : base(query, variables));
    const box = screen.getByPlaceholderText("Write a message…");
    await more("First");
    fireEvent.click(screen.getByRole("menuitem", { name: "Edit" }));
    fireEvent.change(box, { target: { value: "First v2" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Send message" })); });
    await more("Second");
    fireEvent.click(screen.getByRole("menuitem", { name: "Edit" }));
    fireEvent.change(box, { target: { value: "Second v2" } });
    await act(async () => { finish(); });
    expect(box).toHaveValue("Second v2");
    expect(screen.getByText("Editing message")).toBeInTheDocument();
  });

  it("drops cleared history when another tab clears the conversation", async () => {
    await renderRoom([node("m1", "Old offer"), node("m3", "After clearing")]);
    await screen.findByText("Old offer");
    await act(async () => { listeners["conversation:cleared"]?.({ conversationId: "conv", clearedAt: "2026-12-05T10:02:00Z" }); });
    expect(screen.queryByText("Old offer")).toBeNull();
    expect(screen.getByText("After clearing")).toBeInTheDocument();
  });

  it("ignores a pin response that lands after the conversation was cleared", async () => {
    await renderRoom([node("m1", "Old offer")]);
    const base = request.getMockImplementation()!;
    let finishPin = () => {};
    request.mockImplementation((query: string, variables?: { content?: string }) => query.includes("pinMessage(") ? new Promise((resolve) => { finishPin = () => resolve({ pinMessage: { pinnedById: "dev" } }); }) : base(query, variables));
    await act(async () => { fireEvent.click(within(await article("Old offer")).getByRole("button", { name: "Pin" })); });
    await act(async () => { listeners["conversation:cleared"]?.({ conversationId: "conv", clearedAt: "2026-12-05T10:05:00Z" }); });
    await act(async () => { finishPin(); });
    expect(screen.queryByText("Old offer")).toBeNull();
    expect(screen.queryByText(/Pinned/)).toBeNull();
  });

  it("closes the image preview when the image is recalled", async () => {
    await renderRoom([node("m1", "", { attachments: [{ id: "a1", fileName: "shot.png", fileUrl: "/files/a1", fileSize: 10, fileMime: "image/png" }] })]);
    fireEvent.click(await screen.findByRole("button", { name: "View shot.png" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await act(async () => { listeners["message:modified"]?.(payload("m1", "", { isDeleted: true })); });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText("Download")).toBeNull();
  });

  it("drops the quote from a recalled reply", async () => {
    await renderRoom([node("m1", "Final price is 100 USDC"), node("m2", "", { senderId: "dev", replyToId: "m1", isDeleted: true })]);
    expect(within(await article("You recalled a message")).queryByRole("button", { name: /Final price/ })).toBeNull();
  });

  it("quotes a reply whose original is not on the loaded page", async () => {
    await renderRoom([node("m5", "Agreed", { replyToId: "m0", replyTo: { senderId: "client", senderName: "Client", content: "Old offer", type: "TEXT", isDeleted: false } })]);
    expect(await screen.findByRole("button", { name: "Client: Old offer" })).toBeInTheDocument();
  });

  it("refuses a file dropped while editing so a secret draft cannot leave as a file caption", async () => {
    await renderRoom([node("m2", "Deliver on Fri", { senderId: "dev" })]);
    const box = screen.getByPlaceholderText("Write a message…");
    fireEvent.click(screen.getByRole("button", { name: "Send as secret" }));
    fireEvent.change(box, { target: { value: "private draft" } });
    await more("Deliver on Fri");
    fireEvent.click(screen.getByRole("menuitem", { name: "Edit" }));
    const dataTransfer = { files: [new File(["%PDF"], "plan.pdf", { type: "application/pdf" })], types: ["Files"], dropEffect: "none" };
    fireEvent.dragOver(box, { dataTransfer });
    fireEvent.drop(box, { dataTransfer });
    expect(screen.queryByText(/Attached: plan.pdf/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancel edit" }));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Send message" })); });
    expect(emit).toHaveBeenCalledWith("message:send", expect.objectContaining({ type: "SECRET", content: "private draft" }), expect.any(Function));
    expect(emit).not.toHaveBeenCalledWith("message:send", expect.objectContaining({ type: "FILE" }), expect.any(Function));
  });

  it("ignores history and pins that were requested before the conversation was cleared", async () => {
    const waiting: Array<() => void> = [];
    const old = node("m1", "Old offer", { pinnedById: "client" });
    request.mockImplementation((query: string) => {
      if (query.includes("TaskMessages")) return new Promise((resolve) => waiting.push(() => resolve({ messages: { edges: [{ cursor: "0", node: old }], pageInfo: { hasNextPage: false, startCursor: null } } })));
      if (query.includes("PinnedMessages")) return new Promise((resolve) => waiting.push(() => resolve({ pinnedMessages: [old] })));
      if (query.includes("CanPinMessages")) return Promise.resolve({ canPinMessages: true });
      return Promise.resolve({});
    });
    emit.mockImplementation((event: string, ...args: unknown[]) => { const callback = args.at(-1); if (event === "conversation:join" && typeof callback === "function") callback(); });
    await act(async () => { render(<ChatRoom issueId="issue" conversationId="conv" kind="ISSUE_WORK" />); });
    await act(async () => { listeners.connect?.(); });
    await act(async () => { listeners["conversation:cleared"]?.({ conversationId: "conv", clearedAt: "2026-12-05T10:05:00Z" }); });
    await act(async () => { for (const resolve of waiting) resolve(); });
    expect(screen.queryByText("Old offer")).toBeNull();
    expect(screen.queryByText(/Pinned/)).toBeNull();
  });

  it("quotes a live reply whose original is not loaded", async () => {
    await renderRoom([node("m5", "Latest")]);
    await act(async () => { listeners["message:new"]?.(payload("m6", "Agreed", { replyToId: "m0", replyQuote: { senderId: "client", senderName: "Client", content: "Old offer", type: "TEXT", isDeleted: false } })); });
    expect(await screen.findByRole("button", { name: "Client: Old offer" })).toBeInTheDocument();
  });

  it("ignores socket messages older than the user's clear", async () => {
    await renderRoom([node("m5", "Latest")]);
    await act(async () => { listeners["conversation:cleared"]?.({ conversationId: "conv", clearedAt: "2026-12-05T10:07:00Z" }); });
    await act(async () => {
      listeners["message:new"]?.(payload("m1", "Message A"));
      listeners["message:modified"]?.(payload("m2", "Edited old"));
      listeners["message:new"]?.(payload("m9", "Fresh"));
    });
    expect(screen.queryByText("Message A")).toBeNull();
    expect(screen.queryByText("Edited old")).toBeNull();
    expect(screen.getByText("Fresh")).toBeInTheDocument();
  });

  it("says the original is unavailable when a hidden quote is clicked", async () => {
    await renderRoom([node("m5", "Agreed", { replyToId: "m0" })]);
    await act(async () => { fireEvent.click(await screen.findByRole("button", { name: "Original message" })); });
    const messages = useToastStore.getState().items.map((item) => item.message);
    expect(messages).toContain("The original message is no longer available.");
    expect(messages).not.toContain("Could not find that pinned message in the history.");
  });

  it("shows the server's masked content after an edit", async () => {
    await renderRoom([node("m2", "Deliver on Fri", { senderId: "dev" })]);
    const base = request.getMockImplementation()!;
    request.mockImplementation(async (query: string, variables: unknown) => query.includes("editMessage")
      ? { editMessage: { id: "m2", content: "Mail me at [email removed]", wasModified: true, editedAt: "2026-12-05T11:00:00Z" } }
      : base(query, variables));
    await more("Deliver on Fri");
    fireEvent.click(screen.getByRole("menuitem", { name: "Edit" }));
    fireEvent.change(screen.getByPlaceholderText("Write a message…"), { target: { value: "Mail me at a@b.co" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Send message" })); });
    expect(screen.getByText("Mail me at [email removed]")).toBeInTheDocument();
    expect(screen.queryByText("Mail me at a@b.co")).toBeNull();
  });

  it("marks the newest message that is not recalled as read", async () => {
    await renderRoom([node("m1", "Earlier"), node("m2", "", { isDeleted: true })]);
    await screen.findByText("Earlier");
    expect(request).toHaveBeenCalledWith(expect.stringContaining("markConversationRead"), { id: "conv", message: "m1" });
    expect(request).not.toHaveBeenCalledWith(expect.stringContaining("markConversationRead"), { id: "conv", message: "m2" });
  });
});

describe("inbox", () => {
  const row = { id: "conv", kind: "ISSUE_WORK", issueId: "issue", issue: { title: "Fix login", status: "IN_PROGRESS" }, applicationStatus: null, counterpart: { name: "Alice", walletAddress: "0xabc" }, lastMessage: { content: "hi", type: "TEXT" }, lastMessageAt: "2026-12-05T10:00:00Z", unreadCount: 0, canWrite: true };

  it("opens a cleared conversation that is not in the list", async () => {
    search.value = "c=conv";
    request.mockImplementation(async (query: string) => {
      if (query.includes("myConversations")) return { myConversations: [] };
      if (query.includes("conversation(id:")) return { conversation: row };
      return {};
    });
    await act(async () => { render(<InboxView />); });
    expect(request).toHaveBeenCalledWith(expect.stringContaining("conversation(id:"), { id: "conv" });
    expect(screen.queryByText(/unavailable or on a later page/)).toBeNull();
    expect(screen.getByRole("region", { name: "Task chat" })).toBeInTheDocument();
  });

  it("does not bring back a deleted conversation from an older inbox response", async () => {
    render(<ConfirmDialog />);
    let calls = 0, finishStale = () => {};
    request.mockImplementation((query: string) => {
      if (query.includes("clearConversation")) return Promise.resolve({ clearConversation: true });
      if (!query.includes("myConversations")) return Promise.resolve({});
      calls += 1;
      if (calls === 1) return Promise.resolve({ myConversations: [row] });
      if (calls === 2) return new Promise((resolve) => { finishStale = () => resolve({ myConversations: [row] }); });
      return Promise.resolve({ myConversations: [] });
    });
    await act(async () => { render(<InboxView />); });
    await act(async () => { listeners["inbox:update"]?.(); });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Delete conversation with Alice" })); });
    await act(async () => { fireEvent.click(await screen.findByRole("button", { name: "Delete" })); });
    await act(async () => { finishStale(); });
    expect(screen.queryByText("Fix login")).toBeNull();
  });

  it("deletes a conversation for me after confirming", async () => {
    render(<ConfirmDialog />);
    let rows = [row];
    request.mockImplementation(async (query: string) => {
      if (query.includes("clearConversation")) { rows = []; return { clearConversation: true }; }
      if (query.includes("myConversations")) return { myConversations: rows };
      return {};
    });
    await act(async () => { render(<InboxView />); });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Delete conversation with Alice" })); });
    await act(async () => { fireEvent.click(await screen.findByRole("button", { name: "Delete" })); });
    expect(request).toHaveBeenCalledWith(expect.stringContaining("clearConversation"), { id: "conv" });
    expect(screen.queryByText("Fix login")).toBeNull();
  });
});
