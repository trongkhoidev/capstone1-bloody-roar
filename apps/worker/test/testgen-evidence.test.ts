import { randomUUID } from "node:crypto";
import { expect, test } from "bun:test";
import { BugBriefV2, briefHash, generateCallTest, instantiate, planContentHash, testApprovalEligible, testContentHash } from "@bloody-roar/shared/testgen";

test("approval binds source, brief, test and plan while preserving manual and stable guard cases", () => {
  const example = { id: "EX-1", kind: "bug" as const, actualSource: "probe" as const, probeId: "p", call: { file: "src/value.ts", export: "value", args: [] }, actual: "0", expected: "1" };
  const brief = BugBriefV2.parse({ version: 2, kind: "BUG", description: "Value must be one", examples: [example] });
  const source = { status: "READY", sha256: "a".repeat(64), framework: "VITEST" as const, fileTree: [{ path: "src/value.ts" }] };
  const plan = { id: "plan", plan: { behavior: "Value must be one" } };
  const template = generateCallTest(example, "VITEST", source.fileTree);
  const file = instantiate(template, "fin", "case");
  const testCase = { id: "case", testCode: file.code, testFilePath: file.path, expectBaseFail: true, generationRunId: "run", criterionRef: "SC-1", baseStatus: "failed", baseFailureKind: "ASSERTION", validation: {
    version: 1, caseId: "case", runId: "run", exampleId: "SC-1", templateVersion: "plan-v1", plan: { basis: "client", provenance: "confirmed_input" }, sourceSha256: source.sha256, briefHash: briefHash(brief), testFilePath: file.path, testSha256: testContentHash(file.code), probeId: "p", kind: "bug", first: { nonce: randomUUID(), obs: "passed", fin: "assertion_failed" }, confirmation: { nonce: randomUUID(), obs: "passed", fin: "assertion_failed" }, rerun: "stable", planId: plan.id, planSha256: planContentHash(plan.plan), example: { ...example, id: "SC-1" },
  } };
  const issue = { brief, briefHash: briefHash(brief), sourceSnapshot: source, testPlan: plan };
  expect(testApprovalEligible({ ...testCase, validation: { ...testCase.validation, plan: { basis: "derived", provenance: "ai_inference" } } }, issue)).toBe(false);
  expect(testApprovalEligible(testCase, issue)).toBe(true);
  expect(testApprovalEligible({ ...testCase, validation: { ...testCase.validation, plan: { basis: "client", provenance: "client_criteria" } } }, issue)).toBe(true);
  expect(testApprovalEligible(testCase, { ...issue, briefHash: "changed" })).toBe(false);
  expect(testApprovalEligible(testCase, { ...issue, sourceSnapshot: { ...source, sha256: "b".repeat(64) } })).toBe(false);
  expect(testApprovalEligible(testCase, { ...issue, testPlan: { ...plan, plan: { behavior: "Changed" } } })).toBe(false);
  expect(testApprovalEligible({ ...testCase, testCode: file.code + "changed" }, issue)).toBe(false);
  expect(testApprovalEligible({ ...testCase, baseStatus: "passed" }, issue)).toBe(false);
  expect(testApprovalEligible({ ...testCase, generationRunId: null, testCode: null })).toBe(true);
  expect(planContentHash({ a: 1, b: 2 })).toBe(planContentHash({ b: 2, a: 1 }));
  const guard = { ...testCase, expectBaseFail: false, baseStatus: "passed", baseFailureKind: null, validation: { ...testCase.validation, kind: "guard", first: { nonce: randomUUID(), obs: "passed", fin: "passed" }, confirmation: { nonce: randomUUID(), obs: "passed", fin: "passed" }, example: { ...example, id: "SC-1", kind: "guard", expected: "0" } } };
  expect(testApprovalEligible(guard, issue)).toBe(true);
});
