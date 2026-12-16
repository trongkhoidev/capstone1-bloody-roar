import type { BugBriefV2, CoveragePlan } from "@bloody-roar/shared/testgen";

export const searchSources = {
  baseline: "export function firstIndex(arr: number[], x: number): number {\n  let lo = 0, hi = arr.length - 1;\n  while (lo <= hi) {\n    const mid = (lo + hi) >> 1;\n    if (arr[mid] === x) return mid;\n    if (arr[mid]! < x) lo = mid + 1; else hi = mid - 1;\n  }\n  return -1;\n}\n",
  correct: "export function firstIndex(arr: number[], x: number): number {\n  let lo = 0, hi = arr.length;\n  while (lo < hi) {\n    const mid = (lo + hi) >> 1;\n    if (arr[mid]! < x) lo = mid + 1; else hi = mid;\n  }\n  return lo < arr.length && arr[lo] === x ? lo : -1;\n}\n",
  dropsLast: "export function firstIndex(full: number[], x: number): number {\n  const arr = full.slice(0, full.length - 1);\n  let lo = 0, hi = arr.length;\n  while (lo < hi) {\n    const mid = (lo + hi) >> 1;\n    if (arr[mid]! < x) lo = mid + 1; else hi = mid;\n  }\n  return lo < arr.length && arr[lo] === x ? lo : -1;\n}\n",
  insertionPoint: "export function firstIndex(arr: number[], x: number): number {\n  let lo = 0, hi = arr.length;\n  while (lo < hi) {\n    const mid = (lo + hi) >> 1;\n    if (arr[mid]! < x) lo = mid + 1; else hi = mid;\n  }\n  return lo;\n}\n",
};

export const searchFile = "src/search.ts";
const searchQuote = "returns the index of the first occurrence of the value, or -1 when it is absent";
export const searchDescription = `firstIndex(arr, x) on an ascending array ${searchQuote}. With duplicates it returns an arbitrary matching index.`;
const call = (...args: string[]) => ({ file: searchFile, export: "firstIndex", args });
const rule = (appliesWhen: string) => ({ type: "rule" as const, quote: searchQuote, appliesWhen, derivation: "indexOf($1, $2)" });

export function searchSeed(id: "EX-1" | "EX-2", probeId: string, actual: string): BugBriefV2["examples"][number] {
  return id === "EX-1"
    ? { id, kind: "bug", call: call("[1,2,2,2,3,4]", "2"), probeId, actualSource: "probe", actual, expected: "1" }
    : { id, kind: "guard", call: call("[1,3,5]", "3"), probeId, actualSource: "probe", actual, expected: "1" };
}

type Candidate = CoveragePlan["candidates"][number];
export const searchCandidate = (overrides: Partial<Candidate> & Pick<Candidate, "id" | "target">): Candidate => ({
  obligation: "O-1", partition: "default partition", kind: "bug", condition: "an ascending array and a value", observable: "returned index",
  expected: "1", expectedSource: rule("the array is ascending"), hypothesis: "default hypothesis", reason: "Protects the documented behaviour", technique: "partition", ...overrides,
});

export const searchPlan = (): CoveragePlan => ({
  behavior: { summary: "firstIndex returns the position of the first occurrence of a value in an ascending array, or -1.", validInputs: "Ascending arrays of integers, any integer value", preconditions: "The array is sorted ascending", observable: "The returned integer" },
  impact: { level: "medium", reasons: ["A wrong index silently corrupts lookups for every caller"], affected: ["src/search.ts"], evidence: ["The brief reports an arbitrary index for duplicates"], confidence: "medium" },
  obligations: [
    { id: "O-1", text: "With duplicate values the first position is returned", priority: "high", technique: "duplicate" },
    { id: "O-2", text: "A value at the last position is found", priority: "high", technique: "boundary" },
    { id: "O-3", text: "An absent value returns -1 below, inside and above the range", priority: "high", technique: "partition" },
    { id: "O-4", text: "An empty array returns -1", priority: "medium", technique: "empty" },
    { id: "O-5", text: "A value at the first position is found", priority: "medium", technique: "boundary" },
  ],
  candidates: [
    searchCandidate({ id: "SC-1", target: call("[1,2,2,2,3]", "2"), partition: "duplicates in the middle", hypothesis: "returns the middle duplicate", expected: "1", technique: "duplicate" }),
    searchCandidate({ id: "SC-2", target: call("[2,2,2,2]", "2"), partition: "all elements equal", hypothesis: "returns the middle of an all-equal array", expected: "0", technique: "duplicate" }),
    searchCandidate({ id: "SC-9", target: call("[5,6,6,6,7]", "6"), partition: "duplicates in the middle", hypothesis: "returns the middle duplicate", expected: "1", technique: "duplicate" }),
    searchCandidate({ id: "SC-3", target: call("[1,2,3]", "3"), obligation: "O-2", partition: "last element, unique", kind: "guard", hypothesis: "skips the last element", expected: "2", technique: "boundary" }),
    searchCandidate({ id: "SC-4", target: call("[7]", "7"), obligation: "O-2", partition: "singleton", kind: "guard", hypothesis: "a one-element array is treated as empty", expected: "0", technique: "singleton" }),
    searchCandidate({ id: "SC-5", target: call("[1,3,5]", "4"), obligation: "O-3", partition: "absent inside the range", kind: "guard", hypothesis: "returns the insertion point", expected: "-1", technique: "partition" }),
    searchCandidate({ id: "SC-6", target: call("[1,3,5]", "0"), obligation: "O-3", partition: "absent below the minimum", kind: "guard", hypothesis: "returns 0 when the value sorts before the first element", expected: "-1", technique: "boundary" }),
    searchCandidate({ id: "SC-7", target: call("[1,3,5]", "9"), obligation: "O-3", partition: "absent above the maximum", kind: "guard", hypothesis: "returns the length when the value sorts after the last element", expected: "-1", technique: "boundary" }),
    searchCandidate({ id: "SC-8", target: call("[]", "1"), obligation: "O-4", partition: "empty array", kind: "guard", hypothesis: "indexes into an empty array", expected: "-1", technique: "empty" }),
    searchCandidate({ id: "SC-10", target: call("[4,4,5]", "4"), obligation: "O-5", partition: "duplicates at the start", hypothesis: "returns the second of two leading duplicates", expected: "0", technique: "duplicate" }),
    searchCandidate({ id: "SC-11", target: call("[1,2,3]", "2"), obligation: "O-1", partition: "shift invariance", hypothesis: "result changes when every element is shifted", technique: "property", expected: "1" }),
    searchCandidate({ id: "SC-12", target: call("[3,1,2]", "1"), obligation: "O-3", partition: "unsorted input", hypothesis: "behaviour on unsorted input", expected: undefined,
      expectedSource: { type: "open", question: "What should firstIndex return when the array is not sorted?", readings: [{ expected: "1", because: "A plain scan finds the value" }, { expected: "-1", because: "Unsorted input is outside the contract" }] }, technique: "partition" }),
  ],
  gaps: [{ obligation: "O-1", text: "Property-based testing of shifted arrays is not supported by the runner" }],
  notRead: ["src/search.test.ts"],
});

export const feeFile = "src/fees.ts";
export const feeSources = {
  baseline: "export function computeFee(amountCents: number, tier: string): number {\n  const bps = tier === \"VIP\" ? 100 : 250;\n  return Math.max(Math.floor(amountCents * bps / 10000), 50);\n}\n",
  correct: "export function computeFee(amountCents: number, tier: string): number {\n  if (tier === \"VIP\") return Math.floor(amountCents * 100 / 10000);\n  return Math.max(Math.floor(amountCents * 250 / 10000), 50);\n}\n",
  roundsNearest: "export function computeFee(amountCents: number, tier: string): number {\n  if (tier === \"VIP\") return Math.round(amountCents * 100 / 10000);\n  return Math.max(Math.round(amountCents * 250 / 10000), 50);\n}\n",
  noMinimum: "export function computeFee(amountCents: number, tier: string): number {\n  const bps = tier === \"VIP\" ? 100 : 250;\n  return Math.floor(amountCents * bps / 10000);\n}\n",
};
const feeQuote = "The fee is 250 basis points (out of 10000) of the amount, rounded down to whole cents. VIP pays 100 basis points. The minimum fee is 50 cents and never applies to VIP";
export const feeDescription = `computeFee(amountCents, tier): ${feeQuote}. VIP accounts are charged the minimum fee by mistake.`;
const feeCall = (amount: string, tier: string) => ({ file: feeFile, export: "computeFee", args: [amount, JSON.stringify(tier)] });
const feeFormula = 'if(eq($2, "VIP"), floor($1 * 100 / 10000), max(floor($1 * 250 / 10000), 50))';
const feeRule = (derivation: string | undefined, appliesWhen: string) => ({ type: "rule" as const, quote: feeQuote, appliesWhen, ...(derivation ? { derivation } : {}) });

export const feePlan = (): CoveragePlan => ({
  behavior: { summary: "computeFee charges basis points of the amount, rounded down, with a minimum for non-VIP tiers.", validInputs: "Non-negative integer cents, tier STANDARD or VIP", preconditions: "None", observable: "The fee in cents" },
  impact: { level: "high", reasons: ["Fees are money: every wrong cent is charged to a client"], affected: ["src/fees.ts", "payout"], evidence: ["VIP accounts are overcharged in the report"], confidence: "high" },
  obligations: [
    { id: "O-1", text: "VIP never pays the minimum fee, including below the minimum threshold", priority: "high", technique: "decision_table" },
    { id: "O-2", text: "STANDARD pays at least the minimum fee", priority: "high", technique: "decision_table" },
    { id: "O-3", text: "Fees are rounded down to whole cents", priority: "high", technique: "rounding" },
    { id: "O-4", text: "A zero amount is handled as specified", priority: "medium", technique: "boundary" },
  ],
  candidates: [
    searchCandidate({ id: "SC-1", target: feeCall("49", "VIP"), obligation: "O-1", partition: "VIP where the fee rounds to zero", hypothesis: "applies the minimum fee on top of rounding to zero", expected: "0", expectedSource: feeRule(feeFormula, "VIP tier, 49 cents gives 0.49"), technique: "decision_table" }),
    searchCandidate({ id: "SC-2", target: feeCall("1000", "STANDARD"), obligation: "O-2", partition: "STANDARD below the minimum threshold", kind: "guard", hypothesis: "drops the minimum fee", expected: "50", expectedSource: feeRule(feeFormula, "STANDARD tier, percentage fee under 50"), technique: "decision_table" }),
    searchCandidate({ id: "SC-3", target: feeCall("100000", "STANDARD"), obligation: "O-2", partition: "STANDARD above the minimum threshold", kind: "guard", hypothesis: "charges the minimum even when the percentage is larger", expected: "2500", expectedSource: feeRule(feeFormula, "STANDARD tier, percentage fee above 50"), technique: "decision_table" }),
    searchCandidate({ id: "SC-4", target: feeCall("2399", "STANDARD"), obligation: "O-3", partition: "fraction above one half", kind: "guard", hypothesis: "rounds to nearest instead of down", expected: "59", expectedSource: feeRule(feeFormula, "STANDARD tier, 2399 cents gives 59.975"), technique: "rounding" }),
    searchCandidate({ id: "SC-5", target: feeCall("1999", "STANDARD"), obligation: "O-2", partition: "just under the minimum threshold", kind: "guard", hypothesis: "applies the minimum one cent too late", expected: "50", expectedSource: feeRule(feeFormula, "STANDARD tier, 1999 cents gives 49.975"), technique: "boundary" }),
    searchCandidate({ id: "SC-6", target: feeCall("1999", "VIP"), obligation: "O-3", partition: "VIP fraction above one half", hypothesis: "rounds VIP fees to nearest", expected: "19", expectedSource: feeRule(feeFormula, "VIP tier, 1999 cents gives 19.99"), technique: "rounding" }),
    searchCandidate({ id: "SC-7", target: feeCall("0", "STANDARD"), obligation: "O-4", partition: "zero amount", hypothesis: "charges the minimum on nothing", expected: undefined,
      expectedSource: { type: "open", question: "What is the fee for a zero amount: 0 (nothing to charge) or the 50 cent minimum?", readings: [{ expected: "0", because: "No amount, no fee" }, { expected: "50", because: "The minimum fee always applies to STANDARD" }] }, technique: "boundary" }),
    searchCandidate({ id: "SC-8", target: feeCall("5000", "VIP"), obligation: "O-1", partition: "VIP above the minimum threshold", kind: "guard", hypothesis: "VIP rate is wrong", expected: "50", expectedSource: { type: "rule", quote: feeQuote, appliesWhen: "VIP tier, 5000 cents" }, technique: "decision_table" }),
  ],
  gaps: [],
  notRead: [],
});

export function feeSeed(probeId: string, actual: string): BugBriefV2["examples"][number] {
  return { id: "EX-1", kind: "bug", call: feeCall("1000", "VIP"), probeId, actualSource: "probe", actual, expected: "10" };
}

export const bandFile = "src/band.ts";
export const bandSources = {
  baseline: "export function band(n: number): number { return Math.round(n / 7) * 7; }\n",
  correct: "export function band(n: number): number { return Math.floor(n / 7) * 7; }\n",
};
export const bandQuote = "rounds a non-negative integer n down to the nearest multiple of 7";
export const bandDescription = `band(n) ${bandQuote}, so band(n) must equal floor(n / 7) * 7. Today it rounds to the nearest multiple.`;
export const bandCall = (n: number) => ({ file: bandFile, export: "band", args: [String(n)] });
export const bandSeed = { id: "EX-1", kind: "bug" as const, call: bandCall(5), expected: "0" };

export function capacityPlan(derived: number, level: "low" | "critical" = "critical"): CoveragePlan {
  const obligations = Math.min(derived, 25);
  return {
    behavior: { summary: "band rounds a non-negative integer down to a multiple of 7.", validInputs: "Non-negative integers", preconditions: "None", observable: "The returned multiple of 7" },
    impact: { level, reasons: ["Capacity fixture: distinct inputs, each with its own partition"], affected: ["src/band.ts"], evidence: ["Synthetic"], confidence: "low" },
    obligations: Array.from({ length: obligations }, (_, i) => ({ id: `O-${i + 1}`, text: `Inputs in group ${i + 1} are rounded down`, priority: i < 5 ? "high" as const : "medium" as const, technique: "partition" as const })),
    candidates: Array.from({ length: derived }, (_, i) => {
      const n = 8 + i;
      return searchCandidate({
        id: `SC-${i + 1}`, target: bandCall(n), obligation: `O-${(i % obligations) + 1}`, partition: `remainder ${n % 7} of ${n}`, kind: n % 7 >= 4 ? "bug" : "guard",
        hypothesis: `rounds ${n} to the nearest multiple`, expected: String(Math.floor(n / 7) * 7), observable: `band(${n})`,
        expectedSource: { type: "rule", quote: bandQuote, appliesWhen: `n = ${n} is a non-negative integer`, derivation: "floor($1 / 7) * 7" },
      });
    }),
    gaps: [], notRead: [],
  };
}
