import { describe, expect, it } from "vitest";
import { passedEnough } from "@bloody-roar/shared/test-verdict";

const ids = ["a", "b", "c", "d", "e", "f"];
const results = (passed: string[]) => ids.map((testCaseId) => ({ testCaseId, status: passed.includes(testCaseId) ? "passed" : "failed" }));

describe("passedEnough", () => {
  it("lets a draft through when at least half of the approved checks pass", () => {
    expect(passedEnough(ids, results(["a", "b", "c"]))).toBe(true);
    expect(passedEnough(ids, results(ids))).toBe(true);
  });

  it("blocks a draft when fewer than half pass", () => {
    expect(passedEnough(ids, results(["a", "b"]))).toBe(false);
    expect(passedEnough(["a", "b", "c"], results(["a"]))).toBe(false);
  });

  it("counts a missing, skipped or unknown result as not passed", () => {
    expect(passedEnough(ids, [{ testCaseId: "a", status: "passed" }, { testCaseId: "b", status: "passed" }, { testCaseId: "c", status: "skipped" }])).toBe(false);
    expect(passedEnough(ids, [...results(["a", "b"]), { testCaseId: "x", status: "passed" }])).toBe(false);
    expect(passedEnough(ids, null)).toBe(false);
    expect(passedEnough([], [])).toBe(false);
  });
});
