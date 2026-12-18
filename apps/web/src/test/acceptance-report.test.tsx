import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AcceptanceReport } from "../components/issues/acceptance-report";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("../lib/graphql-client", async (original) => ({ ...await original<object>(), graphqlRequest: request }));

const lint = { tool: "ruff", version: "ruff 0.9.10", findings: [
  { file: "src/a.py", line: 3, rule: "F401", message: "`os` imported but unused", severity: "warning" },
  { file: "src/b.py", line: 9, rule: "E902", message: "broken", severity: "error" },
] };
const review = (over: Record<string, unknown>) => ({ id: "r", submissionId: "s", patchSha256: "p", status: "DONE", lint: JSON.stringify(lint), flags: JSON.stringify(["FORCED_EXIT"]), ai: null, aiModel: null, error: null, createdAt: "2026-12-12T00:00:00Z", finishedAt: null, ...over });
const patchUrl = "/api/uploads?key=delivery.patch";
const markup = "<strong>literal fee implementation</strong>";
const evidenceReview = (file = "src/fee.ts", line: number | null = 12) => review({ patchUrl, ai: JSON.stringify({
  criteria: [{ id: "tc-1", verdict: "met", evidence: [{ file, line: line ?? undefined, note: "Fee evidence" }] }], risks: [], summary: "Mostly right",
}) });
const patch = `diff --git a/src/other.ts b/src/other.ts
--- a/src/other.ts
+++ b/src/other.ts
@@ -12 +12 @@
-old other
+wrong file
diff --git a/src/old-fee.ts b/src/fee.ts
--- a/src/old-fee.ts
+++ b/src/fee.ts
@@ -1 +1 @@
-old first hunk
+wrong hunk
@@ -20,4 +10,4 @@
 surrounding line
-old fee
 preceding line
+${markup}
 following line
`;

async function show(value: unknown) {
  request.mockResolvedValue({ submissionReview: value });
  await act(async () => { render(<AcceptanceReport submissionId="s" />); });
}

beforeEach(() => { request.mockReset(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("AcceptanceReport", () => {
  it("says the report is queued", async () => {
    await show(review({ status: "QUEUED", lint: null, flags: null }));
    expect(screen.getByText("Report is being prepared")).toBeInTheDocument();
  });

  it("shows lint counts, flags, the advisory note and AI unavailable when done", async () => {
    await show(review({}));
    expect(screen.getByText("1 error, 1 warning")).toBeInTheDocument();
    expect(screen.getByText("`os` imported but unused")).toBeInTheDocument();
    expect(screen.getByText("Forces the process to exit")).toBeInTheDocument();
    expect(screen.getByText("AI review unavailable")).toBeInTheDocument();
    expect(screen.getByText(/advisory only/i)).toBeInTheDocument();
  });

  it("states a clean report", async () => {
    await show(review({ lint: JSON.stringify({ ...lint, findings: [] }), flags: JSON.stringify([]) }));
    expect(screen.getByText("No lint findings on the lines you added")).toBeInTheDocument();
  });

  it("says the report could not be made, without blocking anything", async () => {
    await show(review({ status: "FAILED", lint: null, flags: null, error: "Lint timed out" }));
    expect(screen.getByText("The report could not be made")).toBeInTheDocument();
    expect(screen.getByText(/does not affect your tests or the submission/i)).toBeInTheDocument();
  });

  it("follows a draft after its report finishes", async () => {
    vi.useFakeTimers();
    try {
      request.mockResolvedValueOnce({ submissionReview: review({}) }).mockResolvedValueOnce({ submissionReview: null });
      await act(async () => { render(<AcceptanceReport submissionId="s" followDraft />); });
      expect(screen.getByLabelText("AI review")).toBeInTheDocument();
      await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
      expect(screen.queryByLabelText("AI review")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows the client report when the worker recovers it after the initial request", async () => {
    vi.useFakeTimers();
    try {
      request.mockResolvedValueOnce({ submissionReview: null }).mockResolvedValueOnce({ submissionReview: review({}) });
      await act(async () => { render(<AcceptanceReport submissionId="s" />); });
      expect(screen.queryByLabelText("AI review")).toBeNull();
      await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
      expect(screen.getByLabelText("AI review")).toBeInTheDocument();
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      expect(request).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops polling the client when the report stays unavailable", async () => {
    vi.useFakeTimers();
    try {
      await show(null);
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      expect(screen.queryByLabelText("AI review")).toBeNull();
      const requests = request.mock.calls.length;
      expect(requests).toBeGreaterThan(1);
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      expect(request).toHaveBeenCalledTimes(requests);
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows criterion verdicts, evidence, risks and summary without the model name", async () => {
    const ai = { criteria: [
      { id: "tc-1", verdict: "met", evidence: [{ file: "src/fee.ts", line: 12, note: "fee uses 2.5 percent" }] },
      { id: "tc-2", verdict: "not_met", evidence: [] },
      { id: "tc-3", verdict: "unclear", evidence: [] },
    ], risks: [{ severity: "high", note: "no rounding" }], summary: "Mostly right" };
    await show(review({ ai: JSON.stringify(ai), aiModel: "review-model", patchUrl: "/api/uploads?key=delivery.patch" }));
    expect(screen.getByText("tc-1")).toHaveClass("mono");
    expect(screen.getByText("Met")).toBeInTheDocument();
    expect(screen.getByText("Not met")).toBeInTheDocument();
    expect(screen.getByText("Unclear")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "src/fee.ts:12" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Download submitted patch" })).toHaveAttribute("href", patchUrl);
    expect(screen.getByText("fee uses 2.5 percent")).toBeInTheDocument();
    expect(screen.getByText("no rounding")).toBeInTheDocument();
    expect(screen.getByText("Mostly right")).toBeInTheDocument();
    expect(screen.queryByText(/review-model/)).toBeNull();
    expect(screen.queryByText("AI review unavailable")).toBeNull();
  });

  it("leads with the verdict count and summary, lists failed criteria first and names each criterion", async () => {
    const ai = { criteria: [
      { id: "AC-1", verdict: "met", evidence: [{ file: "sum.ts", line: 1, note: "returns 5" }] },
      { id: "AC-2", verdict: "not_met", evidence: [{ file: "sum.ts", line: 1, note: "returns 5, expected -5" }] },
      { id: "gone", verdict: "unclear", evidence: [] },
    ], risks: [{ severity: "high", note: "flips the sign" }], summary: "Fails AC-2" };
    const criteria = [{ id: "AC-1", label: "AC-1", text: "sum(2, 3) returns 5" }, { id: "AC-2", label: "AC-2", text: "sum(-2, -3) returns -5" }];
    await show(review({ ai: JSON.stringify(ai), criteria: JSON.stringify(criteria), aiModel: "deepseek-v4-pro" }));

    expect(screen.getByText("1 of 3 acceptance criteria not met, 1 unclear")).toBeInTheDocument();
    const rows = screen.getAllByRole("listitem").filter((item) => item.dataset.verdict);
    expect(rows.map((row) => row.dataset.verdict)).toEqual(["not_met", "unclear", "met"]);
    expect(rows[0]).toHaveTextContent("sum(-2, -3) returns -5");
    expect(screen.getByText("AC-2")).toHaveClass("mono");
    expect(rows[1]).toHaveTextContent("gone");
    expect(rows[2]).toHaveTextContent("sum(2, 3) returns 5");
    const summary = screen.getByText("Fails AC-2");
    expect(summary.compareDocumentPosition(rows[0]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText("High")).toBeInTheDocument();
    expect(screen.getByText("flips the sign")).toBeInTheDocument();
  });

  it("gives a descriptive test title its own line above the criterion", async () => {
    const label = "Verify that entering two negative numbers correctly returns their negative sum without any extra rounding";
    const ai = { criteria: [{ id: "tc-1", verdict: "met", evidence: [] }], risks: [], summary: "OK" };
    await show(review({ ai: JSON.stringify(ai), criteria: JSON.stringify([{ id: "tc-1", label, text: "Return the sum." }]) }));
    expect(screen.getByText(label)).toHaveClass("block");
    expect(screen.getByText(label)).not.toHaveClass("mono");
  });

  it("states when every criterion is met", async () => {
    const ai = { criteria: [{ id: "AC-1", verdict: "met", evidence: [] }], risks: [], summary: "Looks right" };
    await show(review({ ai: JSON.stringify(ai), criteria: JSON.stringify([{ id: "AC-1", label: "AC-1", text: "sum(2, 3) returns 5" }]) }));
    expect(screen.getByText("The acceptance criterion is met")).toBeInTheDocument();
  });

  it("shows no verdict headline without criteria and labels medium and low risks", async () => {
    const ai = { criteria: [], risks: [{ severity: "medium", note: "slow path" }, { severity: "low", note: "naming" }], summary: "Nothing to judge" };
    await show(review({ ai: JSON.stringify(ai), criteria: JSON.stringify([]) }));
    expect(screen.getByText("Nothing to judge")).toBeInTheDocument();
    expect(screen.queryByText(/acceptance criteri/)).toBeNull();
    expect(screen.getByText("Medium")).toBeInTheDocument();
    expect(screen.getByText("Low")).toBeInTheDocument();
  });

  it("opens the cited new-side line inline in the correct file and hunk", async () => {
    const fetchPatch = vi.fn().mockResolvedValue(new Response(patch));
    vi.stubGlobal("fetch", fetchPatch);
    await show(evidenceReview());

    expect(fetchPatch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "src/fee.ts:12" }));
    const snippet = await screen.findByLabelText("Patch evidence for src/fee.ts:12");
    expect(fetchPatch).toHaveBeenCalledWith(patchUrl, expect.objectContaining({ credentials: "same-origin" }));
    expect(snippet).toHaveTextContent("preceding line");
    expect(snippet).toHaveTextContent("following line");
    expect(snippet).not.toHaveTextContent(/wrong file|wrong hunk/);
    expect(snippet.querySelector("mark")).toHaveTextContent(markup);
    expect(snippet.querySelector("strong")).toBeNull();
  });

  it("keeps the hunk open across a blank context line", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(patch.replace(" surrounding line\n", "\n"))));
    await show(evidenceReview());
    fireEvent.click(screen.getByRole("button", { name: "src/fee.ts:12" }));
    const snippet = await screen.findByLabelText("Patch evidence for src/fee.ts:12");
    expect(snippet.querySelector("mark")).toHaveTextContent(markup);
  });

  it.each([
    ["an absent patch", 12, null, "No submitted patch is available for this evidence."],
    ["a missing line number", null, patchUrl, "This evidence has no line number."],
  ])("explains %s without fetching", async (_case, line, url, message) => {
    const fetchPatch = vi.fn();
    vi.stubGlobal("fetch", fetchPatch);
    await show({ ...evidenceReview("src/fee.ts", line), patchUrl: url });
    const location = line ? `src/fee.ts:${line}` : "src/fee.ts";
    fireEvent.click(screen.getByRole("button", { name: location }));
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(fetchPatch).not.toHaveBeenCalled();
    const download = screen.queryByRole("link", { name: "Download submitted patch" });
    if (url) expect(download).toHaveAttribute("href", url);
    else expect(download).toBeNull();
  });

  it.each([
    ["an old-side path", "src/old-fee.ts", 12, 200, "Could not locate this line in the submitted patch."],
    ["a line outside the hunks", "src/fee.ts", 20, 200, "Could not locate this line in the submitted patch."],
    ["an unauthorized download", "src/fee.ts", 12, 403, "Could not load the submitted patch."],
  ])("explains %s and still offers the download", async (_case, file, line, status, message) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(patch, { status })));
    await show(evidenceReview(file, line));
    fireEvent.click(screen.getByRole("button", { name: `${file}:${line}` }));
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.queryByLabelText(/Patch evidence for/)).toBeNull();
    expect(screen.getByRole("link", { name: "Download submitted patch" })).toHaveAttribute("href", patchUrl);
  });

  it("discards an in-flight preview when the selected submission changes", async () => {
    const nextUrl = "/api/uploads?key=next.patch";
    let finishOld!: (value: Response) => void;
    const fetchPatch = vi.fn().mockImplementationOnce(() => new Promise<Response>((resolve) => { finishOld = resolve; }))
      .mockResolvedValueOnce(new Response(patch.replace(markup, "current patch line")));
    vi.stubGlobal("fetch", fetchPatch);
    request.mockResolvedValueOnce({ submissionReview: evidenceReview() })
      .mockResolvedValueOnce({ submissionReview: { ...evidenceReview(), patchUrl: nextUrl } });
    const { rerender } = render(<AcceptanceReport submissionId="s" />);

    fireEvent.click(await screen.findByRole("button", { name: "src/fee.ts:12" }));
    expect(screen.getByRole("status")).toHaveTextContent("Loading patch evidence");
    const oldSignal = fetchPatch.mock.calls[0]?.[1].signal;
    await act(async () => { rerender(<AcceptanceReport submissionId="next" />); });
    expect(oldSignal.aborted).toBe(true);
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByRole("link", { name: "Download submitted patch" })).toHaveAttribute("href", nextUrl);

    fireEvent.click(screen.getByRole("button", { name: "src/fee.ts:12" }));
    const snippet = await screen.findByLabelText("Patch evidence for src/fee.ts:12");
    await act(async () => { finishOld(new Response(patch)); });
    expect(snippet.querySelector("mark")).toHaveTextContent("current patch line");
    expect(screen.queryByText(markup)).toBeNull();
  });

  it("keeps the advisory card visible when report JSON is malformed", async () => {
    await show(review({ ai: "{", lint: "{", flags: '[null, {"bad":true}]' }));
    expect(screen.getByText("AI review unavailable")).toBeInTheDocument();
    expect(screen.getByText("Lint unavailable")).toBeInTheDocument();
    expect(screen.queryByText("Flags")).toBeNull();
    expect(screen.getByText(/advisory only/i)).toBeInTheDocument();
  });

  it("treats malformed AI data as unavailable", async () => {
    await show(review({ ai: "{\"nope\":1}" }));
    expect(screen.getByText("AI review unavailable")).toBeInTheDocument();
  });

  it("shows a code quality card per area beyond the tests, problems first, with the suggested path", async () => {
    const ai = { criteria: [{ id: "AC-1", verdict: "met", evidence: [] }], risks: [], summary: "Works", quality: [
      { area: "conventions", verdict: "good", note: "Matches camelCase", evidence: [] },
      { area: "scope", verdict: "problems", note: "New helper belongs in src/utils/money.ts", evidence: [{ file: "src/fee.ts", line: 3, note: "helper added here" }] },
      { area: "review", verdict: "concerns", note: "No guard for negative amounts", evidence: [] },
      { area: "security", verdict: "good", note: "No secrets", evidence: [] },
      { area: "tests", verdict: "concerns", note: "No test for 0 points", evidence: [] },
    ] };
    await show(review({ ai: JSON.stringify(ai), criteria: JSON.stringify([{ id: "AC-1", label: "AC-1", text: "fee is 2.5%" }]) }));
    expect(screen.getByRole("heading", { name: "Code quality" })).toBeInTheDocument();
    const cards = screen.getAllByRole("listitem").filter((item) => item.dataset.area);
    expect(cards.map((card) => card.dataset.area)).toEqual(["scope", "review", "tests", "conventions", "security"]);
    expect(cards[0]).toHaveTextContent("Scope and paths");
    expect(cards[0]).toHaveTextContent("Problems");
    expect(cards[0]).toHaveTextContent("New helper belongs in src/utils/money.ts");
    expect(cards[0]!.querySelector("details")).toHaveAttribute("open");
    expect(cards[1]).toHaveTextContent("Concerns");
    expect(cards[4]).toHaveTextContent("Security");
    expect(cards[2]).toHaveTextContent("Tests");
  });

  it("still renders a report with the older combined tests and security area", async () => {
    const ai = { criteria: [], risks: [], summary: "Old", quality: [{ area: "tests_security", verdict: "good", note: "No secrets", evidence: [] }] };
    await show(review({ ai: JSON.stringify(ai) }));
    expect(screen.getAllByRole("listitem").find((item) => item.dataset.area === "tests_security")).toHaveTextContent("Tests and security");
  });

  it("names the lint tool that checked the added lines", async () => {
    await show(review({ lint: JSON.stringify({ tool: "eslint", version: "eslint 9.39.1", findings: [] }), flags: JSON.stringify([]) }));
    expect(screen.getByText("Checked with eslint 9.39.1")).toHaveClass("text-[13px]");
  });

  it("renders an older report without a quality section", async () => {
    await show(review({ ai: JSON.stringify({ criteria: [], risks: [], summary: "Old report" }) }));
    expect(screen.getByText("Old report")).toBeInTheDocument();
    expect(screen.getByText("This review has no code quality assessment.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Code quality" })).toBeNull();
  });
});
