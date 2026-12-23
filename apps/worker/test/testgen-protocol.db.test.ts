import { expect, test } from "bun:test";
import { prisma } from "@bloody-roar/database";
import { completeAI } from "@bloody-roar/shared/ai/model-router";
import { testGenerationLimits, runTestGeneration } from "../src/jobs/testgen";
import { coverageFixture, fixtureCompletion, plannerAI, testgenFixture } from "./testgen-fixture";
import { bandDescription, bandFile, bandSeed, bandSources, capacityPlan } from "./testgen-plan-fixtures";

test("coverage budget returns to normal at midnight in Vietnam", () => {
  const today = new Date("2026-12-18T23:59:59+07:00");
  const tomorrow = new Date("2026-12-19T00:00:00+07:00");
  expect(testGenerationLimits(today, true)).toEqual({ input: 160_000, output: 48_000, repair: 48_000, total: 96_000 });
  expect(testGenerationLimits(tomorrow, true)).toEqual({ input: 60_000, output: 20_000, repair: 20_000, total: 40_000 });
  expect(testGenerationLimits(today, false)).toEqual({ input: 160_000, output: 18_000, repair: 12_000, total: 60_000 });
  expect(testGenerationLimits(tomorrow, false)).toEqual({ input: 60_000, output: 6000, repair: 4000, total: 20_000 });
});

for (const failure of ["length", "timeout"]) {
  test.skipIf(!process.env.TEST_DATABASE_URL || !process.env.DOCKER_TESTS)(`full coverage retry after ${failure} uses the repair model and a fresh output allowance`, async () => {
    const fixture = await coverageFixture({ files: { [bandFile]: bandSources.baseline }, description: bandDescription, seeds: [bandSeed] });
    const requests: Array<{ model: string; max_tokens: number; timeout?: number | undefined }> = [];
    const env = { DEEPSEEK_API_KEY: "fixture", DEEPSEEK_MODEL_TESTGEN: "deepseek-flash", DEEPSEEK_MODEL_PLAN_REPAIR: "deepseek-v4-pro", AI_BASE_URL: "" };
    const original = Object.keys(env).map(key => [key, process.env[key]] as const);
    Object.assign(process.env, env);
    try {
      const run = await fixture.queue();
      const limits = testGenerationLimits(fixture.ctx.now(), true);
      await runTestGeneration(fixture.ctx, (input, deps) => completeAI(input, { ...deps, fetcher: async (_, init) => {
        const body = JSON.parse(String(init?.body));
        requests.push({ model: body.model, max_tokens: body.max_tokens, timeout: input.timeoutMs });
        const first = requests.length === 1;
        if (first && failure === "timeout") throw new DOMException("timeout", "AbortError");
        return Response.json({
          choices: [{ finish_reason: first ? "length" : "stop", message: { content: first ? '{"behavior":' : JSON.stringify(capacityPlan(1, "low")) } }],
          usage: { prompt_tokens: limits.input / 2, completion_tokens: first ? body.max_tokens : 600 },
        });
      } }));
      expect(requests).toEqual([
        { model: "deepseek-flash", max_tokens: limits.output, timeout: 240_000 },
        { model: "deepseek-v4-pro", max_tokens: limits.output, timeout: 240_000 },
      ]);
      const result = await prisma.testGenRun.findUniqueOrThrow({ where: { id: run.id } });
      expect(result.completionTokens).toBe(failure === "length" ? limits.output + 600 : 600);
      expect(await prisma.testPlan.count({ where: { issueId: fixture.issue.id } })).toBe(1);
    } finally {
      for (const [key, value] of original) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      await fixture.cleanup();
    }
  }, 300_000);
}

async function confirmBandPlan(fixture: Awaited<ReturnType<typeof coverageFixture>>) {
  await prisma.testPlan.update({ where: { issueId: fixture.issue.id }, data: { confirmations: { "SC-1": "7", "SC-2": "7" } } });
  await fixture.queue();
  await runTestGeneration(fixture.ctx, plannerAI("unused").complete);
}

test.skipIf(!process.env.TEST_DATABASE_URL)("never runs or publishes interrupted provider output after the bounded repair", async () => {
  const fixture = await testgenFixture();
  const endpoint = process.env.AI_BASE_URL;
  process.env.AI_BASE_URL = "http://localhost:4019/v1";
  try {
    await runTestGeneration(fixture.ctx, (input, deps) => completeAI(input, { ...deps, fetcher: async () => Response.json({ choices: [{ finish_reason: "content_filter", message: { content: fixtureCompletion() } }], usage: { prompt_tokens: 10, completion_tokens: 30 } }) }));
    const run = await prisma.testGenRun.findUniqueOrThrow({ where: { id: fixture.run.id } });
    expect(run).toMatchObject({ status: "FAILED", calls: 2, sandboxRuns: 0, examples: [{ id: "EX-1", status: "dropped", reason: "OUTPUT_INCOMPLETE" }] });
    expect(await prisma.testCase.count({ where: { issueId: fixture.issue.id } })).toBe(0);
  } finally {
    if (endpoint === undefined) delete process.env.AI_BASE_URL; else process.env.AI_BASE_URL = endpoint;
    await fixture.cleanup();
  }
});

test.skipIf(!process.env.TEST_DATABASE_URL || !process.env.DOCKER_TESTS)("retains a verified sibling when the schema repair still omits testCode", async () => {
  const fixture = await testgenFixture("2", "2.5", [{ id: "EX-2", input: "fee(100)", actual: "2", expected: "2.5" }]);
  const candidate = JSON.parse(fixtureCompletion()).cases[0];
  let calls = 0;
  const provider = plannerAI(() => ({ cases: ++calls === 1 ? [candidate, { ...candidate, exampleId: "EX-2", testCode: undefined }] : [{ ...candidate, exampleId: "EX-2", testCode: undefined }], skipped: [] }));
  try {
    await runTestGeneration(fixture.ctx, provider.complete);
    const run = await prisma.testGenRun.findUniqueOrThrow({ where: { id: fixture.run.id } });
    const cases = await prisma.testCase.findMany({ where: { issueId: fixture.issue.id } });
    expect(run.status).toBe("DONE");
    expect(cases).toHaveLength(1);
    expect(cases[0]?.criterionRef).toBe("EX-1");
    expect(run.examples).toContainEqual(expect.objectContaining({ id: "EX-2", reason: "INVALID_SCHEMA" }));
    expect(provider.requests[1]?.prompt).toContain("cases.1.testCode");
    expect(provider.requests[1]?.prompt).not.toContain('"exampleId":"EX-1","kind"');
  } finally { await fixture.cleanup(); }
}, 300_000);

test.skipIf(!process.env.TEST_DATABASE_URL)("reports output exhaustion after one repair without executing even complete-looking truncated JSON", async () => {
  const fixture = await testgenFixture();
  const endpoint = process.env.AI_BASE_URL;
  process.env.AI_BASE_URL = "http://localhost:4019/v1";
  try {
    await runTestGeneration(fixture.ctx, (input, deps) => completeAI(input, { ...deps, fetcher: async () => Response.json({ choices: [{ finish_reason: "length", message: { content: fixtureCompletion() } }], usage: { prompt_tokens: 10, completion_tokens: 30 } }) }));
    const run = await prisma.testGenRun.findUniqueOrThrow({ where: { id: fixture.run.id } });
    expect(run).toMatchObject({ status: "FAILED", calls: 2, sandboxRuns: 0, examples: [{ id: "EX-1", status: "dropped", reason: "OUTPUT_TRUNCATED" }] });
    expect(await prisma.testCase.count({ where: { issueId: fixture.issue.id } })).toBe(0);
    const audit = await prisma.aILog.findMany({ where: { runId: run.id } });
    expect(audit).toHaveLength(2);
    expect(audit.every(row => row.status === "ERROR" && row.errorMessage?.includes("OUTPUT_TRUNCATED"))).toBe(true);
  } finally {
    if (endpoint === undefined) delete process.env.AI_BASE_URL; else process.env.AI_BASE_URL = endpoint;
    await fixture.cleanup();
  }
});

test.skipIf(!process.env.TEST_DATABASE_URL || !process.env.DOCKER_TESTS)("retains the coverage candidate with a valid schema after one bounded repair fails on its sibling", async () => {
  const fixture = await coverageFixture({ files: { [bandFile]: bandSources.baseline }, description: bandDescription, seeds: [bandSeed] });
  const plan = capacityPlan(2, "low");
  const provider = plannerAI({ ...plan, candidates: plan.candidates.map((candidate, i) => i === 0 ? { ...candidate, expected: 30 } : candidate) });
  try {
    const queued = await fixture.queue();
    await runTestGeneration(fixture.ctx, provider.complete);
    const run = await prisma.testGenRun.findUniqueOrThrow({ where: { id: queued.id } });
    expect(run).toMatchObject({ status: "DONE", calls: 2 });
    await confirmBandPlan(fixture);
    const tests = await prisma.testCase.findMany({ where: { issueId: fixture.issue.id } });
    expect(tests.map(row => row.criterionRef).sort()).toEqual(["EX-1", "SC-2"]);
    const stored = await prisma.testPlan.findUniqueOrThrow({ where: { issueId: fixture.issue.id } });
    expect(stored.plan).toMatchObject({ gaps: [], rejectedCandidates: expect.arrayContaining([expect.objectContaining({ reason: expect.stringContaining("candidates.0.expected") })]) });
    expect(provider.requests[1]?.prompt).toContain("candidates.0.expected");
  } finally { await fixture.cleanup(); }
}, 300_000);

for (const reference of ["fault", "obligation"] as const) {
  test.skipIf(!process.env.TEST_DATABASE_URL || !process.env.DOCKER_TESTS)(`retains a repaired candidate that declares its missing ${reference} and preserves the valid sibling`, async () => {
    const fixture = await coverageFixture({ files: { [bandFile]: bandSources.baseline }, description: bandDescription, seeds: [bandSeed] });
    const valid = capacityPlan(2, "low");
    const candidates = valid.candidates.map((candidate, i) => i === 0 ? { ...candidate, [reference]: reference === "fault" ? "F-99" : "O-99" } : candidate);
    const initial = { ...valid, candidates };
    const repaired = { ...initial, candidates: candidates.map((candidate, i) => i === 1 ? { ...candidate, expected: "999" } : candidate), ...(reference === "fault" ? { faults: [{ id: "F-99", text: "Wrong handling of the first band" }] } : { obligations: [...valid.obligations, { ...valid.obligations[0]!, id: "O-99" }] }) };
    let round = 0;
    const provider = plannerAI(() => ++round === 1 ? initial : repaired);
    try {
      const queued = await fixture.queue();
      await runTestGeneration(fixture.ctx, provider.complete);
      const run = await prisma.testGenRun.findUniqueOrThrow({ where: { id: queued.id } });
      expect(run).toMatchObject({ status: "DONE", calls: 2 });
      await confirmBandPlan(fixture);
      const tests = await prisma.testCase.findMany({ where: { issueId: fixture.issue.id } });
      expect(tests.map(row => row.criterionRef).sort()).toEqual(["EX-1", "SC-1", "SC-2"]);
      const stored = await prisma.testPlan.findUniqueOrThrow({ where: { issueId: fixture.issue.id } });
      expect(stored.plan).toMatchObject(reference === "fault" ? { faults: expect.arrayContaining([expect.objectContaining({ id: "F-99" })]) } : { obligations: expect.arrayContaining([expect.objectContaining({ id: "O-99" })]) });
      expect(stored.plan).toMatchObject({ candidates: expect.arrayContaining([valid.candidates[1]]) });
      expect(provider.requests[1]?.prompt).toContain(`candidates.0.${reference}`);
    } finally { await fixture.cleanup(); }
  }, 300_000);
}

test.skipIf(!process.env.TEST_DATABASE_URL || !process.env.DOCKER_TESTS)("keeps the valid sibling when merging repaired metadata would exceed the plan limits", async () => {
  const fixture = await coverageFixture({ files: { [bandFile]: bandSources.baseline }, description: bandDescription, seeds: [bandSeed] });
  const valid = capacityPlan(2, "low");
  const initial = { ...valid, candidates: valid.candidates.map((candidate, i) => i === 0 ? { ...candidate, expected: 30 } : candidate) };
  const repaired = { ...valid, obligations: Array.from({ length: 30 }, (_, i) => ({ ...valid.obligations[0]!, id: `O-${i + 3}` })), candidates: [{ ...valid.candidates[0]!, obligation: "O-3" }] };
  let round = 0;
  const provider = plannerAI(() => ++round === 1 ? initial : repaired);
  try {
    const queued = await fixture.queue();
    await runTestGeneration(fixture.ctx, provider.complete);
    const run = await prisma.testGenRun.findUniqueOrThrow({ where: { id: queued.id } });
    expect(run).toMatchObject({ status: "DONE", calls: 2 });
    await confirmBandPlan(fixture);
    const tests = await prisma.testCase.findMany({ where: { issueId: fixture.issue.id } });
    expect(tests.map(row => row.criterionRef).sort()).toEqual(["EX-1", "SC-2"]);
    const stored = await prisma.testPlan.findUniqueOrThrow({ where: { issueId: fixture.issue.id } });
    expect(stored.plan).toMatchObject({ obligations: valid.obligations, gaps: [], repairDiagnostics: [expect.stringContaining("Repair exceeded plan limits")] });
  } finally { await fixture.cleanup(); }
}, 300_000);

test.skipIf(!process.env.TEST_DATABASE_URL || !process.env.DOCKER_TESTS)("retains the identity and rejection when repair omits an invalid candidate entirely", async () => {
  const fixture = await coverageFixture({ files: { [bandFile]: bandSources.baseline }, description: bandDescription, seeds: [bandSeed] });
  const valid = capacityPlan(2, "low");
  const initial = { ...valid, candidates: valid.candidates.map((candidate, i) => i === 0 ? { ...candidate, expected: 30 } : candidate) };
  let round = 0;
  const provider = plannerAI(() => ++round === 1 ? initial : { ...valid, candidates: [valid.candidates[1]] });
  try {
    const queued = await fixture.queue();
    await runTestGeneration(fixture.ctx, provider.complete);
    const run = await prisma.testGenRun.findUniqueOrThrow({ where: { id: queued.id } });
    expect(run.calls).toBe(2);
    const stored = await prisma.testPlan.findUniqueOrThrow({ where: { issueId: fixture.issue.id } });
    expect(stored.plan).toMatchObject({ candidates: [valid.candidates[1]], rejectedCandidates: [expect.objectContaining({ id: "SC-1", reason: expect.stringContaining("expected") })] });
  } finally { await fixture.cleanup(); }
}, 300_000);

test.skipIf(!process.env.TEST_DATABASE_URL || !process.env.DOCKER_TESTS)("a repair cannot clear a rejection by reusing its ID for another target", async () => {
  const fixture = await coverageFixture({ files: { [bandFile]: bandSources.baseline }, description: bandDescription, seeds: [bandSeed] });
  const valid = capacityPlan(2, "low");
  let round = 0;
  const provider = plannerAI(() => ++round === 1 ? { ...valid, candidates: [{ ...valid.candidates[0], expected: 30 }, valid.candidates[1]] } : { ...valid, candidates: [{ ...valid.candidates[1]!, id: "SC-1" }] });
  try {
    await fixture.queue();
    await runTestGeneration(fixture.ctx, provider.complete);
    const stored = await prisma.testPlan.findUniqueOrThrow({ where: { issueId: fixture.issue.id } });
    expect(stored.plan).toMatchObject({ candidates: [valid.candidates[1]], rejectedCandidates: [expect.objectContaining({ id: "SC-1", target: valid.candidates[0]!.target })] });
  } finally { await fixture.cleanup(); }
}, 300_000);

test.skipIf(!process.env.TEST_DATABASE_URL || !process.env.DOCKER_TESTS)("an interrupted repair preserves the original sibling, rejection and provider diagnostic", async () => {
  const fixture = await coverageFixture({ files: { [bandFile]: bandSources.baseline }, description: bandDescription, seeds: [bandSeed] });
  const valid = capacityPlan(2, "low");
  let calls = 0;
  const endpoint = process.env.AI_BASE_URL;
  process.env.AI_BASE_URL = "http://localhost:4019/v1";
  try {
    await fixture.queue();
    await runTestGeneration(fixture.ctx, (input, deps) => completeAI(input, { ...deps, fetcher: async () => Response.json({ choices: [{ finish_reason: ++calls === 1 ? "stop" : "length", message: { content: JSON.stringify({ ...valid, candidates: [{ ...valid.candidates[0], expected: 30 }, valid.candidates[1]] }) } }], usage: { prompt_tokens: 10, completion_tokens: 30 } }) }));
    expect(calls).toBe(2);
    const stored = await prisma.testPlan.findUniqueOrThrow({ where: { issueId: fixture.issue.id } });
    expect(stored.plan).toMatchObject({ candidates: [valid.candidates[1]], rejectedCandidates: [expect.objectContaining({ id: "SC-1" })], repairDiagnostics: [expect.stringContaining("OUTPUT_TRUNCATED")] });
  } finally {
    if (endpoint === undefined) delete process.env.AI_BASE_URL; else process.env.AI_BASE_URL = endpoint;
    await fixture.cleanup();
  }
}, 300_000);

test.skipIf(!process.env.TEST_DATABASE_URL || !process.env.DOCKER_TESTS)("a failed repair request retains the original valid plan and unresolved rejection", async () => {
  const fixture = await coverageFixture({ files: { [bandFile]: bandSources.baseline }, description: bandDescription, seeds: [bandSeed] });
  const valid = capacityPlan(2, "low");
  let calls = 0;
  const provider = plannerAI(() => {
    if (++calls > 1) throw new Error("Evaluation provider connection interrupted");
    return { ...valid, candidates: [{ ...valid.candidates[0], expected: 30 }, valid.candidates[1]] };
  });
  try {
    await fixture.queue();
    await runTestGeneration(fixture.ctx, provider.complete);
    const stored = await prisma.testPlan.findUniqueOrThrow({ where: { issueId: fixture.issue.id } });
    expect(calls).toBe(2);
    expect(stored.plan).toMatchObject({ candidates: [valid.candidates[1]], rejectedCandidates: [expect.objectContaining({ id: "SC-1" })], repairDiagnostics: [expect.stringContaining("REPAIR_UNAVAILABLE")] });
  } finally { await fixture.cleanup(); }
}, 300_000);
