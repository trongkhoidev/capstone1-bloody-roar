import { createHash } from "node:crypto";
import { z } from "zod";
import { StoredBugBrief } from "./brief";
import { generateCallTest } from "./call";
import { GeneratedTests, instantiate, type TestgenFramework } from "./generation";

export const evidenceRound = z.object({
  nonce: z.string().uuid(),
  obs: z.literal("passed"),
  fin: z.enum(["passed", "assertion_failed"]),
});

export type EvidenceRound = z.infer<typeof evidenceRound>;

const stableEvidence = z.object({
  version: z.literal(1),
  caseId: z.string(),
  runId: z.string(),
  exampleId: z.string(),
  sourceSha256: z.string().regex(/^[a-f0-9]{64}$/),
  briefHash: z.string().regex(/^[a-f0-9]{64}$/),
  testFilePath: z.string(),
  testSha256: z.string(),
  kind: z.enum(["bug", "guard"]),
  templateVersion: z.enum(["legacy-generated-v1", "call-v2"]),
  probeId: z.string().min(1).optional(),
  first: evidenceRound,
  confirmation: evidenceRound,
  rerun: z.literal("stable"),
});

export function testContentHash(code: string) {
  return createHash("sha256").update(code).digest("hex");
}

export function hasStableEvidence(test: {
  id: string; testCode: string | null; testFilePath: string | null; expectBaseFail: boolean;
  generationRunId: string | null; criterionRef: string | null; validation: unknown;
}, briefHash: string | null, sourceSha256: string | null) {
  const parsed = stableEvidence.safeParse(test.validation);
  if (!parsed.success || !test.testCode) return false;
  const e = parsed.data;
  const fin = test.expectBaseFail ? "assertion_failed" : "passed";
  return e.caseId === test.id && e.runId === test.generationRunId && e.exampleId === test.criterionRef &&
    e.briefHash === briefHash && e.sourceSha256 === sourceSha256 && e.testFilePath === test.testFilePath &&
    e.testSha256 === testContentHash(test.testCode) && (e.kind === "bug") === test.expectBaseFail &&
    (e.templateVersion === "call-v2" ? Boolean(e.probeId) : e.kind === "bug") &&
    e.first.nonce !== e.confirmation.nonce && e.first.fin === fin && e.confirmation.fin === fin;
}

export const savedTemplate = z.object({ templateVersion: z.literal("legacy-generated-v1"), briefHash: z.string(), sourceSha256: z.string(), template: GeneratedTests.shape.cases.element });
const budgetEvidence = stableEvidence.omit({ confirmation: true }).extend({ rerun: z.literal("budget") });

export function rebuildBudgetTest(test: Parameters<typeof hasStableEvidence>[0] & { isApproved: boolean; source: string | null }, issue: {
  briefHash: string | null; brief: unknown; sourceSnapshot: { status: string; sha256: string | null; framework: TestgenFramework | null; fileTree: unknown } | null;
}) {
  const source = issue.sourceSnapshot;
  if (test.source !== "AI" || test.isApproved || !test.testCode || source?.status !== "READY" || !source.framework) return null;
  const parsed = budgetEvidence.safeParse(test.validation);
  if (!parsed.success) return null;
  const e = parsed.data;
  if (e.caseId !== test.id || e.runId !== test.generationRunId || e.exampleId !== test.criterionRef || e.testFilePath !== test.testFilePath ||
      e.briefHash !== issue.briefHash || e.sourceSha256 !== source.sha256 || e.testSha256 !== testContentHash(test.testCode) ||
      (e.kind === "bug") !== test.expectBaseFail || e.first.fin !== (test.expectBaseFail ? "assertion_failed" : "passed")) return null;
  const brief = StoredBugBrief.safeParse(issue.brief);
  if (!brief.success) return null;
  let template;
  if ("version" in brief.data) {
    const example = brief.data.examples.find(item => item.id === e.exampleId);
    if (e.templateVersion !== "call-v2" || !example || example.probeId !== e.probeId || example.kind !== e.kind) return null;
    try { template = generateCallTest(example, source.framework, source.fileTree); } catch { return null; }
  } else {
    const saved = savedTemplate.safeParse(test.validation);
    if (e.kind !== "bug" || !saved.success || !brief.data.examples.some(item => item.id === e.exampleId)) return null;
    template = saved.data.template;
  }
  return template.exampleId === e.exampleId && template.testFilePath === test.testFilePath && instantiate(template, "fin", test.id).code === test.testCode ? template : null;
}
