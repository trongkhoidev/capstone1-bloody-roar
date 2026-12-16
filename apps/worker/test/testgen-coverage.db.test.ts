import { expect, test } from "bun:test";
import { prisma } from "@bloody-roar/database";
import { CoveragePlan, hasStableEvidence, testApprovalEligible } from "@bloody-roar/shared/testgen";
import { runTestGeneration } from "../src/jobs/testgen";
import { runInSandbox } from "../src/runner/sandbox";
import { bandDescription, bandFile, bandSeed, bandSources, capacityPlan, feeDescription, feeFile, feePlan, feeSources, searchDescription, searchFile, searchPlan, searchSources } from "./testgen-plan-fixtures";
import { coverageFixture, plannerAI } from "./testgen-fixture";

const enabled = Boolean(process.env.TEST_DATABASE_URL && process.env.DOCKER_TESTS);
type Fixture = Awaited<ReturnType<typeof coverageFixture>>;

const searchFixture = () => coverageFixture({
  files: { [searchFile]: searchSources.baseline }, description: searchDescription + "\nReviewed oracle src/search.ts#firstIndex: indexOf($1, $2)",
  seeds: [
    { id: "EX-1", kind: "bug", call: { file: searchFile, export: "firstIndex", args: ["[1,2,2,2,3,4]", "2"] }, expected: "1" },
    { id: "EX-2", kind: "guard", call: { file: searchFile, export: "firstIndex", args: ["[1,3,5]", "3"] }, expected: "1" },
  ],
});
const feeFixture = () => coverageFixture({
  files: { [feeFile]: feeSources.baseline }, description: feeDescription + '\nReviewed oracle src/fees.ts#computeFee: if(eq($2, "VIP"), floor($1 * 100 / 10000), max(floor($1 * 250 / 10000), 50))',
  seeds: [{ id: "EX-1", kind: "bug", call: { file: feeFile, export: "computeFee", args: ["1000", '"VIP"'] }, expected: "10" }],
});
const bandFixture = () => coverageFixture({ files: { [bandFile]: bandSources.baseline }, description: bandDescription + "\nReviewed oracle src/band.ts#band: floor($1 / 7) * 7", seeds: [bandSeed] });

const casesOf = (fixture: Fixture) => prisma.testCase.findMany({ where: { issueId: fixture.issue.id }, orderBy: [{ criterionRef: "asc" }, { id: "asc" }] });
const refs = async (fixture: Fixture) => (await casesOf(fixture)).map((row) => row.criterionRef).sort();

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

async function failingOn(fixture: Fixture, name: string, source: string, file: string) {
  const cases = await casesOf(fixture);
  const { storagePath } = await fixture.archive(name, { [file]: source });
  const run = await runInSandbox({ snapshotPath: storagePath, framework: "VITEST", installCommand: "", files: cases.map((row) => ({ id: row.id, path: row.testFilePath!, code: row.testCode! })) });
  expect(run.results).toHaveLength(cases.length);
  return cases.filter((row) => run.results.find((item) => item.testCaseId === row.id)?.status === "failed").map((row) => row.criterionRef).sort();
}

test.skipIf(!enabled)("plans, probes each derived input, verifies in a batch and catches each deliberately wrong version (sorted-array fixture)", async () => {
  const fixture = await searchFixture();
  try {
    const run = await fixture.queue();
    const plan = searchPlan();
    plan.impact.level = "high";
    const ai = plannerAI(plan);
    await runTestGeneration(fixture.ctx, ai.complete);
    const result = await prisma.testGenRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(result, result.error ?? "").toMatchObject({ status: "DONE", calls: 1, sandboxRuns: 13 });
    expect(ai.requests[0]!.prompt).toContain("firstIndex");
    expect(await refs(fixture)).toEqual(["EX-1", "EX-2", "SC-1", "SC-10", "SC-2", "SC-3", "SC-4", "SC-5", "SC-6", "SC-7", "SC-8"]);
    const rows = await casesOf(fixture);
    for (const row of rows) expect(hasStableEvidence(row, fixture.hash, fixture.sha256), row.criterionRef ?? "").toBe(true);
    expect(rows.filter((row) => row.expectBaseFail).map((row) => row.criterionRef)).toEqual(["EX-1", "SC-1", "SC-10", "SC-2"]);
    const derived = rows.find((row) => row.criterionRef === "SC-1")!;
    expect(derived.validation).toMatchObject({ templateVersion: "plan-v1", plan: { obligation: "O-1", basis: "derived", derivation: "indexOf($1, $2)", hypothesis: "returns the middle duplicate" }, example: { id: "SC-1", actual: "2", expected: "1" } });
    expect(derived.testCode).toContain('brExpect(await brTarget(JSON.parse("[1,2,2,2,3]"), 2), 1)');
    const probes = await prisma.bugProbe.findMany({ where: { issueId: fixture.issue.id, status: "DONE" } });
    expect(new Set(probes.map((probe) => probe.callHash)).size).toBe(11);
    expect(result.examples).toEqual(expect.arrayContaining([expect.objectContaining({ id: "SC-5", status: "verified" })]));
    expect(JSON.stringify(result.examples)).not.toContain("SC-9");

    expect(await failingOn(fixture, "correct", searchSources.correct, searchFile)).toEqual([]);
    expect(await failingOn(fixture, "any-index", searchSources.baseline, searchFile)).toEqual(["EX-1", "SC-1", "SC-10", "SC-2"]);
    expect(await failingOn(fixture, "drops-last", searchSources.dropsLast, searchFile)).toEqual(["SC-3", "SC-4"]);
    expect(await failingOn(fixture, "insertion-point", searchSources.insertionPoint, searchFile)).toEqual(["SC-5", "SC-6", "SC-7", "SC-8"]);
  } finally { await fixture.cleanup(); }
}, 900_000);

test.skipIf(!enabled)("a spec gap becomes needs_info although the baseline is stable, and a client confirmation adds the case later without touching the rest (money fixture)", async () => {
  const fixture = await feeFixture();
  try {
    const run = await fixture.queue();
    await runTestGeneration(fixture.ctx, plannerAI(feePlan()).complete);
    expect(await prisma.testGenRun.findUniqueOrThrow({ where: { id: run.id } })).toMatchObject({ status: "DONE" });
    expect(await refs(fixture)).toEqual(["EX-1", "SC-1", "SC-2", "SC-3", "SC-4", "SC-5", "SC-6"]);
    const first = await casesOf(fixture);
    const code = (id: string) => first.find((row) => row.criterionRef === id)!.testCode!;
    for (const [id, input, tier, amount] of [["SC-1", 49, "VIP", 0], ["SC-2", 1000, "STANDARD", 50], ["SC-3", 100000, "STANDARD", 2500], ["SC-4", 2399, "STANDARD", 59], ["SC-5", 1999, "STANDARD", 50], ["SC-6", 1999, "VIP", 19]] as const) {
      expect(code(id)).toContain(`brExpect(await brTarget(${input}, "${tier}"), ${amount})`);
    }
    expect(await failingOn(fixture, "correct", feeSources.correct, feeFile)).toEqual([]);
    expect(await failingOn(fixture, "rounds-nearest", feeSources.roundsNearest, feeFile)).toEqual(["SC-4", "SC-6"]);
    expect(await failingOn(fixture, "no-minimum", feeSources.noMinimum, feeFile)).toEqual(["SC-2", "SC-5"]);

    await prisma.testPlan.update({ where: { issueId: fixture.issue.id }, data: { confirmations: { "SC-7": "0", "SC-8": "50" } } });
    const second = await fixture.queue();
    const never = plannerAI("not json");
    await runTestGeneration(fixture.ctx, never.complete);
    expect(never.requests).toHaveLength(0);
    expect(await prisma.testGenRun.findUniqueOrThrow({ where: { id: second.id } })).toMatchObject({ status: "DONE", calls: 0 });
    expect(await refs(fixture)).toEqual(["EX-1", "SC-1", "SC-2", "SC-3", "SC-4", "SC-5", "SC-6", "SC-7", "SC-8"]);
    const after = await casesOf(fixture);
    for (const row of first.filter((item) => item.criterionRef !== "EX-1")) expect(after.find((item) => item.id === row.id)?.testCode).toBe(row.testCode);
    expect(after.find((row) => row.criterionRef === "SC-7")).toMatchObject({ expectBaseFail: true, validation: { plan: { basis: "client" } } });
    expect(after.find((row) => row.criterionRef === "SC-7")!.testCode).toContain('brExpect(await brTarget(0, "STANDARD"), 0)');
    expect(await failingOn(fixture, "no-minimum-2", feeSources.noMinimum, feeFile)).toEqual(["SC-2", "SC-5"]);
  } finally { await fixture.cleanup(); }
}, 900_000);

test.skipIf(!enabled)("a run cancelled between batches keeps the finished batch, and a retry with the same plan adds the rest without duplicates or touching manual and approved tests", async () => {
  const fixture = await bandFixture();
  try {
    const manual = await prisma.testCase.create({ data: { issueId: fixture.issue.id, title: "Manual check", description: "Written by the client", given: "a value", when: "banded", then: "a multiple of 7", source: "MANUAL", testCode: "export {};", testFilePath: "__bloodyroar__/manual.test.ts" } });
    const approved = await prisma.testCase.create({ data: { issueId: fixture.issue.id, title: "Approved check", description: "Approved earlier", given: "a value", when: "banded", then: "a multiple of 7", source: "AI", isApproved: true, testCode: "export {};", testFilePath: "__bloodyroar__/approved.test.ts", criterionRef: "SC-99" } });
    const before = [manual, approved];
    const first = await fixture.queue();
    let stages = 0;
    const ext = prisma.$extends({ query: { testGenRun: { async updateMany({ args, query }) {
      if (args.data.stage === "RUNNING_BASE" && ++stages === 3) await prisma.testGenRun.update({ where: { id: first.id }, data: { status: "CANCELLED" } });
      return query(args);
    } } } });
    await runTestGeneration({ ...fixture.ctx, db: ext as unknown as typeof prisma }, plannerAI(capacityPlan(14)).complete);
    expect(await prisma.testGenRun.findUniqueOrThrow({ where: { id: first.id } })).toMatchObject({ status: "CANCELLED" });
    const partial = (await casesOf(fixture)).filter((row) => row.source === "AI" && !row.isApproved);
    expect(partial.map((row) => row.criterionRef).sort()).toEqual(["EX-1", "SC-1", "SC-10", "SC-2", "SC-3", "SC-4", "SC-5", "SC-6", "SC-7", "SC-8", "SC-9"]);

    const second = await fixture.queue();
    const idle = plannerAI("unused");
    await runTestGeneration(fixture.ctx, idle.complete);
    expect(idle.requests).toHaveLength(0);
    expect(await prisma.testGenRun.findUniqueOrThrow({ where: { id: second.id } })).toMatchObject({ status: "DONE", calls: 0 });
    const all = await casesOf(fixture);
    const drafts = all.filter((row) => row.source === "AI" && !row.isApproved);
    expect(drafts.map((row) => row.criterionRef).sort()).toEqual(["EX-1", ...Array.from({ length: 14 }, (_, i) => `SC-${i + 1}`)].sort());
    for (const row of partial.filter((item) => item.criterionRef !== "EX-1")) expect(drafts.find((item) => item.criterionRef === row.criterionRef)?.id).toBe(row.id);
    expect(await prisma.testCase.findMany({ where: { id: { in: before.map((row) => row.id) } }, orderBy: { id: "asc" } })).toEqual([...before].sort((a, b) => a.id < b.id ? -1 : 1));
    expect(await prisma.bugProbe.count({ where: { issueId: fixture.issue.id, status: "DONE" } })).toBe(15);
  } finally { await fixture.cleanup(); }
}, 900_000);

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

test.skipIf(!enabled)("a coverage run leaves an approved confirmed example alone instead of regenerating it", async () => {
  const fixture = await bandFixture();
  try {
    await fixture.queue();
    await runTestGeneration(fixture.ctx, plannerAI(capacityPlan(1, "low")).complete);
    const approved = await prisma.testCase.update({ where: { id: (await prisma.testCase.findFirstOrThrow({ where: { issueId: fixture.issue.id, criterionRef: "EX-1" } })).id }, data: { isApproved: true } });
    const run = await fixture.queue();
    await runTestGeneration(fixture.ctx, plannerAI("unused").complete);
    const result = await prisma.testGenRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(JSON.stringify(result.examples)).not.toContain("EX-1");
    const rows = (await casesOf(fixture)).filter((row) => row.criterionRef === "EX-1");
    expect(rows).toEqual([approved]);
  } finally { await fixture.cleanup(); }
}, 300_000);

test.skipIf(!enabled)("a client-confirmed value the code already returns becomes a guard, while a derived one is still not reproduced", async () => {
  const fixture = await bandFixture();
  try {
    const plan = capacityPlan(2, "low");
    for (const candidate of plan.candidates) candidate.kind = "bug";
    const confirmed = plan.candidates[0]!;
    confirmed.expected = undefined;
    confirmed.expectedSource = { type: "open", question: "What should band return for 8?", readings: [{ expected: "7", because: "rounds down to a multiple of 7" }, { expected: "8", because: "unchanged" }] };
    await prisma.testPlan.create({ data: { issueId: fixture.issue.id, briefHash: fixture.hash, sourceSha256: fixture.sha256, plan: CoveragePlan.parse(plan), confirmations: { "SC-1": "7" } } });
    const run = await fixture.queue();
    await runTestGeneration(fixture.ctx, plannerAI("unused").complete);
    const result = await prisma.testGenRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(result.examples).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "SC-1", status: "verified" }),
      expect.objectContaining({ id: "SC-2", status: "dropped", reason: "NOT_REPRODUCED" }),
    ]));
    const guard = (await casesOf(fixture)).find((row) => row.criterionRef === "SC-1");
    expect(guard).toMatchObject({ expectBaseFail: false, baseStatus: "passed", validation: { kind: "guard", plan: { basis: "client" } } });
    const issue = await prisma.issue.findUniqueOrThrow({ where: { id: fixture.issue.id }, include: { testPlan: true, sourceSnapshot: true } });
    expect(testApprovalEligible(guard!, issue)).toBe(true);
  } finally { await fixture.cleanup(); }
}, 300_000);
