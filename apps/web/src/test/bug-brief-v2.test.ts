import { describe, expect, it } from "vitest";
import { BugBriefV2, CaseId, MAX_EXAMPLES, StoredBugBrief } from "@bloody-roar/shared/testgen";

const v2 = { version: 2, kind: "BUG", description: "Fee is rounded down at checkout", examples: [{ id: "EX-1", kind: "bug", call: { file: "src/fee.ts", export: "fee", args: ["100"] }, probeId: "p1", actualSource: "probe", actual: "2", expected: "2.5" }] };
const v1 = { kind: "BUG", actual: "fee(100) returns 2 at checkout today", expected: "fee(100) should return 2.5 for every order", steps: ["open checkout"], examples: [{ id: "EX-1", input: "fee(100)", expected: "2.5", actual: "2" }], focusFiles: ["src/fee.ts"] };

describe("stored bug briefs", () => {
  it("keeps an optional expected result on v2 and still reads old v1 and v2 briefs", () => {
    expect(BugBriefV2.parse({ ...v2, expectedResult: "fee(100) should be 2.5" }).expectedResult).toBe("fee(100) should be 2.5");
    expect(StoredBugBrief.parse(v2)).toEqual(v2);
    expect(StoredBugBrief.parse(v1)).toEqual(v1);
    expect(() => BugBriefV2.parse({ ...v2, expectedResult: "x".repeat(2001) })).toThrow();
  });
});

describe("v2 example limit", () => {
  const nth = (n: number) => ({ ...v2.examples[0]!, id: `EX-${n}`, probeId: `p${n}` });
  const eight = Array.from({ length: MAX_EXAMPLES }, (_, i) => nth(i + 1));

  it("accepts EX-1 through EX-8 and rejects a ninth", () => {
    expect(BugBriefV2.parse({ ...v2, examples: eight }).examples).toHaveLength(8);
    expect(CaseId.parse("EX-8")).toBe("EX-8");
    expect(() => BugBriefV2.parse({ ...v2, examples: [...eight, nth(9)] })).toThrow();
    expect(() => CaseId.parse("EX-9")).toThrow();
  });
});
