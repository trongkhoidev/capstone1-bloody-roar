import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChatRoom } from "../components/chat/chat-room";

type Handler = (...args: unknown[]) => void;
const { request, session, handlers, emit } = vi.hoisted(() => ({
  request: vi.fn(),
  session: { user: { id: "client", role: "CLIENT" } },
  handlers: new Map<string, Handler>(),
  emit: vi.fn((_event: string, _arg: unknown, callback?: () => void) => callback?.()),
}));
vi.mock("../lib/graphql-client", async (original) => ({ ...await original<object>(), graphqlRequest: request }));
vi.mock("../lib/store/use-auth-store", () => ({ useAuthStore: (selector: (state: typeof session) => unknown) => selector(session) }));
vi.mock("socket.io-client", () => ({ io: () => ({ connected: true, emit, on: (event: string, handler: Handler) => handlers.set(event, handler), disconnect: vi.fn() }) }));

const emptyPage = { messages: { edges: [], pageInfo: { hasNextPage: false, startCursor: null } } };
const context = {
  issue: { clientId: "client", status: "IN_PROGRESS", deliveryDeadline: "2026-12-15T10:00:00Z" },
  testCases: [{ title: "Duplicate retries are ignored", isApproved: true }, { title: "Draft case", isApproved: false }],
};

async function open(props: Partial<React.ComponentProps<typeof ChatRoom>> = {}) {
  request.mockImplementation(async (query: string) => query.includes("TaskMessages") ? emptyPage : query.includes("ChatContext") ? context : {});
  await act(async () => { render(<ChatRoom issueId="issue" conversationId="conv" kind="ISSUE_WORK" {...props} />); });
  await act(async () => { handlers.get("connect")?.(); });
}

afterEach(() => { cleanup(); handlers.clear(); request.mockReset(); emit.mockClear(); session.user.id = "client"; });

describe("chat room context and prompts (US-172)", () => {
  it("names the work room and shows status, delivery deadline and approved criteria", async () => {
    await open();
    expect(screen.getByText(/Work room/)).toBeInTheDocument();
    expect(screen.queryByText(/private workroom/)).toBeNull();
    expect(await screen.findByText("In progress")).toBeInTheDocument();
    expect(screen.getByText(/Due/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /1 criterion/ })).toHaveAttribute("href", "/issues/issue");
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

  it("shows the developer prompts to the developer", async () => {
    session.user.id = "dev";
    await open();
    expect(await screen.findByRole("button", { name: "I am blocked on:" })).toBeInTheDocument();
  });

  it("shows no prompts in a read-only room", async () => {
    await open({ readOnly: true });
    await screen.findByText("In progress");
    expect(screen.queryByRole("group", { name: "Suggested questions" })).toBeNull();
  });
});
