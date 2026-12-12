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

  it("renders nothing when there is no report", async () => {
    await show(null);
    expect(screen.queryByLabelText("Acceptance report")).toBeNull();
  });
});
