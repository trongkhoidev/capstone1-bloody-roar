import { afterEach, expect, mock, test } from "bun:test";
import { prisma } from "@bloody-roar/database";
import { hasStableEvidence } from "@bloody-roar/shared/testgen";
import * as real from "../src/runner/sandbox";
import { bandDescription, bandFile, bandSeed, bandSources, capacityPlan } from "./testgen-plan-fixtures";
import { coverageFixture, plannerAI } from "./testgen-fixture";

type Sandbox = typeof real.runInSandbox;
type Result = Awaited<ReturnType<Sandbox>>;
let fault: ((result: Result, input: Parameters<Sandbox>[0], call: number) => Promise<Result> | Result) | null = null;
let calls = 0;
const realRun = real.runInSandbox, exports = { ...real };
mock.module("../src/runner/sandbox", () => ({ ...exports, runInSandbox: async (input: Parameters<Sandbox>[0]) => {
  const result = await realRun(input);
  return fault ? fault(result, input, ++calls) : result;
} }));
const { runTestGeneration } = await import("../src/jobs/testgen");
afterEach(() => { fault = null; calls = 0; });

const enabled = Boolean(process.env.TEST_DATABASE_URL && process.env.DOCKER_TESTS);
const bandFixture = () => coverageFixture({ files: { [bandFile]: bandSources.baseline }, description: bandDescription + "\nReviewed oracle src/band.ts#band: floor($1 / 7) * 7", seeds: [bandSeed] });
const drafts = async (issueId: string) => (await prisma.testCase.findMany({ where: { issueId }, orderBy: { criterionRef: "asc" } }));
const isProbe = (input: Parameters<Sandbox>[0]) => Boolean(input.probe);

test.skipIf(!enabled)("a flaky case is dropped on the confirmation run and the stable ones are kept", async () => {
  const fixture = await bandFixture();
  try {
    const run = await fixture.queue();
    let verifies = 0;
    fault = (result, input) => {
      if (isProbe(input) || input.files.length !== 6 || ++verifies !== 2) return result;
      return { ...result, status: "failed" as const, results: result.results.map((item) => item.testCaseId === "obs-SC-2" ? { ...item, status: "failed" as const, message: "Error: boom", assertion: false } : item) };
    };
    await runTestGeneration(fixture.ctx, plannerAI(capacityPlan(3, "low")).complete);
    const result = await prisma.testGenRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(result, result.error ?? "").toMatchObject({ status: "DONE" });
    expect(result.examples).toEqual(expect.arrayContaining([expect.objectContaining({ id: "SC-2", status: "dropped", reason: "FLAKY" }), expect.objectContaining({ id: "SC-1", status: "verified" }), expect.objectContaining({ id: "SC-3", status: "verified" })]));
    expect((await drafts(fixture.issue.id)).map((row) => row.criterionRef)).toEqual(["EX-1", "SC-1", "SC-3"]);
  } finally { await fixture.cleanup(); }
}, 900_000);

test.skipIf(!enabled)("a probe timeout drops only that candidate and is not taken as proof of a bug", async () => {
  const fixture = await bandFixture();
  try {
    const run = await fixture.queue();
    let probes = 0;
    fault = (result, input) => isProbe(input) && ++probes === 2 ? { ...result, status: "timeout" as const, measurement: undefined } : result;
    await runTestGeneration(fixture.ctx, plannerAI(capacityPlan(3, "low")).complete);
    const result = await prisma.testGenRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(result).toMatchObject({ status: "DONE" });
    expect(result.examples).toEqual(expect.arrayContaining([expect.objectContaining({ id: "SC-2", status: "dropped", reason: "TIMEOUT" })]));
    expect((await drafts(fixture.issue.id)).map((row) => row.criterionRef)).toEqual(["EX-1", "SC-1", "SC-3"]);
    expect(await prisma.bugProbe.findMany({ where: { issueId: fixture.issue.id, status: "FAILED" } })).toHaveLength(1);
  } finally { await fixture.cleanup(); }
}, 900_000);

test.skipIf(!enabled)("a probe that goes stale before publishing cancels the batch without persisting it", async () => {
  const fixture = await bandFixture();
  try {
    const run = await fixture.queue();
    fault = async (result, input) => {
      if (!isProbe(input) && input.files.length === 6) await prisma.bugProbe.updateMany({ where: { issueId: fixture.issue.id, call: { path: ["args"], equals: ["9"] } }, data: { actual: "stale" } });
      return result;
    };
    await runTestGeneration(fixture.ctx, plannerAI(capacityPlan(3, "low")).complete);
    expect(await prisma.testGenRun.findUniqueOrThrow({ where: { id: run.id } })).toMatchObject({ status: "CANCELLED" });
    expect((await drafts(fixture.issue.id)).map((row) => row.criterionRef)).toEqual(["EX-1"]);
  } finally { await fixture.cleanup(); }
}, 900_000);

test.skipIf(!enabled)("a snapshot that changes between the first run and the confirmation run cancels the batch and keeps what was published", async () => {
  const fixture = await bandFixture();
  try {
    const run = await fixture.queue();
    let verifies = 0;
    fault = async (result, input) => {
      if (!isProbe(input) && input.files.length === 6 && ++verifies === 1) await prisma.sourceSnapshot.update({ where: { issueId: fixture.issue.id }, data: { sha256: "c".repeat(64) } });
      return result;
    };
    await runTestGeneration(fixture.ctx, plannerAI(capacityPlan(3, "low")).complete);
    expect(await prisma.testGenRun.findUniqueOrThrow({ where: { id: run.id } })).toMatchObject({ status: "CANCELLED" });
    expect((await drafts(fixture.issue.id)).map((row) => row.criterionRef)).toEqual(["EX-1"]);
  } finally { await fixture.cleanup(); }
}, 900_000);

test.skipIf(!enabled)("budget runs out before the confirmation: derived cases stay unconfirmed and reverifying one case reruns only that case", async () => {
  const fixture = await bandFixture();
  try {
    const first = await fixture.queue();
    let reruns = 0;
    const ext = prisma.$extends({ query: { testGenRun: { async updateMany({ args, query }) {
      if (args.data.stage === "RERUNNING" && ++reruns === 2) elapsed = 21 * 60_000;
      return query(args);
    } } } });
    let elapsed = 0;
    await runTestGeneration({ ...fixture.ctx, db: ext as unknown as typeof prisma, now: () => new Date(Date.now() + elapsed) }, plannerAI(capacityPlan(3, "low")).complete);
    const result = await prisma.testGenRun.findUniqueOrThrow({ where: { id: first.id } });
    expect(result, result.error ?? "").toMatchObject({ status: "DONE" });
    expect(result.examples).toEqual(expect.arrayContaining([{ id: "EX-1", status: "verified" }, expect.objectContaining({ id: "SC-1", status: "unconfirmed", reason: "BUDGET" })]));
    const before = await drafts(fixture.issue.id);
    const unconfirmed = before.filter((row) => (row.validation as { rerun?: string }).rerun === "budget");
    expect(unconfirmed.map((row) => row.criterionRef)).toEqual(["SC-1", "SC-2", "SC-3"]);
    expect(before.filter((row) => hasStableEvidence(row, fixture.hash, fixture.sha256)).map((row) => row.criterionRef)).toEqual(["EX-1"]);

    const target = unconfirmed[1]!;
    const second = await prisma.testGenRun.create({ data: { issueId: fixture.issue.id, createdById: fixture.user.id, briefHash: fixture.hash, sourceSha256: fixture.sha256, reverifyCaseId: target.id } });
    elapsed = 0;
    const idle = plannerAI("unused");
    await runTestGeneration({ ...fixture.ctx, db: prisma }, idle.complete);
    expect(idle.requests).toHaveLength(0);
    expect(await prisma.testGenRun.findUniqueOrThrow({ where: { id: second.id } })).toMatchObject({ status: "DONE", sandboxRuns: 2, calls: 0 });
    const after = await drafts(fixture.issue.id);
    expect(hasStableEvidence(after.find((row) => row.id === target.id)!, fixture.hash, fixture.sha256)).toBe(true);
    for (const row of before.filter((item) => item.id !== target.id)) expect(after.find((item) => item.id === row.id)).toEqual(row);
  } finally { await fixture.cleanup(); }
}, 900_000);
