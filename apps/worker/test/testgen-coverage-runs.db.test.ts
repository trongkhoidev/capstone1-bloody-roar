import { expect, test } from "bun:test";
import { prisma } from "@bloody-roar/database";
import { hasStableEvidence, testApprovalEligible } from "@bloody-roar/shared/testgen";
import { runTestGeneration } from "../src/jobs/testgen";
import { bandDescription, bandFile, bandSeed, bandSources, capacityPlan, feeDescription, feePlan } from "./testgen-plan-fixtures";
import { bandFixture, casesOf, coverageFixture, feeFixture, plannerAI, refs } from "./testgen-fixture";

const enabled = Boolean(process.env.TEST_DATABASE_URL && process.env.DOCKER_TESTS);

test.skipIf(!enabled)("a quoted range that already returns the stated value becomes a verified guard", async () => {
  const quote = "8–10 points return 7";
  const fixture = await coverageFixture({
    files: { [bandFile]: bandSources.baseline }, seeds: [bandSeed],
    description: `${bandDescription}\n### Acceptance criteria\n- ${quote}`,
  });
  try {
    const plan = capacityPlan(1, "low");
    const { id, obligation, target, expected } = plan.candidates[0]!;
    plan.candidates = [{
      id, obligation, target, expected, criterion: 1, kind: "bug", technique: "partition",
      why: "Lower edge of the score range", expectedSource: { type: "rule", quote },
    }];
    const run = await fixture.queue();
    await runTestGeneration(fixture.ctx, plannerAI(plan).complete);
    const result = await prisma.testGenRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(result.status, result.error ?? JSON.stringify(result.examples)).toBe("DONE");
    const issue = await prisma.issue.findUniqueOrThrow({ where: { id: fixture.issue.id }, include: { testPlan: true, sourceSnapshot: true } });
    const guard = (await casesOf(fixture)).find(row => row.criterionRef === id);
    expect(guard).toMatchObject({ expectBaseFail: false, validation: { plan: { provenance: "client_criteria" }, kind: "guard" } });
    expect(testApprovalEligible(guard!, issue)).toBe(true);
  } finally { await fixture.cleanup(); }
}, 300_000);

test.skipIf(!enabled)("two runs racing on one issue leave exactly one case per candidate", async () => {
  const fixture = await bandFixture();
  try {
    const a = await fixture.queue(), b = await fixture.queue();
    await Promise.all([runTestGeneration(fixture.ctx, plannerAI(capacityPlan(4, "low")).complete), runTestGeneration(fixture.ctx, plannerAI(capacityPlan(4, "low")).complete)]);
    const runs = await prisma.testGenRun.findMany({ where: { id: { in: [a.id, b.id] } } });
    expect(runs.some((run) => run.status === "DONE")).toBe(true);
    expect(runs.every((run) => ["DONE", "CANCELLED"].includes(run.status))).toBe(true);
    const drafts = await casesOf(fixture);
    expect(new Set(drafts.map((row) => row.criterionRef)).size).toBe(drafts.length);
    expect(await prisma.testPlan.count({ where: { issueId: fixture.issue.id } })).toBe(1);
  } finally { await fixture.cleanup(); }
}, 900_000);

test.skipIf(!enabled)("a planner reply that breaks the schema twice leaves the confirmed examples verified and reports the failed plan", async () => {
  const fixture = await bandFixture();
  try {
    const run = await fixture.queue();
    const ai = plannerAI({ behavior: "no" });
    await runTestGeneration(fixture.ctx, ai.complete);
    const result = await prisma.testGenRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(result).toMatchObject({ status: "DONE", calls: 2 });
    expect(result.examples).toEqual(expect.arrayContaining([{ id: "PLAN", status: "dropped", reason: "PLAN_FAILED" }, { id: "EX-1", status: "verified" }]));
    expect(await refs(fixture)).toEqual(["EX-1"]);
    expect(await prisma.testPlan.count({ where: { issueId: fixture.issue.id } })).toBe(0);
  } finally { await fixture.cleanup(); }
}, 900_000);

test.skipIf(!enabled)("a changed brief invalidates the plan: the new plan replaces old derived drafts and spares approved tests", async () => {
  const fixture = await bandFixture();
  try {
    await fixture.queue();
    await runTestGeneration(fixture.ctx, plannerAI(capacityPlan(3, "low")).complete);
    const oldPlan = await prisma.testPlan.findUniqueOrThrow({ where: { issueId: fixture.issue.id } });
    const approved = await prisma.testCase.findFirstOrThrow({ where: { issueId: fixture.issue.id, criterionRef: "SC-1" } });
    await prisma.testCase.update({ where: { id: approved.id }, data: { isApproved: true } });
    const brief = { ...(fixture.brief as object), description: bandDescription + "\nReviewed oracle src/band.ts#band: floor($1 / 7) * 7" + "\nReported again." };
    const { briefHash } = await import("@bloody-roar/shared/testgen");
    const hash = briefHash(brief as never);
    await prisma.issue.update({ where: { id: fixture.issue.id }, data: { brief, briefHash: hash } });
    const run = await prisma.testGenRun.create({ data: { issueId: fixture.issue.id, createdById: fixture.user.id, briefHash: hash, sourceSha256: fixture.sha256, coverage: true } });
    const ai = plannerAI(capacityPlan(2, "low"));
    await runTestGeneration(fixture.ctx, ai.complete);
    expect(await prisma.testGenRun.findUniqueOrThrow({ where: { id: run.id } })).toMatchObject({ status: "DONE", calls: 1 });
    const plan = await prisma.testPlan.findUniqueOrThrow({ where: { issueId: fixture.issue.id } });
    expect(plan.id).not.toBe(oldPlan.id);
    const rows = await casesOf(fixture);
    expect(rows.find((row) => row.id === approved.id)).toMatchObject({ isApproved: true });
    const drafts = rows.filter((row) => !row.isApproved);
    expect(drafts.map((row) => row.criterionRef).sort()).toEqual(["EX-1", "SC-1", "SC-2"]);
    expect(drafts.every((row) => hasStableEvidence(row, hash, fixture.sha256))).toBe(true);
  } finally { await fixture.cleanup(); }
}, 900_000);

test.skipIf(!enabled)("a client answer that pushes a case out of the selection removes its unapproved draft and keeps manual and approved tests", async () => {
  const fixture = await bandFixture();
  try {
    const plan = capacityPlan(8, "low");
    plan.impact.level = "medium";
    plan.obligations[7]!.priority = "high";
    const last = plan.candidates[7]!;
    last.expected = undefined;
    last.expectedSource = { type: "open", question: "What should band return for 15?", readings: [{ expected: "14", because: "rounds down to a multiple of 7" }, { expected: "15", because: "unchanged" }] };
    await fixture.queue();
    await runTestGeneration(fixture.ctx, plannerAI(plan).complete);
    expect(await refs(fixture)).toEqual(["EX-1", "SC-1", "SC-2", "SC-3", "SC-4", "SC-5", "SC-6", "SC-7"]);

    const manual = await prisma.testCase.create({ data: { issueId: fixture.issue.id, source: "MANUAL", title: "Manual check", description: "written by the client", given: "any n", when: "band runs", then: "a multiple of 7" } });
    const approved = (await casesOf(fixture)).find((row) => row.criterionRef === "SC-1")!;
    await prisma.testCase.update({ where: { id: approved.id }, data: { isApproved: true } });
    await prisma.testPlan.update({ where: { issueId: fixture.issue.id }, data: { confirmations: { "SC-8": "14" } } });
    await fixture.queue();
    await runTestGeneration(fixture.ctx, plannerAI("unused").complete);

    const review = await casesOf(fixture);
    expect(review.map((row) => row.criterionRef).filter(Boolean).sort()).toEqual(["EX-1", "SC-1", "SC-2", "SC-3", "SC-4", "SC-5", "SC-6", "SC-8"]);
    expect(review.find((row) => row.id === manual.id)).toBeDefined();
    expect(review.find((row) => row.id === approved.id)).toMatchObject({ isApproved: true });
  } finally { await fixture.cleanup(); }
}, 900_000);

test.skipIf(!enabled)("holds a derived representation mismatch even after a plan value confirmation", async () => {
  const fixture = await feeFixture();
  try {
    const plan = feePlan();
    plan.candidates = [{ ...plan.candidates[0]!, expected: '"0"', expectedSource: { type: "rule", quote: feeDescription.slice(0, 100), appliesWhen: "VIP, 49 cents" } }];
    await prisma.testPlan.create({ data: { issueId: fixture.issue.id, briefHash: fixture.hash, sourceSha256: fixture.sha256, plan, confirmations: { "SC-1": '"0"' } } });
    const run = await fixture.queue();
    await runTestGeneration(fixture.ctx, plannerAI(plan).complete);
    const result = await prisma.testGenRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(result.examples).toEqual(expect.arrayContaining([expect.objectContaining({ id: "SC-1", status: "needs_info", reason: "ORACLE_TYPE_CONFIRMATION" })]));
    expect(await refs(fixture)).not.toContain("SC-1");
  } finally { await fixture.cleanup(); }
}, 240_000);

test.skipIf(!enabled)("regeneration replaces stable pre-upgrade plan evidence whose oracle provenance is missing", async () => {
  const fixture = await bandFixture();
  try {
    await fixture.queue();
    await runTestGeneration(fixture.ctx, plannerAI(capacityPlan(1, "low")).complete);
    const old = await prisma.testCase.findFirstOrThrow({ where: { issueId: fixture.issue.id, criterionRef: "SC-1" } });
    const validation = old.validation as Record<string, unknown> & { plan: Record<string, unknown> };
    const { provenance: _provenance, ...legacy } = validation.plan;
    await prisma.testCase.update({ where: { id: old.id }, data: { validation: JSON.parse(JSON.stringify({ ...validation, plan: legacy })) } });
    await fixture.queue();
    await runTestGeneration(fixture.ctx, plannerAI("unused").complete);
    const current = await prisma.testCase.findMany({ where: { issueId: fixture.issue.id, criterionRef: "SC-1" } });
    expect(current).toHaveLength(1);
    expect(current[0]!.id).not.toBe(old.id);
    expect(current[0]!.validation).toMatchObject({ plan: { provenance: "reviewed_rule" } });
  } finally { await fixture.cleanup(); }
}, 300_000);
