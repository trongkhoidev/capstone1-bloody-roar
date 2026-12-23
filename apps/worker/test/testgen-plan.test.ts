import { expect, test } from "bun:test";
import { BugBriefV2, CoveragePlan, PLAN_TARGETS, buildPlanMessages, coverageReport, evaluateDerivation, parseCoveragePlan, reviewPlan, type PlanReview } from "@bloody-roar/shared/testgen";
import { bandCall, bandDescription, capacityPlan, feeDescription, feeFile, feePlan, feeSeed, searchCandidate, searchDescription, searchFile, searchPlan, searchSeed } from "./testgen-plan-fixtures";

const searchTree = [{ path: searchFile }];
const feeTree = [{ path: feeFile }];
const searchBrief = () => BugBriefV2.parse({ version: 2, kind: "BUG", description: searchDescription, examples: [searchSeed("EX-1", "p1", "2"), searchSeed("EX-2", "p2", "1")] });
const feeBrief = () => BugBriefV2.parse({ version: 2, kind: "BUG", description: feeDescription, examples: [feeSeed("p1", "50")] });
const review = (plan: CoveragePlan, brief: BugBriefV2, fileTree: unknown, confirmations: Record<string, string> = {}) => reviewPlan({ plan, brief, framework: "VITEST", fileTree, texts: [{ where: "brief.description", text: brief.description }], confirmations });
const searchConfirmations = { "SC-1": "1", "SC-2": "0", "SC-3": "2", "SC-4": "0", "SC-5": "-1", "SC-6": "-1", "SC-7": "-1", "SC-8": "-1", "SC-9": "1", "SC-10": "0", "SC-13": "0" };
const reviewConfirmed = (plan: CoveragePlan, brief: BugBriefV2, fileTree: unknown) => review(plan, brief, fileTree, searchConfirmations);
const status = (result: PlanReview, id: string) => result.decisions.find((item) => item.id === id)!;

test("trusts only literal input and result pairs quoted from the same client criterion", () => {
  const quote = "Reading 40 câu: 4–5 câu đúng ra 2.5, 6–7 ra 3.0.";
  const plan = feePlan();
  const check = (score: string, expected: string, text = quote, derivation?: string, where = "criterion 1") => {
    plan.candidates = [searchCandidate({
      id: "SC-1", criterion: 1, target: { file: feeFile, export: "calculateBand", args: [score, "40", '"reading"'] },
      expected, expectedSource: { type: "rule", quote: text, appliesWhen: "Reading", derivation },
    })];
    return reviewPlan({ plan, brief: feeBrief(), framework: "VITEST", fileTree: feeTree, texts: [{ where, text: quote }] }).decisions[0]!;
  };
  expect(check("4", "2.5")).toMatchObject({ status: "eligible", provenance: "client_criteria", expected: "2.5" });
  expect(check("6", "3")).toMatchObject({ status: "eligible", provenance: "client_criteria" });
  expect(check("4", "2.5", quote, "$1 + 99")).toMatchObject({ status: "needs_confirmation", reason: "DERIVATION_UNBOUND" });
  expect(check("4", "2.5", quote, "$3")).toMatchObject({ status: "eligible", provenance: "client_criteria" });
  expect(check("4", "2.5", quote, undefined, "brief.description").status).toBe("needs_confirmation");
  expect(check("4", "2.5", "4–5 câu đúng ra 2.5").status).toBe("needs_confirmation");
  expect(check("4", "2.5", quote, undefined, "criterion 2").status).toBe("needs_confirmation");
  for (const [score, result] of [["2", "2.5"], ["-4", "2.5"], ["4", "2"], ["4", "3"], ["4", "0"]] as const) {
    expect(check(score, result).status).toBe("needs_confirmation");
  }
});

test("never trusts a criterion that names another mode or only states a bound", () => {
  const plan = feePlan();
  const check = (score: string, mode: string, expected: string, quote: string) => {
    plan.candidates = [searchCandidate({
      id: "SC-1", criterion: 1, target: { file: feeFile, export: "calculateBand", args: [score, "40", `"${mode}"`] },
      expected, expectedSource: { type: "rule", quote },
    })];
    return reviewPlan({ plan, brief: feeBrief(), framework: "VITEST", fileTree: feeTree, texts: [{ where: "criterion 1", text: quote }] }).decisions[0]!.status;
  };
  expect(check("10", "listening", "4", "Reading 40 câu: 8–9 ra 3.5, 10–12 ra 4.0.")).toBe("needs_confirmation");
  expect(check("4", "reading", "0", "Các mốc từ 13 câu trở lên giữ nguyên. Dưới 4 câu vẫn ra 0.")).toBe("needs_confirmation");
  expect(check("4", "reading", "0", "Scores below 4 → 0.")).toBe("needs_confirmation");
  expect(check("30", "listening", "7", "Các mốc giữ nguyên, ví dụ Reading 30 và Listening 30 vẫn ra 7.0.")).toBe("eligible");
});

test("uses the lower edge once per quoted range including ranges already covered by seeds", () => {
  const quote = "Reading 40 câu: 4–5 câu đúng ra 2.5, 6–7 ra 3.0, 8–9 ra 3.5.";
  const call = (n: number) => ({ file: feeFile, export: "calculateBand", args: [String(n), "40", '"reading"'] });
  const brief = feeBrief();
  brief.examples[0] = { ...brief.examples[0]!, call: call(6), actual: "3.5", expected: "3", criterion: 1 };
  const plan = feePlan();
  plan.candidates = [5, 4, 7, 8].map((n, i) => searchCandidate({
    id: `SC-${i + 1}`, criterion: 1, target: call(n), partition: `score ${n}`,
    expected: n <= 5 ? "2.5" : n === 7 ? "3" : "3.5", expectedSource: { type: "rule", quote },
  }));
  const result = reviewPlan({ plan, brief, framework: "VITEST", fileTree: feeTree, texts: [{ where: "criterion 1", text: quote }] });
  expect(result.selected).toEqual(["SC-2", "SC-4"]);
  expect(status(result, "SC-1")).toMatchObject({ status: "duplicate", duplicateOf: "SC-2" });
  expect(status(result, "SC-3")).toMatchObject({ status: "duplicate", duplicateOf: "EX-1" });
});

test("fits the LexiLearn table and one unchanged guard in eight tests", () => {
  const texts = [
    { where: "criterion 1", text: "Reading 40 câu: 4–5 ra 2.5, 6–7 ra 3.0, 8–9 ra 3.5, 10–12 ra 4.0." },
    { where: "criterion 2", text: "Listening 40 câu: 4–5 ra 2.5, 6–7 ra 3.0, 8–10 ra 3.5, 11–12 ra 4.0." },
    { where: "criterion 3", text: "Giữ nguyên Reading 30 ra 7.0." },
  ];
  const call = (score: number, criterion: number) => ({
    file: feeFile, export: "calculateBand", args: [String(score), "40", criterion === 2 ? '"listening"' : '"reading"'],
  });
  const brief = feeBrief();
  brief.examples = [
    { ...brief.examples[0]!, call: call(6, 1), criterion: 1, actual: "3.5", expected: "3" },
    { ...brief.examples[0]!, id: "EX-2", call: call(4, 2), criterion: 2, actual: "3", expected: "2.5" },
    { ...brief.examples[0]!, id: "EX-3", call: call(30, 3), criterion: 3, kind: "guard", actual: "7", expected: "7" },
  ];
  const plan = searchPlan();
  const ranges = [[4, 1, "2.5"], [8, 1, "3.5"], [10, 1, "4"], [6, 2, "3"], [8, 2, "3.5"], [11, 2, "4"]] as const;
  plan.obligations = ranges.map((_, i) => ({ ...plan.obligations[0]!, id: `O-${i + 1}` }));
  plan.candidates = ranges.map(([score, criterion, expected], i) => searchCandidate({
    id: `SC-${i + 1}`, obligation: plan.obligations[i]!.id, criterion, target: call(score, criterion), expected,
    expectedSource: { type: "rule", quote: texts[criterion - 1]!.text },
  }));
  const result = reviewPlan({ plan, brief, framework: "VITEST", fileTree: feeTree, texts });
  expect(result.seeds).toHaveLength(3);
  expect(result.selected).toEqual(["SC-1", "SC-2", "SC-4", "SC-5", "SC-6"]);
});

test("limits pending answers to five and promotes deferred cases after a confirmation", () => {
  const plan = feePlan();
  const result = review(plan, feeBrief(), feeTree);
  expect(result.decisions.slice(0, 5).every(item => item.status === "needs_confirmation" && item.reason === "DERIVATION_REQUIRES_REVIEW")).toBe(true);
  expect(result.decisions.slice(5).every(item => item.status === "deferred" && item.reason === "asked in the next round")).toBe(true);
  const next = review(plan, feeBrief(), feeTree, { "SC-1": "0", "SC-2": "50" });
  expect(status(next, "SC-6").reason).toBe("DERIVATION_REQUIRES_REVIEW");
  expect(status(next, "SC-7").status).toBe("needs_info");
  expect(status(next, "SC-8").status).toBe("deferred");
});

test("keeps planner errors in diagnostics for saved plans and enforces the new gap limit on replies", () => {
  const legacy = feePlan();
  legacy.gaps = Array.from({ length: 20 }, (_, i) => ({ text: `candidates.${i}.expected: Expected string` }));
  legacy.gaps[0] = { text: "questions.0.text: String must contain at most 300 character(s)" };
  const saved = CoveragePlan.parse(legacy);
  const report = coverageReport(saved, review(saved, feeBrief(), feeTree), {});
  expect(report.gaps.some(gap => gap.kind === "PLANNER")).toBe(false);
  expect(report.diagnostics).toContain(legacy.gaps[0]!.text);
  expect(parseCoveragePlan(JSON.stringify({ ...legacy, gaps: Array(4).fill("Chưa có test") })).plan).toBeNull();
});

test("does not attach a repaired case's explanation to a different call with the same ID", () => {
  const plan = feePlan();
  const row = { id: "SC-1", criterion: 1, kind: "bug", call: 'computeFee(5000, "VIP")', expected: "50", why: "Large fee" };
  const parsed = parseCoveragePlan(JSON.stringify({ ...plan, cases: [row] }));
  expect(parsed.plan?.candidates[0]?.why).toBeUndefined();
  expect(parsed.plan?.cases).toEqual([]);
});

test("uses compact multilingual plans and limits the client fields while accepting saved plans", () => {
  const brief = feeBrief();
  const prompt = buildPlanMessages({ context: "", issue: { title: "Fees", description: brief.description }, brief, framework: "VITEST" })[0]!.content;
  expect(PLAN_TARGETS).toEqual({ low: [3, 5], medium: [4, 8], high: [8, 15], critical: [12, 25] });
  expect(prompt).toContain("low 3-5, medium 4-8, high 8-15, critical 12-25");
  expect(prompt).toContain("For a lookup table or ranges, test each changed range once at its lower edge");
  expect(prompt).toContain("Write all generated prose in English");
  expect(prompt).toContain("questions[].text: at most 300 characters");
  expect(prompt).not.toMatch(/try to find at least|just below, at/i);
  const legacy = feePlan();
  expect(CoveragePlan.safeParse(legacy).success).toBe(true);
  const call = 'computeFee(49, "VIP")';
  const row = { call, proposed: "0" };
  const question = { id: "Q-1", text: "Phí đúng chưa?", rows: [row] };
  const item = { id: "SC-1", criterion: 1, kind: "bug", call, expected: "0", why: "Phí VIP" };
  const plan = { ...legacy, clientSummary: "Phí là 2.5. Có 2 test.", cases: [item], questions: [question], gaps: ["Chưa rõ phí."] };
  expect(CoveragePlan.safeParse(plan).success).toBe(true);
  for (const change of [
    { clientSummary: "Một. Hai! Ba?" }, { cases: [{ ...item, why: "x".repeat(101) }] },
    { questions: Array(4).fill(question) }, { questions: [{ ...question, rows: Array(7).fill(row) }] },
    { gaps: Array(4).fill("Thiếu quy tắc") },
  ]) expect(CoveragePlan.safeParse({ ...plan, ...change }).success).toBe(false);
  const { id, obligation, target, expected, expectedSource, kind } = legacy.candidates[0]!;
  const compact = { id, obligation, target, expected, expectedSource, kind, technique: "boundary", why: item.why, boundary: { quote: "at least 49", threshold: "49", comparison: "gte" } };
  expect(parseCoveragePlan(JSON.stringify({ ...plan, candidates: [compact] })).errors).toEqual([]);
});

test("keeps valid coverage candidates and reports an exact schema path instead of discarding the plan", () => {
  const valid = feePlan();
  const candidates = valid.candidates.map((candidate, i) => i === 0 ? { ...candidate, expected: 30 } : candidate);
  const parsed = parseCoveragePlan(JSON.stringify({ ...valid, candidates }));
  expect(parsed.plan?.candidates).toEqual(valid.candidates.slice(1));
  expect(parsed.errors.join("\n")).toContain("candidates.0.expected: Expected string, received number");
  expect(parsed.plan?.gaps).toEqual(valid.gaps);
  const plan = parsed.plan!;
  plan.repairDiagnostics = ["OUTPUT_TRUNCATED"];
  const report = coverageReport(plan, review(plan, feeBrief(), feeTree), {});
  expect(report.gaps.map(gap => gap.text).join(" ")).not.toMatch(/candidates\.|OUTPUT_TRUNCATED|not supplied/);
  expect(report.diagnostics).toEqual(expect.arrayContaining([expect.stringContaining("candidates.0.expected"), "OUTPUT_TRUNCATED", expect.stringContaining("not supplied")]));
  expect(parseCoveragePlan(JSON.stringify(valid), "length").plan).toBeNull();
});

test("planner instructions expose the exact technique enum accepted by the output schema", async () => {
  const { CoveragePlan, SYSTEM_PLAN_V1 } = await import("@bloody-roar/shared/testgen");
  const techniques = CoveragePlan.innerType().shape.obligations.element.shape.technique.options;
  expect(SYSTEM_PLAN_V1).toContain(`technique must be one of: ${techniques.join(", ")}`);
  expect(SYSTEM_PLAN_V1).toContain("expected must be a JSON string containing a source literal");
  expect(SYSTEM_PLAN_V1).toContain("at most 4 imports");
  expect(SYSTEM_PLAN_V1).toContain('"faults":[{"id":"F-1","text":"..."}]');
  expect(SYSTEM_PLAN_V1).toContain("gaps[].text: at most 300 characters");
});

test("planner repair reports which reference is missing without discarding valid siblings", () => {
  const valid = feePlan();
  const candidates = valid.candidates.map((candidate, i) => i === 0 ? { ...candidate, fault: "F-1" } : i === 1 ? { ...candidate, obligation: "O-99" } : candidate);
  const parsed = parseCoveragePlan(JSON.stringify({ ...valid, faults: [], candidates }));
  expect(parsed.errors).toContain("candidates.0.fault: Unknown fault F-1; declare it in faults or omit the reference");
  expect(parsed.errors).toContain("candidates.1.obligation: Unknown obligation O-99; declare it in obligations");
  expect(parsed.plan?.candidates).toEqual(valid.candidates.slice(2));
});

test("evaluates a derivation on the candidate's own arguments and refuses anything outside the expression language", () => {
  expect(evaluateDerivation("indexOf($1, $2)", ["[1,2,2,3]", "2"])).toBe(1);
  expect(evaluateDerivation("indexOf($1, $2)", ["[]", "2"])).toBe(-1);
  expect(evaluateDerivation("max(floor($1 * 250 / 10000), 50)", ["1999"])).toBe(50);
  expect(evaluateDerivation("floor($1 * 250 / 10000)", ["2399"])).toBe(59);
  expect(evaluateDerivation("lastIndexOf($1, $2)", ["[1,2,2,3]", "2"])).toBe(2);
  expect(evaluateDerivation("len($1) + sum($1)", ["[1,2,3]"])).toBe(9);
  for (const bad of ["process.exit(1)", "constructor", "$3", "1 / 0", "floor(", "while(1)", "indexOf($1)", "9007199254740993 + 1", "'x'.repeat(5)"]) expect(() => evaluateDerivation(bad, ["[1]", "1"])).toThrow();
  expect(() => evaluateDerivation("$1", ["10n"])).toThrow();
});

test("keeps each valid case, filters the duplicate partition and the unsupported technique, and asks about the open question", () => {
  const plan = searchPlan();
  plan.impact.level = "high";
  const result = reviewConfirmed(plan, searchBrief(), searchTree);
  expect(status(result, "SC-9")).toMatchObject({ status: "duplicate", reason: "SAME_PARTITION", duplicateOf: "SC-1" });
  expect(status(result, "SC-11")).toMatchObject({ status: "unsupported", reason: "UNSUPPORTED_TECHNIQUE" });
  expect(status(result, "SC-12")).toMatchObject({ status: "needs_info", question: "What should firstIndex return when the array is not sorted?" });
  const kept = result.decisions.filter((item) => item.status === "eligible").map((item) => item.id);
  expect(kept).toEqual(["SC-1", "SC-2", "SC-3", "SC-4", "SC-5", "SC-6", "SC-7", "SC-8", "SC-10"]);
  expect(result.selected).toEqual(expect.arrayContaining(kept));
  expect(result.selected).toHaveLength(kept.length);
  expect(status(result, "SC-1")).toMatchObject({ basis: "client" });
  expect(result.gaps.map((gap) => gap.kind)).toContain("UNSUPPORTED_TECHNIQUE");
  expect(result.severity).toBe("high");
  expect(result.range).toEqual(PLAN_TARGETS.high);
});

test("a candidate that only changes the numbers inside one partition is dropped, one that guards another wrong handling is kept", () => {
  const plan = searchPlan();
  plan.impact.level = "high";
  plan.candidates.push(searchCandidate({ id: "SC-13", target: { file: searchFile, export: "firstIndex", args: ["[9,9,9,10]", "9"] }, partition: "duplicates in the middle", hypothesis: "returns the last duplicate", expected: "0", expectedSource: { type: "rule", quote: "returns the index of the first occurrence of the value", appliesWhen: "ascending array", derivation: "indexOf($1, $2)" } }));
  const result = reviewConfirmed(plan, searchBrief(), searchTree);
  expect(status(result, "SC-13")).toMatchObject({ status: "eligible" });
});

test("rejects an expected that does not come from the confirmed brief or from a derivation the system can recompute", () => {
  const plan = searchPlan();
  const [one, two, three, four, five] = plan.candidates;
  one!.expected = "2";
  two!.expectedSource = { type: "rule", quote: "returns the middle element of the array", appliesWhen: "any array", derivation: "indexOf($1, $2)" };
  three!.expectedSource = { type: "rule", quote: "returns the index of the first occurrence of the value", appliesWhen: "x", derivation: "indexOf($1, $2) + len($1)" };
  four!.expectedSource = { type: "example", example: "EX-1" };
  five!.expectedSource = { type: "rule", quote: "returns the index of the first occurrence of the value", appliesWhen: "x", derivation: "indexOf($1, $2) * 41 / 41 + 5000" };
  const result = review(plan, searchBrief(), searchTree);
  expect(status(result, one!.id)).toMatchObject({ status: "rejected", reason: "DERIVATION_MISMATCH" });
  expect(status(result, two!.id)).toMatchObject({ status: "rejected", reason: "QUOTE_NOT_FOUND" });
  expect(status(result, three!.id)).toMatchObject({ status: "rejected", reason: "DERIVATION_MISMATCH" });
  expect(status(result, four!.id)).toMatchObject({ status: "rejected", reason: "ORACLE_MISAPPLIED" });
  expect(status(result, five!.id)).toMatchObject({ status: "needs_confirmation", reason: "DERIVATION_UNBOUND" });
});

test("an expected taken straight from a seed is a duplicate of that seed, and a contradicting one is a conflict", () => {
  const plan = searchPlan();
  const seed = searchBrief().examples[0]!;
  plan.candidates.push(
    searchCandidate({ id: "SC-14", target: seed.call, expectedSource: { type: "example", example: "EX-1" }, expected: "1", partition: "x1", hypothesis: "x1" }),
    searchCandidate({ id: "SC-15", target: seed.call, expected: "2", expectedSource: { type: "rule", quote: "returns the index of the first occurrence of the value", appliesWhen: "ascending" }, partition: "x2", hypothesis: "x2" }),
  );
  const result = review(plan, searchBrief(), searchTree, { "SC-15": "2" });
  expect(status(result, "SC-14")).toMatchObject({ status: "duplicate", duplicateOf: "EX-1" });
  expect(status(result, "SC-15")).toMatchObject({ status: "conflict" });
});

test("two derived cases that disagree about the same condition are both held as a conflict", () => {
  const plan = searchPlan();
  const target = { file: searchFile, export: "firstIndex", args: ["[4,4]", "4"] };
  const base = { target, expectedSource: { type: "rule" as const, quote: "returns the index of the first occurrence of the value", appliesWhen: "ascending" } };
  plan.candidates.push(searchCandidate({ id: "SC-14", ...base, expected: "0", partition: "a", hypothesis: "a" }), searchCandidate({ id: "SC-15", ...base, expected: "1", partition: "b", hypothesis: "b" }));
  const result = review(plan, searchBrief(), searchTree, { "SC-14": "0", "SC-15": "1" });
  expect([status(result, "SC-14").status, status(result, "SC-15").status]).toEqual(["conflict", "conflict"]);
  expect(result.selected).not.toContain("SC-14");
});

test("a spec gap stays needs_info even though the baseline is stable, and a client confirmation makes the concrete expected eligible", () => {
  const plan = feePlan();
  let result = review(plan, feeBrief(), feeTree, { "SC-1": "0", "SC-2": "50", "SC-3": "2500" });
  expect(status(result, "SC-7")).toMatchObject({ status: "needs_info", question: expect.stringContaining("zero amount") });
  expect(status(result, "SC-8")).toMatchObject({ status: "needs_confirmation", reason: "NO_DERIVATION", proposed: "50" });
  expect(result.selected).not.toContain("SC-7");
  expect(result.selected).not.toContain("SC-8");
  expect(["SC-4", "SC-5", "SC-6"].every((id) => status(result, id).reason === "DERIVATION_REQUIRES_REVIEW")).toBe(true);
  result = review(plan, feeBrief(), feeTree, { "SC-8": "50", "SC-7": "0" });
  expect(status(result, "SC-8")).toMatchObject({ status: "eligible", basis: "client" });
  expect(status(result, "SC-7")).toMatchObject({ status: "eligible", basis: "client", expected: "0" });
});

test("a narrow issue reports only the shortfall counts, and the cap never pads or exceeds the target", () => {
  const narrow = searchPlan();
  narrow.candidates = narrow.candidates.filter((item) => ["SC-1", "SC-3", "SC-5"].includes(item.id));
  narrow.gaps = [{ text: "Only three behaviours are grounded in the brief" }];
  narrow.candidates = narrow.candidates.filter((item) => item.id !== "SC-1");
  narrow.impact.level = "medium";
  const single = BugBriefV2.parse({ ...searchBrief(), examples: [searchSeed("EX-1", "p1", "2")] });
  const result = reviewConfirmed(narrow, single, searchTree);
  expect(result.selected).toEqual(["SC-3", "SC-5"]);
  expect(result.shortfall).toEqual({ min: 4, found: 3 });
  expect(result.gaps.some((gap) => gap.kind === "UNCOVERED_OBLIGATION")).toBe(true);

  const wide = searchPlan();
  wide.impact.level = "low";
  const capped = reviewConfirmed(wide, searchBrief(), searchTree);
  expect(capped.range).toEqual([3, 5]);
  expect(capped.selected.length + 2).toBe(5);
  expect(capped.decisions.filter((item) => item.reason === "OVER_TARGET").length).toBeGreaterThan(0);
  expect(capped.selected).toContain("SC-1");
});

test("selection covers every high-priority obligation before filling a second case in the same one", () => {
  const plan = searchPlan();
  plan.impact.level = "low";
  const result = reviewConfirmed(plan, searchBrief(), searchTree);
  const covered = new Set(plan.candidates.filter((item) => result.selected.includes(item.id)).map((item) => item.obligation));
  expect(["O-1", "O-2", "O-3"].every((id) => covered.has(id))).toBe(true);
});

test("reserves a guard when all examples and the first proposals are bug cases", () => {
  const plan = searchPlan();
  plan.impact.level = "low";
  plan.candidates = plan.candidates.filter(item => ["SC-1", "SC-3", "SC-5", "SC-8", "SC-10"].includes(item.id));
  for (const item of plan.candidates) item.kind = item.id === "SC-10" ? "guard" : "bug";
  const brief = searchBrief();
  brief.examples = brief.examples.slice(0, 1);
  const result = reviewConfirmed(plan, brief, searchTree);
  expect(result.selected).toHaveLength(4);
  expect(result.selected).toContain("SC-10");
});

test("reports obligations with no verified case and keeps candidates, runs and verified cases apart", () => {
  const plan = searchPlan();
  plan.impact.level = "high";
  const result = reviewConfirmed(plan, searchBrief(), searchTree);
  const report = coverageReport(plan, result, { "EX-1": "verified", "EX-2": "verified", "SC-1": "verified", "SC-2": "unconfirmed", "SC-3": "dropped", "SC-4": "not_run" });
  expect(report).toMatchObject({ verified: 3, unconfirmed: 1, notRun: expect.any(Number), planned: result.selected.length + 2 });
  expect(report.needsInfo).toBeGreaterThanOrEqual(1);
  expect(report.uncovered.map((item) => item.id)).toContain("O-3");
  expect(report.uncovered.map((item) => item.id)).not.toContain("O-1");
});

test("evaluates comparisons and a conditional so one formula can describe a function with branches", () => {
  const formula = 'if(eq($2, "VIP"), floor($1 * 100 / 10000), max(floor($1 * 250 / 10000), 50))';
  expect(evaluateDerivation(formula, ["1000", '"VIP"'])).toBe(10);
  expect(evaluateDerivation(formula, ["1000", '"STANDARD"'])).toBe(50);
  expect(evaluateDerivation("if(lt($1, 5), 1, 0)", ["4"])).toBe(1);
  expect(evaluateDerivation("if(gte($1, 5), 1, 0)", ["4"])).toBe(0);
  expect(() => evaluateDerivation("if($1, 1, 0)", ["4"])).toThrow();
});

test("a model-written formula that matches the proposed value but contradicts a confirmed example waits for the client", () => {
  const plan = searchPlan();
  const wrong = plan.candidates.find((item) => item.id === "SC-1")!;
  wrong.expected = "3";
  wrong.expectedSource = { type: "rule", quote: "returns the index of the first occurrence of the value", appliesWhen: "ascending array", derivation: "lastIndexOf($1, $2)" };
  const result = review(plan, searchBrief(), searchTree);
  expect(status(result, "SC-1")).toMatchObject({ status: "needs_confirmation", reason: "DERIVATION_CONTRADICTS_SEED", proposed: "3" });
  expect(result.selected).not.toContain("SC-1");
  expect(status(review(plan, searchBrief(), searchTree, { "SC-1": "1" }), "SC-1")).toMatchObject({ status: "eligible", basis: "client", expected: "1" });
});

test("a formula for a function with no confirmed example has no anchor and waits for the client", () => {
  const plan = searchPlan();
  const other = plan.candidates.find((item) => item.id === "SC-2")!;
  other.target = { file: searchFile, export: "lastIndex", args: ["[2,2,2,2]", "2"] };
  const result = review(plan, searchBrief(), searchTree);
  expect(status(result, "SC-2")).toMatchObject({ status: "needs_confirmation", reason: "DERIVATION_NO_ANCHOR" });
});

test("a reworded hypothesis of the same wrong behaviour is a duplicate, the same expected for another wrong behaviour is kept", () => {
  const plan = searchPlan();
  plan.impact.level = "high";
  plan.faults = [{ id: "F-1", text: "returns a middle duplicate instead of the first" }, { id: "F-2", text: "returns the last duplicate" }];
  const first = plan.candidates.find((item) => item.id === "SC-1")!, twin = plan.candidates.find((item) => item.id === "SC-9")!;
  first.fault = "F-1";
  twin.fault = "F-1";
  twin.hypothesis = "picks a middle match instead of the first";
  expect(status(reviewConfirmed(plan, searchBrief(), searchTree), "SC-9")).toMatchObject({ status: "duplicate", reason: "SAME_PARTITION", duplicateOf: "SC-1" });
  twin.fault = "F-2";
  expect(status(reviewConfirmed(plan, searchBrief(), searchTree), "SC-9")).toMatchObject({ status: "eligible" });
  twin.fault = "F-9";
  expect(CoveragePlan.safeParse(plan).success).toBe(false);
});

test("rejects a candidate whose target carries a secret instead of storing it", () => {
  const plan = searchPlan();
  plan.candidates[0]!.target = { file: searchFile, export: "firstIndex", args: ['"AKIAIOSFODNN7EXAMPLE"', "2"] };
  expect(status(review(plan, searchBrief(), searchTree), "SC-1")).toMatchObject({ status: "rejected", reason: "SENSITIVE_VALUE" });
});

test("rejects planner output that breaks the schema", () => {
  const plan = searchPlan();
  for (const broken of [{ ...plan, candidates: [{ ...plan.candidates[0]!, id: "EX-1" }] }, { ...plan, candidates: [plan.candidates[0]!, plan.candidates[0]!] }, { ...plan, candidates: [{ ...plan.candidates[0]!, obligation: "O-99" }] }, { ...plan, impact: { ...plan.impact, level: "severe" } }, { ...plan, extra: true }, { ...plan, candidates: Array.from({ length: 61 }, (_, i) => ({ ...plan.candidates[0]!, id: `SC-${i + 1}` })) }]) {
    expect(CoveragePlan.safeParse(broken).success).toBe(false);
  }
  expect(CoveragePlan.safeParse(plan).success).toBe(true);
});

test("original criteria survive a planner omission and verified guard seeds count as mapped evidence, not semantic proof", () => {
  const brief = searchBrief();
  brief.description = "### Acceptance criteria\n- Find the first duplicate\n- Preserve Unicode text\n- Recover after 503";
  brief.examples[0]!.criterion = 1;
  brief.examples[1]!.criterion = 2;
  const plan = searchPlan();
  const result = reviewPlan({ plan, brief, framework: "VITEST", fileTree: searchTree, texts: [{ where: "criterion 1", text: "Find the first duplicate" }, { where: "criterion 2", text: "Preserve Unicode text" }, { where: "criterion 3", text: "Recover after 503" }] });
  const report = coverageReport(plan, result, { "EX-1": "verified", "EX-2": "verified" });
  expect(report.criteria).toEqual([
    { index: 1, text: "Find the first duplicate", cases: ["EX-1"], status: "pending_behavior_review" },
    { index: 2, text: "Preserve Unicode text", cases: ["EX-2"], status: "pending_behavior_review" },
    { index: 3, text: "Recover after 503", cases: [], status: "uncovered" },
  ]);
});

test("an import and criterion label never prove hook, geometry, dtype or recovery behavior", () => {
  const plan = searchPlan();
  const result = review(plan, searchBrief(), searchTree);
  const report = coverageReport(plan, result, { "SC-1": "verified" });
  expect(report.behaviorEvidence).toBe("pending_review");
  expect(report.mappedObligations).toContain("O-1");
});

test("measured blockers count as needs-info even when the planner called the case eligible", () => {
  const plan = searchPlan();
  const reviewed = reviewConfirmed(plan, searchBrief(), searchTree);
  const before = coverageReport(plan, reviewed, {});
  const after = coverageReport(plan, reviewed, { "SC-1": "needs_info" });
  expect(after.needsInfo).toBe(before.needsInfo + 1);
  expect(after.measuredBlockers).toEqual(["SC-1"]);
});

test("keeps band, Unicode, three-player landing and recovery criteria when the planner only lists one branch", async () => {
  const { planTexts } = await import("@bloody-roar/shared/testgen");
  const samples = await Bun.file(new URL("./fixtures/benchmark/cases.json", import.meta.url)).json() as { id: string; client: { form: { description: string } } }[];
  for (const [id, count] of [["grading", 4], ["roulette", 3], ["gateway-recovery", 3]] as const) {
    const sample = samples.find((item) => item.id === id)!;
    const brief = searchBrief();
    brief.description = sample.client.form.description.slice(0, 4000);
    brief.examples[0]!.criterion = 1;
    const plan = searchPlan();
    plan.candidates = [];
    plan.obligations = [plan.obligations[0]!];
    const reviewed = reviewPlan({ plan, brief, framework: "VITEST", fileTree: searchTree, texts: planTexts(brief, sample.client.form.description) });
    const report = coverageReport(plan, reviewed, { "EX-1": "verified" });
    expect(report.criteria).toHaveLength(count);
    expect(report.criteria.filter((item) => item.status === "uncovered")).toHaveLength(count - 1);
    expect(report.criteria[0]!.status).toBe("pending_behavior_review");
  }
});

test("seed agreement does not validate a model formula on unseen input", () => {
  const plan = searchPlan();
  plan.candidates = [searchCandidate({ id: "SC-1", target: { file: searchFile, export: "firstIndex", args: ["[0,0,0]", "0"] }, expected: "1", expectedSource: { type: "rule", quote: "returns the index of the first occurrence of the value, or -1 when it is absent", appliesWhen: "ascending arrays", derivation: "1" } })];
  const brief = searchBrief();
  brief.examples = [searchSeed("EX-2", "p2", "1")];
  const result = reviewPlan({ plan, brief, framework: "VITEST", fileTree: searchTree, texts: [{ where: "brief.description", text: brief.description }] });
  expect(status(result, "SC-1")).toMatchObject({ status: "needs_confirmation", reason: "DERIVATION_REQUIRES_REVIEW", proposed: "1" });
  expect(result.selected).toEqual([]);
});

test("boundary audit rejects ungrounded units, conflicting comparison and missing clock", () => {
  const plan = searchPlan();
  const item = plan.candidates[0]!;
  item.technique = "boundary";
  item.boundary = { quote: "threshold 60 seconds inclusive", threshold: "60", units: "seconds", domain: "pending records", comparison: "gte", values: ["59", "60", "61"], representation: "integer seconds", expectedBehavior: "inclusive at 60 seconds", oracleBasis: "client contract", wrongBehavior: "stop polling at threshold", clock: "ucyield-internal-v1" };
  const input = { plan, brief: searchBrief(), framework: "VITEST" as const, fileTree: searchTree, texts: [{ where: "brief.expectedResult", text: item.boundary.quote }] };
  expect(status(reviewPlan(input), item.id).reason).toBe("BOUNDARY_CLOCK_REQUIRED");
  item.boundary.clock = "not_applicable";
  item.boundary.comparison = "gt";
  expect(status(reviewPlan(input), item.id).reason).toBe("BOUNDARY_CONTRADICTION");
  item.boundary.units = "milliseconds";
  expect(status(reviewPlan(input), item.id).reason).toBe("BOUNDARY_UNITS_UNBOUND");
  expect(CoveragePlan.safeParse({ ...plan, candidates: [{ ...item, boundary: { ...item.boundary, units: "" } }] }).success).toBe(false);
});

test("a boundary audit gap shows the proposed value and a client confirmation clears it", () => {
  const plan = searchPlan();
  const item = plan.candidates[0]!;
  item.technique = "boundary";
  item.boundary = { quote: "threshold 60 seconds inclusive", threshold: "60", units: "seconds", domain: "pending records", comparison: "gte", values: ["59", "60", "61"], representation: "integer seconds", expectedBehavior: "inclusive at 60 seconds", oracleBasis: "client contract", wrongBehavior: "stop polling at threshold", clock: "not_applicable" };
  const input = { plan, brief: searchBrief(), framework: "VITEST" as const, fileTree: searchTree, texts: [{ where: "brief.description", text: "no boundary words here" }] };
  expect(status(reviewPlan(input), item.id)).toMatchObject({ status: "needs_info", reason: "BOUNDARY_SOURCE_UNVERIFIED", proposed: item.expected });
  expect(status(reviewPlan({ ...input, confirmations: { [item.id]: "7" } }), item.id)).toMatchObject({ status: "eligible", basis: "client", expected: "7" });
});

test("numeric boundary threshold and values are kept as strings", () => {
  const valid = searchPlan();
  const candidate = { ...valid.candidates[0], technique: "boundary", boundary: { quote: "threshold 60 seconds inclusive", threshold: 60, units: "seconds", domain: "pending records", comparison: "gte", values: [59, 60, 61], representation: "integer seconds", expectedBehavior: "inclusive at 60 seconds", oracleBasis: "client contract", wrongBehavior: "stop polling at threshold", clock: "not_applicable" } };
  const parsed = parseCoveragePlan(JSON.stringify({ ...valid, candidates: [candidate] }));
  expect(parsed.errors).toEqual([]);
  expect(parsed.plan?.candidates[0]?.boundary).toMatchObject({ threshold: "60", values: ["59", "60", "61"] });
  expect(parseCoveragePlan(JSON.stringify({ ...valid, candidates: [{ ...candidate, boundary: { ...candidate.boundary, threshold: null } }] })).plan?.candidates).toEqual([]);
});

test("all sixty rejections remain visible when the prose gap budget is full", () => {
  const valid = searchPlan();
  const parsed = parseCoveragePlan(JSON.stringify({ ...valid, gaps: Array.from({ length: 20 }, () => ({ text: "Existing planner gap" })), candidates: Array.from({ length: 60 }, (_, i) => ({ ...valid.candidates[0], id: `SC-${i + 1}`, expected: 30 })) }));
  expect(parsed.plan?.rejectedCandidates).toHaveLength(60);
  expect(parsed.plan?.rejectedCandidates?.at(-1)).toMatchObject({ id: "SC-60", reason: expect.stringContaining("expected") });
  const result = review(parsed.plan!, searchBrief(), searchTree);
  expect(coverageReport(parsed.plan!, result, {}).diagnostics.some(item => item.includes("SC-60"))).toBe(true);
});

test("only an explicit client executable contract bound to the target validates a rule beyond its seeds", () => {
  const plan = searchPlan();
  const brief = searchBrief();
  brief.description += "\nReviewed oracle src/search.ts#firstIndex: indexOf($1, $2)";
  expect(status(review(plan, brief, searchTree), "SC-1")).toMatchObject({ status: "eligible", provenance: "reviewed_rule", basis: "derived" });
  brief.description = brief.description.replace("#firstIndex:", "#anotherFunction:");
  expect(status(review(plan, brief, searchTree), "SC-1").reason).toBe("DERIVATION_REQUIRES_REVIEW");
});

test("questions are asked only while the size cap has room, and a confirmed answer takes that room", () => {
  const description = `${bandDescription}\nReviewed oracle src/band.ts#band: floor($1 / 7) * 7`;
  const brief = (seeds: number) => BugBriefV2.parse({ version: 2, kind: "BUG", description, examples: Array.from({ length: seeds }, (_, i) => i ? { id: `EX-${i + 1}`, kind: "guard", call: bandCall(27 + i), probeId: `p${i}`, actualSource: "probe", actual: "28", expected: "28" } : { id: "EX-1", kind: "bug", call: bandCall(25), probeId: "p0", actualSource: "probe", actual: "28", expected: "21" }) });
  const plan = capacityPlan(3);
  plan.impact.level = "medium";
  for (const item of plan.candidates.slice(1)) Object.assign(item, { expected: undefined, expectedSource: { type: "open", question: `What is ${item.observable}?`, readings: [{ expected: "7", because: "down" }, { expected: "14", because: "nearest" }] } });
  const run = (seeds: number, confirmations: Record<string, string> = {}) => reviewPlan({ plan, brief: brief(seeds), framework: "VITEST", fileTree: [{ path: "src/band.ts" }], texts: [{ where: "brief.description", text: description }], confirmations });
  const full = run(7);
  expect(full.selected).toEqual(["SC-1"]);
  expect([status(full, "SC-2"), status(full, "SC-3")]).toEqual([expect.objectContaining({ status: "deferred", reason: "OVER_TARGET" }), expect.objectContaining({ status: "deferred", reason: "OVER_TARGET" })]);
  const roomy = run(5);
  expect([status(roomy, "SC-2").status, status(roomy, "SC-3").status]).toEqual(["needs_info", "needs_info"]);
  expect(run(5, { "SC-2": "7", "SC-3": "7" }).selected).toEqual(["SC-1", "SC-2", "SC-3"]);
  const confirmed = run(7, { "SC-2": "7" });
  expect(confirmed.selected).toEqual(["SC-2"]);
  expect(status(confirmed, "SC-1")).toMatchObject({ status: "deferred", reason: "OVER_TARGET" });
});
