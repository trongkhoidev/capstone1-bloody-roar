import { describe, expect, it, vi, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { DeliveriesPanel } from "../components/issues/deliveries-panel";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("../lib/graphql-client", async (original) => ({ ...await original<object>(), graphqlRequest: request }));

const submission = { id: "s1", status: "SUBMITTED", onChain: true, deliveryHash: "0xabc", submittedAt: "2026-12-08T00:00:00.000Z", developer: { walletAddress: "0x1" } };
const toggled = vi.fn();
const review = { isWorking: false, reviewDeadline: null, releaseReason: null, notes: "", onNotesChange: () => undefined, onRequestChanges: () => undefined, onRelease: () => undefined, checked: () => new Set(["c2"]), onToggleCheck: toggled };
const patch = { name: "fix.patch", size: 900, sha256: "ab".repeat(32), url: "/api/uploads?key=fix.patch" };
const panel = (props: { requiresTests?: boolean; files?: typeof patch[]; withReview?: boolean }) => render(
  <DeliveriesPanel issueId="i1" submissions={[{ ...submission, files: props.files ?? [] }]} requiresTests={props.requiresTests ?? false} newVersion={false} onOpenNewVersion={() => undefined} review={props.withReview === false ? null : review} />,
);
const answer = (source: { framework: string | null; downloadUrl: string | null } | null) => request.mockImplementation(async (query: string) => {
  if (query.includes("testCases")) return { testCases: [
    { id: "c1", title: "Result table fits a 375px screen", given: "the results page", when: "the screen is 375px wide", bddThen: "no horizontal scroll", isApproved: true },
    { id: "c2", title: "API error shows a retry button", bddThen: null, isApproved: true },
    { id: "c3", title: "Draft idea", bddThen: null, isApproved: false },
  ] };
  if (query.includes("issueSource")) return { issueSource: source };
  if (query.includes("testRuns")) return { testRuns: [] };
  if (query.includes("submissionReview")) return { submissionReview: null };
  return {};
});

afterEach(() => { cleanup(); request.mockReset(); toggled.mockReset(); });

describe("manual review checklist", () => {
  it("lists the approved criteria next to Release and counts the ticked ones", async () => {
    answer(null);
    panel({});
    const list = await screen.findByRole("group", { name: "Acceptance criteria checklist" });
    expect(list.textContent).toContain("1 of 2 checked");
    expect(screen.queryByText("Draft idea")).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: /Result table fits a 375px screen/ }));
    expect(toggled).toHaveBeenCalledWith(expect.objectContaining({ id: "s1" }), "c1");
    expect(list.textContent).toContain("Given the results page");
    expect(list.textContent).toContain("When the screen is 375px wide");
    expect(list.textContent).toContain("Then no horizontal scroll");
    expect(list.textContent).toContain("All approved criteria must be checked before confirming payment.");
    expect(screen.getByRole("button", { name: "Release" })).toHaveProperty("disabled", false);
  });

  it("says when the criteria could not be loaded and retries", async () => {
    request.mockRejectedValueOnce(new Error("down"));
    answer(null);
    panel({});
    expect(await screen.findByText("Could not load the criteria.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect((await screen.findByRole("group", { name: "Acceptance criteria checklist" })).textContent).toContain("1 of 2 checked");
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
  it("loads the source only when opened and gives safe apply steps without run commands", async () => {
    answer({ framework: "VITEST", downloadUrl: "/api/source-snapshots/snap1" });
    panel({ files: [patch], withReview: false });
    expect(request).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "How to apply this patch" }));
    const help = screen.getByRole("dialog");
    expect((await screen.findByRole("link", { name: "Download source snapshot" })).getAttribute("href")).toBe("/api/source-snapshots/snap1");
    expect(help.textContent).toContain("git apply --check -- fix.patch");
    expect(help.textContent).toContain("git apply -- fix.patch");
    expect(help.textContent).not.toContain("git commit");
    expect(help.textContent).toContain("This bounty has no automated checks.");
    expect(help.textContent).toContain("throwaway virtual machine or container");
    expect(help.textContent).toContain("new folder");
    expect(help.textContent).not.toContain("npx vitest run");
    expect(help.textContent).not.toContain("git checkout .");
  });

  it("keeps a dash-led file name from being read as a git option and names the sandbox only when checks exist", async () => {
    answer({ framework: "VITEST", downloadUrl: null });
    panel({ files: [{ ...patch, name: "-fix.patch" }], withReview: false, requiresTests: true });
    fireEvent.click(screen.getByRole("button", { name: "How to apply this patch" }));
    const help = screen.getByRole("dialog");
    await screen.findByText(/Use the original bounty source/);
    expect(help.textContent).toContain("git apply --check -- -fix.patch");
    expect(help.textContent).toContain("Automated checks for this bounty run in the platform sandbox.");
    expect(help.textContent).not.toContain("no automated checks");
  });

  it("shows loading and lets the client retry a failed snapshot request", async () => {
    answer({ framework: null, downloadUrl: "/api/source-snapshots/snap1" });
    request.mockRejectedValueOnce(new Error("offline"));
    panel({ files: [patch], withReview: false });
    fireEvent.click(screen.getByRole("button", { name: "How to apply this patch" }));
    expect(screen.getByRole("status")).toHaveTextContent("Loading source snapshot");
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the source snapshot");
    expect(screen.queryByText(/Use the original bounty source/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("link", { name: "Download source snapshot" })).toHaveAttribute("href", "/api/source-snapshots/snap1");
  });

  it("stays hidden when no patch was delivered", () => {
    answer(null);
    panel({ files: [{ ...patch, name: "report.pdf" }], withReview: false });
    expect(screen.queryByRole("button", { name: "How to apply this patch" })).toBeNull();
  });
});
