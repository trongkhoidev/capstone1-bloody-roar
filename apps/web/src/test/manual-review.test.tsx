import { describe, expect, it, vi, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { DeliveriesPanel } from "../components/issues/deliveries-panel";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("../lib/graphql-client", async (original) => ({ ...await original<object>(), graphqlRequest: request }));

const submission = { id: "s1", status: "SUBMITTED", onChain: true, deliveryHash: "0xabc", submittedAt: "2026-12-08T00:00:00.000Z", developer: { walletAddress: "0x1" } };
const review = { isWorking: false, reviewDeadline: null, releaseReason: null, notes: "", onNotesChange: () => undefined, onRequestChanges: () => undefined, onRelease: () => undefined };
const patch = { name: "fix.patch", size: 900, sha256: "ab".repeat(32), url: "/api/uploads?key=fix.patch" };
const panel = (props: { requiresTests?: boolean; files?: typeof patch[]; withReview?: boolean }) => render(
  <DeliveriesPanel issueId="i1" submissions={[{ ...submission, files: props.files ?? [] }]} requiresTests={props.requiresTests ?? false} newVersion={false} onOpenNewVersion={() => undefined} review={props.withReview === false ? null : review} />,
);
const answer = (source: { framework: string | null; downloadUrl: string | null } | null) => request.mockImplementation(async (query: string) => {
  if (query.includes("testCases")) return { testCases: [
    { id: "c1", title: "Result table fits a 375px screen", bddThen: "no horizontal scroll", isApproved: true },
    { id: "c2", title: "API error shows a retry button", bddThen: null, isApproved: true },
    { id: "c3", title: "Draft idea", bddThen: null, isApproved: false },
  ] };
  if (query.includes("issueSource")) return { issueSource: source };
  return {};
});

afterEach(() => { cleanup(); request.mockReset(); });

describe("manual review checklist", () => {
  it("lists the approved criteria next to Release and counts the ticked ones", async () => {
    answer(null);
    panel({});
    const list = await screen.findByRole("group", { name: "Acceptance criteria checklist" });
    expect(list.textContent).toContain("0 of 2 checked");
    expect(screen.queryByText("Draft idea")).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: /Result table fits a 375px screen/ }));
    expect(list.textContent).toContain("1 of 2 checked");
    expect(screen.getByRole("button", { name: "Release" })).toHaveProperty("disabled", false);
  });

  it("stays out of bounties with automated checks and out of read-only views", async () => {
    answer(null);
    const first = panel({ requiresTests: true });
    expect(screen.queryByRole("group", { name: "Acceptance criteria checklist" })).toBeNull();
    first.unmount();
    panel({ withReview: false });
    expect(screen.queryByRole("group", { name: "Acceptance criteria checklist" })).toBeNull();
  });
});

describe("how to try a delivered patch", () => {
  it("shows the apply steps and the Vitest command with the source snapshot link", async () => {
    answer({ framework: "VITEST", downloadUrl: "/api/source-snapshots/snap1" });
    panel({ files: [patch], withReview: false });
    const help = await screen.findByRole("group", { name: "How to try this patch" });
    expect(help.textContent).toContain("git apply --check fix.patch");
    expect(help.textContent).toContain("git apply fix.patch");
    expect(help.textContent).toContain("npx vitest run");
    expect(screen.getByRole("link", { name: "Download source snapshot" }).getAttribute("href")).toBe("/api/source-snapshots/snap1");
  });

  it("uses pytest for Python sources and stays hidden when no patch was delivered", async () => {
    answer({ framework: "PYTEST", downloadUrl: "/api/source-snapshots/snap2" });
    const first = panel({ files: [patch], withReview: false });
    expect((await screen.findByRole("group", { name: "How to try this patch" })).textContent).toContain("python -m pytest");
    first.unmount();
    panel({ files: [{ ...patch, name: "report.pdf" }], withReview: false });
    expect(screen.queryByRole("group", { name: "How to try this patch" })).toBeNull();
  });
});
