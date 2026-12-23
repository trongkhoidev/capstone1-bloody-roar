import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CoveragePlanCard, PlanDetails, obligationOf, readPlan, type PlanView } from "../components/issues/coverage-plan";

const call = (amount: string) => ({ file: "src/fees.ts", export: "computeFee", args: [amount, '"VIP"'] });
const view = (): PlanView => ({
  id: "plan1", confirmations: {},
  plan: {
    behavior: { summary: "s", validInputs: "v", preconditions: "p", observable: "o" },
    impact: { level: "high", reasons: ["Fees are money."], affected: [], evidence: [], confidence: "medium" },
    obligations: [{ id: "O-1", text: "VIP never pays the minimum", priority: "high", technique: "decision_table" }],
    candidates: [
      { id: "SC-2", obligation: "O-1", partition: "p", kind: "bug", target: call("5000"), condition: "c", observable: "o", expected: "50", expectedSource: { type: "rule", quote: "q", appliesWhen: "w" }, hypothesis: "h", reason: "r", technique: "decision_table" },
      { id: "SC-3", obligation: "O-1", partition: "p3", kind: "bug", target: call("0"), condition: "c", observable: "o", expectedSource: { type: "open", question: "What is the fee for zero?", readings: [{ expected: "0", because: "nothing to charge" }, { expected: "50", because: "minimum applies" }] }, hypothesis: "h3", reason: "r", technique: "boundary" },
    ],
    faults: [], gaps: [], notRead: [],
  } as PlanView["plan"],
  review: {
    severity: "high", range: [15, 30], seeds: ["EX-1"], selected: [], shortfall: null, gaps: [],
    decisions: [
      { id: "SC-2", status: "needs_confirmation", reason: "NO_DERIVATION", proposed: "50" },
      { id: "SC-3", status: "needs_info", question: "What is the fee for zero?", readings: [{ expected: "0", because: "nothing to charge" }, { expected: "50", because: "minimum applies" }] },
      { id: "SC-9", status: "duplicate", reason: "SAME_PARTITION", duplicateOf: "SC-2" },
    ],
  },
  report: {
    severity: "high", range: [15, 30], planned: 12, verified: 9, unconfirmed: 1, dropped: 1, notRun: 1, needsInfo: 2,
    uncovered: [{ id: "O-4", text: "A zero amount is handled as specified", priority: "high" }],
    gaps: [{ kind: "UNSUPPORTED_TECHNIQUE", text: "SC-11: property testing needs a runner that can express it" }],
    shortfall: { min: 15, found: 12, reasons: ["Only 12 grounded"] }, notRead: ["src/fees.test.ts"],
  },
});

describe("coverage plan card", () => {
  it("keeps controls in English and hides validation details in saved reports", () => {
    const data = view();
    data.plan.clientSummary = "Review the fee.";
    data.report.criteria = [{ index: 1, text: "VIP được miễn phí", cases: [], status: "uncovered" }];
    const error = "questions.0.text: String must contain at most 300 character(s)";
    data.report.gaps.push({ kind: "PLANNER", text: error }, { kind: "PLANNER", text: "Check the fee threshold." });
    data.report.diagnostics = [error];
    render(<CoveragePlanCard view={data} busy={false} onAdd={vi.fn()} onConfirm={vi.fn()} />);
    expect(screen.getByRole("table")).toHaveTextContent("VIP được miễn phí");
    expect(screen.getByRole("columnheader", { name: "Acceptance criteria" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Add tests" })).toBeVisible();
    expect(screen.getByText("Check the fee threshold.")).toBeVisible();
    fireEvent.click(screen.getByText("Technical details"));
    expect(screen.queryByText(/questions\.0|String must contain/)).toBeNull();
    expect(screen.getByText("Some AI suggestions could not be validated. Review the coverage above.")).toBeVisible();
  });

  it("keeps technical plan terms out of the visible summary", () => {
    const { container } = render(<CoveragePlanCard view={view()} busy={false} onConfirm={vi.fn()} />);
    const visible = container.cloneNode(true) as HTMLElement;
    visible.querySelectorAll("details").forEach((item) => item.remove());
    expect(visible.textContent).not.toMatch(/hypothesis|oracle|derivation|discrimination|obligation|SC case/i);
    expect(visible.textContent).not.toMatch(/Files not read|Only 12|ran once|property testing|we aim for/);
    expect(screen.getByText("Requirements with no test yet")).not.toBeVisible();
    expect(screen.getByText(/we aim for/)).toHaveTextContent("Severity high: we aim for 15–30 tests.");
  });
  it("groups editable values by question and keeps diagnostics collapsed", async () => {
    const data = view();
    data.plan.clientSummary = "Kiểm tra mức phí VIP.";
    data.plan.questions = [{ id: "Q-1", text: "Mức phí này đúng chưa?", rows: [
      { call: 'computeFee(5000, "VIP")', proposed: "50" }, { call: 'computeFee(0, "VIP")', proposed: "0" },
    ] }];
    data.plan.candidates.forEach(item => { item.criterion = 1; });
    data.report.criteria = [{ index: 1, text: "VIP được miễn phí", cases: ["EX-1"], status: "pending_behavior_review" }];
    data.report.diagnostics = ["OUTPUT_TRUNCATED"];
    const confirm = vi.fn().mockResolvedValue(undefined);
    const { container } = render(<CoveragePlanCard view={data} busy={false} onConfirm={confirm} />);
    expect(screen.getByText(data.plan.clientSummary)).toBeVisible();
    expect(screen.getByRole("table")).toHaveTextContent("EX-1");
    expect(screen.getByText("Mức phí này đúng chưa?")).toBeVisible();
    expect(container.querySelectorAll("form")).toHaveLength(1);
    expect(screen.queryByText("OUTPUT_TRUNCATED")).toBeNull();
    expect(screen.getByText("The AI response was incomplete.")).not.toBeVisible();
    expect(container.querySelector("details")).not.toHaveAttribute("open");
    fireEvent.change(screen.getByLabelText("Expected result for SC-2"), { target: { value: "49" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm 2 values" }));
    await waitFor(() => expect(confirm.mock.calls).toEqual([["SC-2", "49"], ["SC-3", "0"]]));
  });
  it("uses measured totals when the planner's second sentence counts discarded proposals", () => {
    const data = view();
    data.plan.clientSummary = "Phí bị tính sai. Kế hoạch có 18 kiểm thử mới.";
    data.report.verified = 4;
    render(<CoveragePlanCard view={data} busy={false} onConfirm={vi.fn()} />);
    expect(screen.getByText("Phí bị tính sai.")).toBeVisible();
    expect(screen.getByText("4 verified tests.")).toBeVisible();
    expect(screen.queryByText(/18 kiểm thử/)).toBeNull();
  });
  it("groups legacy suggestions, ignores unrelated question rows and stops at a failed confirmation", async () => {
    const data = view();
    const candidate = data.plan.candidates[0]!;
    data.plan.candidates = Array.from({ length: 7 }, (_, index) => ({
      ...candidate, id: `SC-${index + 1}`, target: call(String(index)),
    }));
    data.review.decisions = data.plan.candidates.map(({ id }) => ({ id, status: "needs_confirmation", proposed: "50" }));
    const confirm = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const { container, rerender } = render(<CoveragePlanCard view={data} busy={false} onConfirm={confirm} />);
    expect(container.querySelectorAll("form")).toHaveLength(1);
    expect(screen.getAllByRole("textbox")).toHaveLength(5);
    fireEvent.click(screen.getByText("Confirm 5 values"));
    await waitFor(() => expect(confirm.mock.calls).toEqual([["SC-1", "50"], ["SC-2", "50"]]));
    data.plan.questions = [{ id: "Q-1", text: "Unrelated", rows: [{ call: 'computeFee(0, "VIP")', proposed: "900" }] }];
    rerender(<CoveragePlanCard view={data} busy={false} onConfirm={confirm} />);
    expect(screen.queryByText("Unrelated")).toBeNull();
    expect(screen.getByLabelText("Expected result for SC-1")).toHaveValue("50");
  });
  it("keeps verified, waiting, unconfirmed and not-run counts apart and says it is not line coverage", () => {
    render(<CoveragePlanCard view={view()} busy={false} onConfirm={vi.fn()} />);
    expect(screen.getByText((_, element) => element?.tagName === "P" && !!element.textContent?.includes("9 verified · 2 need your answer · 1 ran once · 1 not run yet · 1 left out"))).toBeInTheDocument();
    expect(screen.getByText(/They check behaviour, not line coverage/)).toBeInTheDocument();
    expect(screen.getByText(/we aim for/)).toHaveTextContent("15–30 tests");
    expect(screen.getByText("Technical details")).toBeInTheDocument();
    expect(screen.getByText(/Only 12 cases could be grounded/)).toBeInTheDocument();
    expect(screen.getByText("A zero amount is handled as specified")).toBeInTheDocument();
    expect(screen.getByText(/src\/fees.test.ts/)).toBeInTheDocument();
    expect(screen.getByText(/1 proposal not used \(these are not tests\)/)).toBeInTheDocument();
  });

  it("sends the concrete value the client typed or picked for a waiting case", async () => {
    const confirm = vi.fn().mockResolvedValue(undefined);
    render(<CoveragePlanCard view={view()} busy={false} onConfirm={confirm} />);
    fireEvent.click(screen.getAllByText("Confirm value")[0]!);
    await waitFor(() => expect(confirm).toHaveBeenCalledWith("SC-2", "50"));
    fireEvent.click(screen.getByText("0: nothing to charge"));
    fireEvent.click(screen.getAllByText("Confirm value")[1]!);
    await waitFor(() => expect(confirm).toHaveBeenCalledWith("SC-3", "0"));
  });

  it("lets the client answer boundary cases and keeps the reason in technical details", () => {
    const data = view();
    data.review.decisions = [{ id: "SC-2", status: "needs_info", reason: "BOUNDARY_SOURCE_UNVERIFIED", proposed: "50" }, { id: "SC-3", status: "needs_info", reason: "BOUNDARY_UNITS_UNBOUND" }];
    const { container } = render(<CoveragePlanCard view={data} busy={false} onConfirm={vi.fn()} />);
    expect(container.textContent).not.toContain("undefined");
    expect(screen.getByLabelText("Expected result for SC-2")).toHaveValue("50");
    expect(screen.getByLabelText("Expected result for SC-3")).toHaveValue("");
    expect(screen.getByText(/SC-3 · Your brief does not tie the boundary value to its units/).closest("details")).toBeTruthy();
  });

  it("offers one button to generate the cases that wait, and hides it when nothing waits or generation is unavailable", () => {
    const generate = vi.fn();
    const { rerender } = render(<CoveragePlanCard view={view()} busy={false} onConfirm={vi.fn()} onGenerate={generate} />);
    fireEvent.click(screen.getByText("Generate the 1 case still waiting"));
    expect(generate).toHaveBeenCalledTimes(1);
    const none = view();
    none.report.notRun = 0;
    rerender(<CoveragePlanCard view={none} busy={false} onConfirm={vi.fn()} onGenerate={generate} />);
    expect(screen.queryByText(/still waiting/)).not.toBeInTheDocument();
    rerender(<CoveragePlanCard view={view()} busy={false} onConfirm={vi.fn()} />);
    expect(screen.queryByText(/still waiting/)).not.toBeInTheDocument();
  });

  it("shows input, expected value, basis, purpose and run evidence of a derived test", () => {
    const validation = JSON.stringify({
      rerun: "stable", observed: "50", example: { call: call("49"), expected: "0", actual: "50" },
      plan: { obligation: "O-1", partition: "VIP", hypothesis: "applies the minimum fee to VIP", reason: "VIP never pays the minimum", basis: "derived", derivation: "floor($1 * 100 / 10000)", quote: "VIP pays 100 basis points" },
    });
    render(<PlanDetails validation={validation} expectBaseFail />);
    expect(screen.getByText('computeFee(49, "VIP")')).toBeInTheDocument();
    expect(screen.getByText(/AI-inferred calculation floor\(\$1 \* 100 \/ 10000\), proposed from “VIP pays 100 basis points”/)).toBeInTheDocument();
    expect(screen.getByText("VIP never pays the minimum")).toBeInTheDocument();
    expect(screen.getByText(/AI fault hypothesis: applies the minimum fee to VIP/)).toBeInTheDocument();
    expect(screen.getByText(/The current code returned 50. The expected value fails on it, confirmed in a second independent run/)).toBeInTheDocument();
    expect(obligationOf(validation)).toBe("O-1");
    expect(obligationOf("not json")).toBeNull();
  });

  it("renders nothing for a seed test and tolerates a broken payload", () => {
    const { container } = render(<PlanDetails validation={JSON.stringify({ rerun: "stable" })} expectBaseFail={false} />);
    expect(container).toBeEmptyDOMElement();
    expect(readPlan({ id: "x", plan: "{", review: "{}", report: "{}", confirmations: "{}" })).toBeNull();
  });
});
