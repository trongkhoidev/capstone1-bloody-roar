import React from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChatRoom } from "../components/chat/chat-room";
import { GraphQLRequestError } from "../lib/graphql-client";

const { request, session } = vi.hoisted(() => ({
  request: vi.fn(),
  session: { user: { id: "dev", role: "DEVELOPER" } },
}));
vi.mock("../lib/graphql-client", async (original) => ({ ...await original<object>(), graphqlRequest: request }));
vi.mock("../lib/store/use-auth-store", () => ({ useAuthStore: (selector: (state: typeof session) => unknown) => selector(session) }));
vi.mock("socket.io-client", () => ({ io: () => ({ connected: true, emit: vi.fn(), on: vi.fn(), disconnect: vi.fn() }) }));

const fileNode = (id: string, senderId: string, fileName: string) => ({
  id, content: `Shared a file: ${fileName}`, type: "FILE", wasModified: false, conversationId: "conv", issueId: "issue", senderId, replyToId: null, createdAt: "2026-12-05T10:00:00Z",
  sender: { name: senderId, avatar: null }, attachments: [{ id: `att-${id}`, fileName, fileUrl: `https://files/${fileName}`, fileSize: 10, fileMime: "text/plain" }],
});
const history = { messages: { edges: [fileNode("m1", "client", "theirs.txt"), fileNode("m2", "dev", "mine.txt")].map((node) => ({ cursor: node.id, node })), pageInfo: { hasNextPage: false, startCursor: null } } };

afterEach(() => { cleanup(); request.mockReset(); });

async function renderRoom(report: () => Promise<unknown>) {
  request.mockImplementation(async (query: string) => query.includes("TaskMessages") ? history : query.includes("reportAttachment") ? report() : {});
  await act(async () => { render(<ChatRoom issueId="issue" conversationId="conv" />); });
  return (await screen.findByText("theirs.txt")).closest("article") as HTMLElement;
}

async function submitReport(row: HTMLElement) {
  fireEvent.click(within(row).getByRole("button", { name: "Report" }));
  fireEvent.change(within(row).getByLabelText("Report reason"), { target: { value: "MALWARE" } });
  await act(async () => { fireEvent.click(within(row).getByRole("button", { name: "Confirm report" })); });
}

describe("chat file report (US-97)", () => {
  it("offers Report only on files someone else shared and sends the chosen reason", async () => {
    const row = await renderRoom(async () => ({ reportAttachment: true }));
    expect(screen.getByText("mine.txt").closest("article")).not.toHaveTextContent("Report");
    await submitReport(row);
    expect(request).toHaveBeenCalledWith(expect.stringContaining("reportAttachment"), { attachmentId: "att-m1", reason: "MALWARE" });
    expect(within(row).getByText("Reported")).toBeInTheDocument();
  });

  it("shows Already reported when the server answers CONFLICT", async () => {
    const row = await renderRoom(async () => { throw new GraphQLRequestError({ message: "dup", extensions: { code: "CONFLICT" } }); });
    await submitReport(row);
    expect(within(row).getByText("Already reported")).toBeInTheDocument();
  });
});
