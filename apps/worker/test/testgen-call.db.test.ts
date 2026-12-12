import { expect, test } from "bun:test";
import { prisma, probeCallHash, probeVersion } from "@bloody-roar/database";
import { BugBriefV2, briefHash, hasStableEvidence, rebuildBudgetTest } from "@bloody-roar/shared/testgen";
import { runTestGeneration } from "../src/jobs/testgen";
import { testgenFixture } from "./testgen-fixture";

test.skipIf(!process.env.TEST_DATABASE_URL || !process.env.DOCKER_TESTS)("verifies a confirmed bug and guard twice without asking a model to choose the input", async () => {
  const fixture = await testgenFixture("2", "2.5", [], "export function fee(n: number) { if (n !== 100 && n !== 101) throw Error('invalid input'); return 2; }");
  try {
    const source = await prisma.sourceSnapshot.findUniqueOrThrow({ where: { issueId: fixture.issue.id } });
    const examples = [];
    for (const [kind, n, expected] of [["bug", "100", "2.5"], ["guard", "101", "2"]] as const) {
      const call = { file: "src/fee.ts", export: "fee", args: [n] };
      const probe = await prisma.bugProbe.create({ data: { issueId: fixture.issue.id, ownerId: fixture.issue.clientId, snapshotId: source.id, sourceAttempt: source.attempt, framework: "VITEST", sourceSha256: source.sha256!, version: probeVersion, call, callHash: probeCallHash(call), status: "DONE", actual: "2" } });
      examples.push({ id: kind === "bug" ? "EX-1" : "EX-2", kind, call, expected, actual: "2", actualSource: "probe", probeId: probe.id });
    }
    const brief = BugBriefV2.parse({ kind: "BUG", version: 2, description: "The fee is too low", examples });
    const hash = briefHash(brief);
    await prisma.issue.update({ where: { id: fixture.issue.id }, data: { brief, briefHash: hash } });
    await prisma.testGenRun.update({ where: { id: fixture.run.id }, data: { briefHash: hash } });
    await runTestGeneration(fixture.ctx, async () => { throw Error("unexpected model request"); });
    const run = await prisma.testGenRun.findUniqueOrThrow({ where: { id: fixture.run.id } });
    expect(run).toMatchObject({ status: "DONE", calls: 0, sandboxRuns: 2 });
    const cases = await prisma.testCase.findMany({ where: { issueId: fixture.issue.id }, orderBy: { criterionRef: "asc" } });
    expect(cases).toHaveLength(2);
    for (const [index, row] of cases.entries()) {
      expect(row.testCode).toContain(`brTarget(${index === 0 ? 100 : 101})`);
      expect(row.expectBaseFail).toBe(index === 0);
      expect(hasStableEvidence(row, hash, source.sha256)).toBe(true);
      const issue = { brief, briefHash: hash, sourceSnapshot: source };
      const budget = { ...row, validation: { ...(row.validation as Record<string, unknown>), rerun: "budget" } };
      expect(rebuildBudgetTest(budget, issue)?.exampleId).toBe(row.criterionRef);
      expect(rebuildBudgetTest({ ...budget, validation: { ...budget.validation, probeId: "obsolete" } }, issue)).toBeNull();
      expect(rebuildBudgetTest({ ...budget, testCode: "edited" }, issue)).toBeNull();
    }
  } finally { await fixture.cleanup(); }
}, 180_000);

test.skipIf(!process.env.TEST_DATABASE_URL || !process.env.DOCKER_TESTS)("keeps a passing guard but reports NEEDS_INFO when no bug example reproduces", async () => {
  const fixture = await testgenFixture("2", "2.5", [], "export function fee(n: number) { return 2; }");
  try {
    const source = await prisma.sourceSnapshot.findUniqueOrThrow({ where: { issueId: fixture.issue.id } });
    const examples = [];
    for (const [kind, n, actual, expected] of [["bug", "100", "2.4", "2.5"], ["guard", "101", "2", "2"]] as const) {
      const call = { file: "src/fee.ts", export: "fee", args: [n] };
      const probe = await prisma.bugProbe.create({ data: { issueId: fixture.issue.id, ownerId: fixture.issue.clientId, snapshotId: source.id, sourceAttempt: source.attempt, framework: "VITEST", sourceSha256: source.sha256!, version: probeVersion, call, callHash: probeCallHash(call), status: "DONE", actual } });
      examples.push({ id: kind === "bug" ? "EX-1" : "EX-2", kind, call, expected, actual, actualSource: "probe", probeId: probe.id });
    }
    const brief = BugBriefV2.parse({ kind: "BUG", version: 2, description: "The fee is too low", examples });
    const hash = briefHash(brief);
    await prisma.issue.update({ where: { id: fixture.issue.id }, data: { brief, briefHash: hash } });
    await prisma.testGenRun.update({ where: { id: fixture.run.id }, data: { briefHash: hash } });
    await runTestGeneration(fixture.ctx, async () => { throw Error("unexpected model request"); });
    const run = await prisma.testGenRun.findUniqueOrThrow({ where: { id: fixture.run.id } });
    expect(run).toMatchObject({ status: "NEEDS_INFO", calls: 0 });
    const cases = await prisma.testCase.findMany({ where: { issueId: fixture.issue.id } });
    expect(cases.map((row) => row.criterionRef)).toEqual(["EX-2"]);
    expect(hasStableEvidence(cases[0]!, hash, source.sha256)).toBe(true);
    const notice = await prisma.notification.findFirst({ where: { userId: fixture.issue.clientId } });
    expect(notice?.title).toBe("AI needs more info");
  } finally { await fixture.cleanup(); }
}, 180_000);
