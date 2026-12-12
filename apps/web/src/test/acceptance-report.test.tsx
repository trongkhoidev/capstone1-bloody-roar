import React from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AcceptanceReport } from "../components/issues/acceptance-report";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("../lib/graphql-client", async (original) => ({ ...await original<object>(), graphqlRequest: request }));

const lint = { tool: "ruff", version: "ruff 0.9.10", findings: [
  { file: "src/a.py", line: 3, rule: "F401", message: "`os` imported but unused", severity: "warning" },
  { file: "src/b.py", line: 9, rule: "E902", message: "broken", severity: "error" },
] };
const review = (over: Record<string, unknown>) => ({ id: "r", submissionId: "s", patchSha256: "p", status: "DONE", lint: JSON.stringify(lint), flags: JSON.stringify(["FORCED_EXIT"]), ai: null, aiModel: null, error: null, createdAt: "2026-12-12T00:00:00Z", finishedAt: null, ...over });

async function show(value: unknown) {
  request.mockResolvedValue({ submissionReview: value });
  await act(async () => { render(<AcceptanceReport submissionId="s" />); });
}

beforeEach(() => { request.mockReset(); });
afterEach(() => { cleanup(); });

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
      expect(screen.getByLabelText("Acceptance report")).toBeInTheDocument();
      await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
      expect(screen.queryByLabelText("Acceptance report")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows the client report when the worker recovers it after the initial request", async () => {
    vi.useFakeTimers();
    try {
      request.mockResolvedValueOnce({ submissionReview: null }).mockResolvedValueOnce({ submissionReview: review({}) });
      await act(async () => { render(<AcceptanceReport submissionId="s" />); });
      expect(screen.queryByLabelText("Acceptance report")).toBeNull();
      await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
      expect(screen.getByLabelText("Acceptance report")).toBeInTheDocument();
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
      expect(screen.queryByLabelText("Acceptance report")).toBeNull();
      const requests = request.mock.calls.length;
      expect(requests).toBeGreaterThan(1);
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      expect(request).toHaveBeenCalledTimes(requests);
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows each criterion verdict with evidence, risks, summary and the model", async () => {
    const ai = { criteria: [
      { id: "tc-1", verdict: "met", evidence: [{ file: "src/fee.ts", line: 12, note: "fee uses 2.5 percent" }] },
      { id: "tc-2", verdict: "not_met", evidence: [] },
      { id: "tc-3", verdict: "unclear", evidence: [] },
    ], risks: [{ severity: "high", note: "no rounding" }], summary: "Mostly right" };
    await show(review({ ai: JSON.stringify(ai), aiModel: "review-model", patchUrl: "/api/uploads?key=delivery.patch" }));
    expect(screen.getByText("tc-1")).toBeInTheDocument();
    expect(screen.getByText("Met")).toBeInTheDocument();
    expect(screen.getByText("Not met")).toBeInTheDocument();
    expect(screen.getByText("Unclear")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "src/fee.ts:12" })).toHaveAttribute("href", "/api/uploads?key=delivery.patch");
    expect(screen.getByText("fee uses 2.5 percent")).toBeInTheDocument();
    expect(screen.getByText("no rounding")).toBeInTheDocument();
    expect(screen.getByText("Mostly right")).toBeInTheDocument();
    expect(screen.getByText(/review-model/)).toBeInTheDocument();
    expect(screen.queryByText("AI review unavailable")).toBeNull();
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
});
