import React from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChatRoom } from "../components/chat/chat-room";
import { AdminView } from "../components/admin/admin-view";
import { GraphQLRequestError } from "../lib/graphql-client";

const { request, session, listeners, nav } = vi.hoisted(() => ({
  nav: { params: new URLSearchParams("tab=reports") },
  request: vi.fn(),
  session: { user: { id: "dev", role: "DEVELOPER" }, status: "authenticated" },
  listeners: {} as Record<string, (payload: unknown) => void>,
}));
vi.mock("../lib/graphql-client", async (original) => ({ ...await original<object>(), graphqlRequest: request }));
vi.mock("../lib/store/use-auth-store", () => ({ useAuthStore: (selector: (state: typeof session) => unknown) => selector(session) }));
vi.mock("next/navigation", () => ({ useSearchParams: () => nav.params, usePathname: () => "/admin" }));
vi.mock("socket.io-client", () => ({ io: () => ({ connected: true, emit: vi.fn(), on: (event: string, handler: (payload: unknown) => void) => { listeners[event] = handler; }, disconnect: vi.fn() }) }));

const fileNode = (id: string, senderId: string, fileName: string) => ({
  id, content: `Shared a file: ${fileName}`, type: "FILE", wasModified: false, conversationId: "conv", issueId: "issue", senderId, replyToId: null, createdAt: "2026-12-05T10:00:00Z",
  sender: { name: senderId, avatar: null }, attachments: [{ id: `att-${id}`, fileName, fileUrl: `https://files/${fileName}`, fileSize: 10, fileMime: "text/plain" }],
});
const history = { messages: { edges: [fileNode("m1", "client", "theirs.txt"), fileNode("m2", "dev", "mine.txt")].map((node) => ({ cursor: node.id, node })), pageInfo: { hasNextPage: false, startCursor: null } } };

afterEach(() => { cleanup(); request.mockReset(); session.user.role = "DEVELOPER"; nav.params = new URLSearchParams("tab=reports"); });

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

  it("offers Report on a file that arrives live from someone else", async () => {
    await renderRoom(async () => ({ reportAttachment: true }));
    act(() => listeners["message:new"]!({ id: "m3", content: "Shared a file: live.txt", type: "FILE", senderId: "client", issueId: "issue", conversationId: "conv", wasModified: false, attachmentId: "att-m3", fileUrl: "https://files/live.txt", fileName: "live.txt", createdAt: "2026-12-05T10:05:00Z" }));
    const row = (await screen.findByText("live.txt")).closest("article") as HTMLElement;
    await submitReport(row);
    expect(request).toHaveBeenCalledWith(expect.stringContaining("reportAttachment"), { attachmentId: "att-m3", reason: "MALWARE" });
  });
});

const adminReport = (id: string) => ({ id, reason: "SPAM", status: "OPEN", createdAt: "2026-12-05T10:00:00Z", reporterName: null, reporterAddress: "0xabc", fileName: `${id}.zip`, fileMime: null, fileSize: null, issueId: null, issueTitle: null });

function renderAdmin(reports: (vars?: { after?: string }) => Promise<unknown>) {
  session.user.role = "ADMIN";
  request.mockImplementation(async (query: string, vars?: { after?: string }) => {
    if (query.includes("AdminReports")) return reports(vars);
    if (query.includes("AdminStats")) return { adminStats: { users: 0, openTasks: 0, activeTasks: 0, completedTasks: 0, openDisputes: 0, completedBounties: [] } };
    if (query.includes("AdminDisputes")) return { adminDisputes: [{ id: "d1", issueId: "task", status: "OPEN", reason: "Dispute fixture", createdAt: "2026-12-05T10:00:00Z" }] };
    if (query.includes("AdminIssues")) return { adminIssues: [] };
    if (query.includes("AdminOps")) return { indexerStatus: [], contractConfig: [], reconciliationFindings: [], stuckIntents: [] };
    return { adminUsers: [] };
  });
  render(<AdminView />);
}

describe("admin file reports (US-97)", () => {
  it("loads the next page of reports from the last report id", async () => {
    const firstPage = Array.from({ length: 50 }, (_, index) => adminReport(`r${index}`));
    renderAdmin(async (vars) => ({ adminReports: vars?.after ? [adminReport("older")] : firstPage }));
    fireEvent.click(await screen.findByRole("button", { name: "Load more" }));
    expect(await screen.findByText("older.zip")).toBeInTheDocument();
    expect(request).toHaveBeenCalledWith(expect.stringContaining("AdminReports"), { after: "r49" });
    expect(screen.queryByRole("button", { name: "Load more" })).toBeNull();
  });

  it("keeps the rest of the admin page when reports fail to load", async () => {
    nav.params = new URLSearchParams();
    renderAdmin(async () => { throw new Error("reports down"); });
    expect(await screen.findByText("Dispute fixture")).toBeInTheDocument();
  });
});
