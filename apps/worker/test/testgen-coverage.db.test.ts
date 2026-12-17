import { expect, test } from "bun:test";
import { prisma } from "@bloody-roar/database";
import { CoveragePlan, hasStableEvidence, testApprovalEligible } from "@bloody-roar/shared/testgen";
import { runTestGeneration } from "../src/jobs/testgen";
import { bandCall, capacityPlan, feeFile, feePlan, feeSources, searchFile, searchPlan, searchSources } from "./testgen-plan-fixtures";
import { bandFixture, casesOf, feeFixture, failingOn, plannerAI, refs, searchFixture } from "./testgen-fixture";

const enabled = Boolean(process.env.TEST_DATABASE_URL && process.env.DOCKER_TESTS);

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

test.skipIf(!enabled)("a client-confirmed value the code does not return yet becomes a bug, not a guard question", async () => {
  const fixture = await bandFixture();
  try {
    const plan = capacityPlan(1, "low");
    const confirmed = plan.candidates[0]!;
    Object.assign(confirmed, { kind: "guard", target: bandCall(11), partition: "remainder 4 of 11", observable: "band(11)", expected: undefined });
    confirmed.expectedSource = { type: "open", question: "What should band return for 11?", readings: [{ expected: "7", because: "rounds down to a multiple of 7" }, { expected: "14", because: "rounds to the nearest" }] };
    await prisma.testPlan.create({ data: { issueId: fixture.issue.id, briefHash: fixture.hash, sourceSha256: fixture.sha256, plan: CoveragePlan.parse(plan), confirmations: { "SC-1": "7" } } });
    const run = await fixture.queue();
    await runTestGeneration(fixture.ctx, plannerAI("unused").complete);
    const result = await prisma.testGenRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(result.examples).toEqual(expect.arrayContaining([expect.objectContaining({ id: "SC-1", status: "verified" })]));
    expect(JSON.stringify(result.examples)).not.toContain("GUARD_DIFFERS");
    const bug = (await casesOf(fixture)).find((row) => row.criterionRef === "SC-1");
    expect(bug).toMatchObject({ expectBaseFail: true, validation: { kind: "bug", plan: { basis: "client" } } });
    const issue = await prisma.issue.findUniqueOrThrow({ where: { id: fixture.issue.id }, include: { testPlan: true, sourceSnapshot: true } });
    expect(testApprovalEligible(bug!, issue)).toBe(true);
  } finally { await fixture.cleanup(); }
}, 300_000);
