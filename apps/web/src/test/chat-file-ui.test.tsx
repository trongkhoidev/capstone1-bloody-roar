import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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

const fileNode = (id: string, fileName: string, fileMime: string, fileSize: number) => ({
  id, content: `Shared a file: ${fileName}`, type: "FILE", wasModified: false, conversationId: "conv", issueId: "issue", senderId: "client", replyToId: null, createdAt: "2026-12-05T10:00:00Z",
  sender: { name: "Client", avatar: null }, attachments: [{ id: `att-${id}`, fileName, fileUrl: `/api/uploads?key=${fileName}`, fileSize, fileMime }],
});

afterEach(() => { cleanup(); request.mockReset(); emit.mockReset(); vi.unstubAllGlobals(); });

async function renderRoom(nodes: unknown[] = []) {
  request.mockResolvedValue({ messages: { edges: nodes.map((node, index) => ({ cursor: String(index), node })), pageInfo: { hasNextPage: false, startCursor: null } } });
  emit.mockImplementation((event: string, ...args: unknown[]) => {
    const callback = args.at(-1);
    if (event === "conversation:join" && typeof callback === "function") callback();
    if (event === "message:send" && typeof callback === "function") callback();
  });
  await act(async () => { render(<ChatRoom issueId="issue" conversationId="conv" />); });
  await act(async () => { listeners.connect?.(); });
}

function stubUpload(complete: { status: number; body: unknown }) {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url === "/api/uploads") return new Response(JSON.stringify({ attachmentId: "att-new", uploadUrl: "/api/uploads?key=k", fileUrl: "/api/uploads?key=k" }), { status: 200 });
    if (url.startsWith("/api/uploads?key=")) return new Response(JSON.stringify({ uploaded: true }), { status: 200 });
    return new Response(JSON.stringify(complete.body), { status: complete.status });
  }));
}

async function attachAndSend(file: File, text: string) {
  fireEvent.change(screen.getByLabelText("Attach file"), { target: { files: [file] } });
  fireEvent.change(screen.getByPlaceholderText(/message/i), { target: { value: text } });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: /send/i })); });
}

describe("chat file and image UI (US-94)", () => {
  it("shows a shared image as a thumbnail that fits the message width", async () => {
    await renderRoom([fileNode("m1", "screen.png", "image/png", 2048)]);
    const image = await screen.findByRole("img", { name: "screen.png" });
    expect(image.getAttribute("src")).toContain("/api/uploads?key=screen.png");
    expect(image.className).toContain("max-w-full");
  });

  it("falls back to the file card when a shared image cannot load", async () => {
    await renderRoom([fileNode("m1", "legacy.png", "image/png", 2048)]);
    fireEvent.error(await screen.findByRole("img", { name: "legacy.png" }));
    expect(screen.queryByRole("img", { name: "legacy.png" })).toBeNull();
    const link = screen.getByText("legacy.png").closest("a") as HTMLElement;
    expect(within(link).getByText("2 KB")).toBeInTheDocument();
  });

  it("shows the name and size of a shared file that is not an image", async () => {
    await renderRoom([fileNode("m1", "report.pdf", "application/pdf", 1536)]);
    const link = (await screen.findByText("report.pdf")).closest("a") as HTMLElement;
    expect(within(link).getByText("1.5 KB")).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "report.pdf" })).toBeNull();
  });

  it("shows the size and thumbnail of an image that arrives live", async () => {
    await renderRoom();
    act(() => listeners["message:new"]!({ id: "m2", content: "Shared a file: live.webp", type: "FILE", senderId: "client", issueId: "issue", conversationId: "conv", wasModified: false, attachmentId: "att-m2", fileUrl: "/api/uploads?key=live.webp", fileName: "live.webp", fileMime: "image/webp", fileSize: 300, createdAt: "2026-12-05T10:05:00Z" }));
    expect(await screen.findByRole("img", { name: "live.webp" })).toBeInTheDocument();
  });

  it.each([
    ["FILE_TYPE_NOT_ALLOWED", "This file type can't be sent in chat."],
    ["FILE_TOO_LARGE", "Chat files must be 10 MB or smaller."],
    ["FILE_CONTENT_MISMATCH", "The file content doesn't match its type."],
    ["FILE_CONTAINS_SECRET", "This file looks like it contains a secret, so it can't be sent in chat."],
  ])("explains a %s rejection in English and keeps the typed message", async (code, reason) => {
    await renderRoom();
    stubUpload({ status: 422, body: { error: "server text", code } });
    await attachAndSend(new File(["x"], "notes.txt", { type: "text/plain" }), "Here is the log");
    expect(await screen.findByText(reason)).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/message/i)).toHaveValue("Here is the log");
    expect(emit).not.toHaveBeenCalledWith("message:send", expect.anything(), expect.anything());
  });

  it("sends the typed text with the file instead of replacing it", async () => {
    await renderRoom();
    stubUpload({ status: 200, body: { attachmentId: "att-new", sha256: "abc" } });
    await attachAndSend(new File(["x"], "notes.txt", { type: "text/plain" }), "Here is the log");
    expect(emit).toHaveBeenCalledWith("message:send", expect.objectContaining({ content: "Here is the log", type: "FILE", attachmentId: "att-new" }), expect.any(Function));
  });
});

describe("chat image preview (US-178)", () => {
  function stubObjectUrls() {
    const revoke = vi.fn();
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:preview"), revokeObjectURL: revoke }));
    return revoke;
  }

  it("shows the chosen image before sending and releases it when removed", async () => {
    const revoke = stubObjectUrls();
    await renderRoom();
    fireEvent.change(screen.getByLabelText("Attach file"), { target: { files: [new File(["x"], "shot.png", { type: "image/png" })] } });
    expect(screen.getByRole("img", { name: "Preview of shot.png" })).toHaveAttribute("src", "blob:preview");
    fireEvent.click(screen.getByRole("button", { name: "Remove attachment" }));
    expect(screen.queryByRole("img", { name: "Preview of shot.png" })).toBeNull();
    expect(revoke).toHaveBeenCalledWith("blob:preview");
  });

  it("shows no preview for a file that is not an image", async () => {
    stubObjectUrls();
    await renderRoom();
    fireEvent.change(screen.getByLabelText("Attach file"), { target: { files: [new File(["x"], "report.pdf", { type: "application/pdf" })] } });
    expect(screen.getByText(/report\.pdf/)).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /Preview of/ })).toBeNull();
  });

  it("opens a shared image large inside the room and closes it with Escape", async () => {
    await renderRoom([fileNode("m1", "screen.png", "image/png", 2048)]);
    fireEvent.click(await screen.findByRole("button", { name: "View screen.png" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("img", { name: "screen.png" })).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: /download/i })).toHaveAttribute("href", "/api/uploads?key=screen.png");
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("returns keyboard focus to the thumbnail that opened the image", async () => {
    await renderRoom([fileNode("m1", "screen.png", "image/png", 2048)]);
    const thumbnail = await screen.findByRole("button", { name: "View screen.png" });
    thumbnail.focus();
    fireEvent.click(thumbnail);
    fireEvent.keyDown(await screen.findByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(thumbnail).toHaveFocus());
  });
});

describe("drag and drop files into the chat room (US-179)", () => {
  const drop = (target: HTMLElement, files: File[]) => {
    const dataTransfer = { files, types: ["Files"], dropEffect: "none" };
    fireEvent.dragOver(target, { dataTransfer });
    fireEvent.drop(target, { dataTransfer });
  };
  const sizedFile = (name: string, type: string, size: number) => Object.defineProperty(new File(["x"], name, { type }), "size", { value: size });

  it("attaches a file dropped on the message box without sending it", async () => {
    await renderRoom();
    stubUpload({ status: 200, body: { attachmentId: "att-new", sha256: "abc" } });
    drop(screen.getByPlaceholderText(/message/i), [new File(["x"], "shot.png", { type: "image/png" })]);
    expect(screen.getByText(/Attached: shot\.png/)).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalledWith("message:send", expect.anything(), expect.anything());
  });

  it("uploads and sends a file dropped on the messages right away, keeping the typed text", async () => {
    await renderRoom();
    stubUpload({ status: 200, body: { attachmentId: "att-new", sha256: "abc" } });
    fireEvent.change(screen.getByPlaceholderText(/message/i), { target: { value: "draft" } });
    await act(async () => { drop(screen.getByLabelText("Messages"), [new File(["x"], "report.pdf", { type: "application/pdf" })]); });
    const sends = emit.mock.calls.filter(([event]) => event === "message:send");
    expect(sends).toHaveLength(1);
    expect(sends[0]?.[1]).toMatchObject({ type: "FILE", content: "Shared a file: report.pdf", attachmentId: "att-new" });
    expect(screen.getByPlaceholderText(/message/i)).toHaveValue("draft");
  });

  it.each([
    ["app.exe", "application/x-msdownload", 100, "This file type can't be sent in chat."],
    ["big.pdf", "application/pdf", 10 * 1024 * 1024 + 1, "Chat files must be 10 MB or smaller."],
  ])("refuses %s before uploading", async (name, type, size, reason) => {
    await renderRoom();
    stubUpload({ status: 200, body: {} });
    await act(async () => { drop(screen.getByLabelText("Messages"), [sizedFile(name, type, size)]); });
    expect(screen.getByText(reason)).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("refuses a file with no MIME type when its name is not a chat type, but still takes a .patch", async () => {
    await renderRoom();
    stubUpload({ status: 200, body: {} });
    await act(async () => { drop(screen.getByLabelText("Messages"), [new File(["x"], "app.exe", { type: "" })]); });
    expect(screen.getByText("This file type can't be sent in chat.")).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
    drop(screen.getByPlaceholderText(/message/i), [new File(["x"], "fix.patch", { type: "" })]);
    expect(screen.getByText(/Attached: fix\.patch/)).toBeInTheDocument();
  });

  it("sends only the first of several files dropped on the messages and keeps the warning", async () => {
    await renderRoom();
    stubUpload({ status: 200, body: { attachmentId: "att-new", sha256: "abc" } });
    await act(async () => { drop(screen.getByLabelText("Messages"), [new File(["x"], "a.pdf", { type: "application/pdf" }), new File(["x"], "b.pdf", { type: "application/pdf" })]); });
    const sends = emit.mock.calls.filter(([event]) => event === "message:send");
    expect(sends).toHaveLength(1);
    expect(sends[0]?.[1]).toMatchObject({ content: "Shared a file: a.pdf" });
    expect(screen.getByText("Only one file can be sent at a time.")).toBeInTheDocument();
  });

  it("takes only the first of several dropped files and says so", async () => {
    await renderRoom();
    drop(screen.getByPlaceholderText(/message/i), [new File(["x"], "a.png", { type: "image/png" }), new File(["x"], "b.png", { type: "image/png" })]);
    expect(screen.getByText(/Attached: a\.png/)).toBeInTheDocument();
    expect(screen.getByText("Only one file can be sent at a time.")).toBeInTheDocument();
  });

  it("ignores drops in a read-only room", async () => {
    request.mockResolvedValue({ messages: { edges: [], pageInfo: { hasNextPage: false, startCursor: null } } });
    await act(async () => { render(<ChatRoom issueId="issue" conversationId="conv" readOnly />); });
    await act(async () => { listeners.connect?.(); });
    stubUpload({ status: 200, body: {} });
    await act(async () => { drop(screen.getByLabelText("Messages"), [new File(["x"], "report.pdf", { type: "application/pdf" })]); });
    expect(fetch).not.toHaveBeenCalled();
  });
});
