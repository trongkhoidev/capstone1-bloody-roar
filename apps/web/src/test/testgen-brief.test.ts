import { describe, expect, it } from "vitest";
import { BugBrief, briefGaps, briefHash, briefLiteralErrors, checkBrief, cleanQuestions } from "@bloody-roar/shared/testgen";

const draft = {
  kind: "BUG",
  actual: "The fee returned is too low.",
  expected: "The fee should be two and a half.",
  steps: ["Call fee(100)"],
  examples: [{ id: "EX-1", input: "fee(100)", expected: "2.5", actual: "2" }],
  focusFiles: ["src/fee.ts"],
} as const;

describe("bug brief", () => {
  it("normalizes strings and rejects invalid and duplicate examples", () => {
    const parsed = BugBrief.parse({ ...draft, actual: ` ${draft.actual} ` });
    expect(parsed.actual).toBe(draft.actual);
    expect(BugBrief.safeParse({ ...draft, examples: [] }).success).toBe(false);
    expect(BugBrief.safeParse({ ...draft, examples: [draft.examples[0], draft.examples[0]] }).success).toBe(false);
    expect(BugBrief.safeParse({ ...draft, extra: true }).success).toBe(false);
    expect(briefHash(parsed)).toBe(briefHash(BugBrief.parse({ ...draft, focusFiles: [...draft.focusFiles] })));
    expect(briefHash(parsed)).not.toBe(briefHash(BugBrief.parse({ ...draft, logs: "new log" })));
  });

  it("rejects missing focus paths and warns about missing names when a skeleton exists", () => {
    const parsed = BugBrief.parse({ ...draft, focusFiles: ["src/missing.ts"] });
    const fileTree = [{ path: "src/math.ts", size: 30 }];
    expect(checkBrief(parsed, { fileTree, skeleton: {} })).toEqual({
      errors: [expect.stringContaining("src/missing.ts")],
      warnings: ["Could not find `fee` in the source. Check the name?"],
    });
    expect(checkBrief(parsed, { fileTree, skeleton: null }).warnings).toEqual([]);
    expect(checkBrief(parsed, { fileTree, skeleton: { "src/math.ts": "function fee(a)" } }).warnings).toEqual([]);
  });
});

describe("brief readiness and clarifying questions", () => {
  const paths = ["src/fee.ts"];
  const full = BugBrief.parse(draft);

  it("reports every gap and accepts a complete brief", () => {
    expect(briefGaps(full, paths)).toEqual([]);
    const vague = { ...full, actual: "Cannot login", expected: "Can login", steps: ["login", "login"], examples: [], focusFiles: [] };
    expect(briefGaps(vague, paths)).toEqual([
      "Describe the current behavior in at least 20 characters.",
      "Describe the expected behavior in at least 20 characters.",
      "Some steps are repeated. Each step should add something new.",
      "Add one example: the call or action, the result you get now and the result you expect.",
      "Pick 1 to 3 source files where the bug lives.",
    ]);
    expect(briefGaps({ ...full, examples: [{ id: "EX-1", input: "fee(100)", expected: "2", actual: "2" }] }, paths)).toEqual(["EX-1 has the same expected and actual result, so it does not show the bug."]);
  });

  it("rejects an example whose expected and actual results match when saving", () => {
    const same = BugBrief.parse({ ...draft, examples: [{ id: "EX-1", input: "fee(100)", expected: "2", actual: "2" }] });
    expect(checkBrief(same, { fileTree: [{ path: "src/fee.ts" }], skeleton: null }).errors).toEqual(["EX-1 has the same expected and actual result"]);
  });

  it("rejects worded example values that no test literal can match", () => {
    const worded = BugBrief.parse({ ...draft, examples: [{ id: "EX-1", input: "transcribe(wav_1s)", expected: "model nhận max_new_tokens=32", actual: "max_new_tokens không được truyền (None)" }] });
    expect(briefLiteralErrors(worded, "PYTEST")).toEqual([
      "EX-1: Correct result must be a code value such as 32, None or 'some text'. Put text in quotes.",
      "EX-1: Your code returns now must be a code value such as 32, None or 'some text'. Put text in quotes.",
    ]);
    const coded = BugBrief.parse({ ...draft, examples: [{ id: "EX-1", input: "transcribe(wav_1s)", expected: "32", actual: "None" }, { id: "EX-2", input: "label()", expected: "'two words'", actual: "word" }] });
    expect(briefLiteralErrors(coded, "PYTEST")).toEqual([]);
    expect(briefLiteralErrors(worded, null)).toEqual([]);
  });

  it("drops questions whose options are invented files or examples without values", () => {
    const labels = (questions: ReturnType<typeof cleanQuestions>) => questions.map((item) => item.options.map((option) => option.label));
    const kept = cleanQuestions([
      { question: "Which file holds the fee?", target: "focusFile", options: [{ label: "src/fee.ts" }, { label: "src/invented.ts" }, { label: "src/fee.ts" }] },
      { question: "Which file is it really?", target: "focusFile", options: [{ label: "src/invented.ts" }, { label: "src/other.ts" }] },
      { question: "What does fee(100) return?", target: "example", options: [{ label: "no values" }, { label: "also none" }] },
    ], paths);
    expect(labels(kept)).toEqual([["src/fee.ts", "src/fee.ts"]]);
  });
});
