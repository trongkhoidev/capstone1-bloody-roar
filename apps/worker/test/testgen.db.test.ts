import { expect, test } from "bun:test";
import { prisma } from "@bloody-roar/database";
import { completeAI, type AIMessage } from "@bloody-roar/shared/ai/model-router";
import { runTestGeneration } from "../src/jobs/testgen";
import { fixtureCompletion, testgenFixture } from "./testgen-fixture";

for (const mode of ["done", "needs info", "repair", "cancel", "path collision", "request budget"] as const) {
  test.skipIf(!process.env.TEST_DATABASE_URL || !process.env.DOCKER_TESTS)(`verifies test generation with PostgreSQL, Docker and fake fetch (${mode})`, async () => {
    const fixture = await testgenFixture(mode === "needs info" ? "1.8" : "2");
    const calls: AIMessage[][] = [];
    const key = process.env.DEEPSEEK_API_KEY;
    const custom = process.env.AI_BASE_URL;
    const groq = process.env.GROQ_API_KEY, openai = process.env.OPENAI_API_KEY;
    if (mode === "request budget") {
      process.env.GROQ_API_KEY = "test-groq";
      process.env.OPENAI_API_KEY = "test-openai";
    }
    process.env.DEEPSEEK_API_KEY = "test-provider-key";
    delete process.env.AI_BASE_URL;
    try {
      if (mode === "path collision") await prisma.testCase.create({ data: {
        issueId: fixture.issue.id, title: "Retained test", description: "An approved criterion", given: "a fee", when: "calculated", then: "checked",
        source: "AI", isApproved: true, testCode: "Retained code", testFilePath: "__bloodyroar__/fee.test.ts",
      } });
      await runTestGeneration(fixture.ctx, (input, deps) => completeAI(input, { ...deps, fetcher: async (_url, init) => {
        calls.push(JSON.parse(String(init?.body)).messages);
        if (mode === "cancel") {
          await prisma.issue.update({ where: { id: fixture.issue.id }, data: { briefHash: "changed during generation" } });
        }
        if (mode === "request budget") return Response.json({ choices: [{ message: { content: " " } }], usage: { prompt_tokens: 10_000, completion_tokens: 1 } });
        const content = fixtureCompletion(mode === "needs info" ? "1.8" : "2", mode === "repair" && calls.length === 1 ? "../src/missing" : "../src/fee");
        return Response.json({ choices: [{ message: { content: mode === "repair" && calls.length === 1 ? content.replace('));"', '));\\n@pytest.mark.parametrize"') : content } }], usage: { prompt_tokens: 44, prompt_cache_hit_tokens: calls.length > 1 ? 32 : 0, completion_tokens: 32 } });
      } }));
      const result = await prisma.testGenRun.findUniqueOrThrow({ where: { id: fixture.run.id } });
      const cases = await prisma.testCase.findMany({ where: { issueId: fixture.issue.id } });
      const status = mode === "cancel" ? "CANCELLED" : mode === "needs info" ? "NEEDS_INFO" : mode === "path collision" || mode === "request budget" ? "FAILED" : "DONE";
      expect(result.status, result.error ?? "").toBe(status);
      if (status === "DONE") {
        expect(cases).toHaveLength(1);
        expect(cases[0]).toMatchObject({ baseFailureKind: "ASSERTION", criterionRef: "EX-1", validation: { evidence: "2", rerun: "stable" } });
        expect(cases[0]?.testCode).toContain(`[TC:${cases[0]?.id}]`);
      } else if (mode === "path collision") {
        expect(cases).toHaveLength(1);
        expect(cases[0]).toMatchObject({ isApproved: true, testCode: "Retained code" });
        expect(result.sandboxRuns).toBe(0);
      } else {
        expect(cases).toHaveLength(0);
      }
      if (mode === "request budget") {
        expect(calls).toHaveLength(4);
        expect(result).toMatchObject({ calls: 4, error: "BUDGET", sandboxRuns: 0 });
      }
      if (mode === "needs info") expect(result.needsInfo).toEqual([{ exampleId: "EX-1", received: "2", clientActual: "1.8" }]);
      if (mode === "repair") {
        expect(result.calls).toBe(2);
        expect(result.cacheHitTokens).toBe(32);
        expect(calls[1]?.slice(0, 3)).toEqual(calls[0]?.slice(0, 3));
        const echoed = calls[1]?.find((message) => message.role === "assistant")?.content ?? "";
        expect((JSON.parse(echoed) as { cases: Array<{ testCode: string }> }).cases[0]?.testCode).toEndWith("\n@pytest.mark.parametrize");
      }
    } finally {
      if (key === undefined) delete process.env.DEEPSEEK_API_KEY;
      else process.env.DEEPSEEK_API_KEY = key;
      if (custom !== undefined) process.env.AI_BASE_URL = custom;
      if (groq === undefined) delete process.env.GROQ_API_KEY;
      else process.env.GROQ_API_KEY = groq;
      if (openai === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = openai;
      await fixture.cleanup();
    }
  }, 300_000);
}

for (const [mode, literals] of [["rejects", ["2.5", '"2.5"']], ["accepts", ['" 2.5 "']]] as const) {
  test.skipIf(!process.env.TEST_DATABASE_URL || (mode === "accepts" && !process.env.DOCKER_TESTS))(`${mode} a generated literal for a quoted string example with inner spaces`, async () => {
    const fixture = await testgenFixture("2", '" 2.5 "');
    const key = process.env.DEEPSEEK_API_KEY, custom = process.env.AI_BASE_URL;
    process.env.DEEPSEEK_API_KEY = "test-provider-key";
    delete process.env.AI_BASE_URL;
    let call = 0;
    const bodies: string[] = [];
    try {
      await runTestGeneration(fixture.ctx, (input, deps) => completeAI(input, { ...deps, fetcher: async (_url, init) => {
        bodies.push(String(init?.body));
        return Response.json({ choices: [{ message: { content: fixtureCompletion("2", "../src/fee", literals[Math.min(call++, literals.length - 1)]) } }], usage: { prompt_tokens: 44, completion_tokens: 32 } });
      } }));
      const result = await prisma.testGenRun.findUniqueOrThrow({ where: { id: fixture.run.id } });
      const cases = await prisma.testCase.findMany({ where: { issueId: fixture.issue.id } });
      if (mode === "rejects") {
        expect(result).toMatchObject({ status: "FAILED", sandboxRuns: 0 });
        expect(result.examples).toEqual([{ id: "EX-1", reason: "STATIC", status: "dropped", detail: "Test literals do not match the example" }]);
        expect(bodies[1]).toContain("Test literals do not match the example");
        expect(cases).toHaveLength(0);
      } else {
        expect(result.status, result.error ?? "").toBe("DONE");
        expect(cases[0]?.testCode).toContain('toEqual(" 2.5 ")');
      }
    } finally {
      if (key === undefined) delete process.env.DEEPSEEK_API_KEY;
      else process.env.DEEPSEEK_API_KEY = key;
      if (custom !== undefined) process.env.AI_BASE_URL = custom;
      await fixture.cleanup();
    }
  }, 300_000);
}

test.skipIf(!process.env.TEST_DATABASE_URL || !process.env.DOCKER_TESTS)("accepts invalid json escapes and keeps verified tests when a repair reply is not json", async () => {
  const fixture = await testgenFixture("2", "2.5", [{ id: "EX-2", input: "fee(200)", actual: "4", expected: "5" }]);
  const key = process.env.DEEPSEEK_API_KEY, custom = process.env.AI_BASE_URL;
  process.env.DEEPSEEK_API_KEY = "test-provider-key";
  delete process.env.AI_BASE_URL;
  const first = JSON.parse(fixtureCompletion());
  const second = JSON.parse(fixtureCompletion("4", "../src/missing", "5"));
  first.cases.push({ ...second.cases[0], exampleId: "EX-2", testFilePath: "__bloodyroar__/fee_two.test.ts" });
  const replies = [
    "```json\n" + JSON.stringify(first).replaceAll("[TC:{{ID}}]", "\\[TC:{{ID}}\\]").replace("fee(100)\\\"", "fee(100) \\d\\\"") + "\n```",
    '{"cases": [ not json from leak@example.com',
  ];
  let call = 0;
  const warnings: unknown[][] = [];
  fixture.ctx.log = { warn: (...args: unknown[]) => warnings.push(args) } as unknown as typeof fixture.ctx.log;
  try {
    await runTestGeneration(fixture.ctx, (input, deps) => completeAI(input, { ...deps, fetcher: async () =>
      Response.json({ choices: [{ message: { content: replies[Math.min(call++, replies.length - 1)] } }], usage: { prompt_tokens: 44, completion_tokens: 32 } }) }));
    const result = await prisma.testGenRun.findUniqueOrThrow({ where: { id: fixture.run.id } });
    const cases = await prisma.testCase.findMany({ where: { issueId: fixture.issue.id } });
    expect(result.status, result.error ?? "").toBe("DONE");
    expect(result.calls).toBe(2);
    expect(result.examples).toEqual([{ id: "EX-1", status: "verified" }, { id: "EX-2", status: "dropped", reason: "INVALID_JSON" }]);
    expect(cases).toHaveLength(1);
    expect(cases[0]).toMatchObject({ criterionRef: "EX-1", validation: { rerun: "stable" } });
    expect(cases[0]?.testCode).toContain(`[TC:${cases[0]?.id}]`);
    expect(warnings.filter((args) => args[1] !== "Generated test failed the static check")).toEqual([[{ runId: fixture.run.id, response: expect.stringContaining("not json from") }, "Test generation reply was not valid JSON"]]);
    expect(JSON.stringify(warnings)).not.toContain("leak@example.com");
  } finally {
    if (key === undefined) delete process.env.DEEPSEEK_API_KEY;
    else process.env.DEEPSEEK_API_KEY = key;
    if (custom !== undefined) process.env.AI_BASE_URL = custom;
    await fixture.cleanup();
  }
}, 300_000);

test.skipIf(!process.env.TEST_DATABASE_URL)("names an unsupported brief value as the reason when it is the only static problem", async () => {
  const fixture = await testgenFixture("2", "{a: 2.5}");
  const key = process.env.DEEPSEEK_API_KEY, custom = process.env.AI_BASE_URL;
  process.env.DEEPSEEK_API_KEY = "test-provider-key";
  delete process.env.AI_BASE_URL;
  try {
    await runTestGeneration(fixture.ctx, (input, deps) => completeAI(input, { ...deps, fetcher: async () =>
      Response.json({ choices: [{ message: { content: fixtureCompletion("2", "../src/fee", "{a: 2.5}") } }], usage: { prompt_tokens: 44, completion_tokens: 32 } }) }));
    const result = await prisma.testGenRun.findUniqueOrThrow({ where: { id: fixture.run.id } });
    expect(result).toMatchObject({ status: "FAILED", error: "NO_VERIFIED_TESTS", sandboxRuns: 0 });
    expect(result.examples).toEqual([{ id: "EX-1", status: "dropped", reason: "STATIC_LITERAL", detail: "Comparison values must be single source-code literals" }]);
  } finally {
    if (key === undefined) delete process.env.DEEPSEEK_API_KEY;
    else process.env.DEEPSEEK_API_KEY = key;
    if (custom !== undefined) process.env.AI_BASE_URL = custom;
    await fixture.cleanup();
  }
}, 300_000);

test.skipIf(!process.env.TEST_DATABASE_URL || !process.env.DOCKER_TESTS)("never verifies a test whose final variant also passes", async () => {
  const fixture = await testgenFixture();
  const key = process.env.DEEPSEEK_API_KEY, custom = process.env.AI_BASE_URL;
  process.env.DEEPSEEK_API_KEY = "test-provider-key";
  delete process.env.AI_BASE_URL;
  const reply = fixtureCompletion().replace("expect(fee(100))", "expect(expect.anything())");
  try {
    await runTestGeneration(fixture.ctx, (input, deps) => completeAI(input, { ...deps, fetcher: async () =>
      Response.json({ choices: [{ message: { content: reply } }], usage: { prompt_tokens: 44, completion_tokens: 32 } }) }));
    const result = await prisma.testGenRun.findUniqueOrThrow({ where: { id: fixture.run.id } });
    expect(result.sandboxRuns).toBeGreaterThan(0);
    expect(result).toMatchObject({ status: "FAILED", error: "NO_VERIFIED_TESTS" });
    expect(result.examples).toEqual([{ id: "EX-1", status: "dropped", reason: "FIN_PASSED", detail: expect.any(String) }]);
    expect((result.examples as Array<{ detail: string }>)[0]!.detail.length).toBeLessThanOrEqual(300);
    expect(await prisma.testCase.count({ where: { issueId: fixture.issue.id } })).toBe(0);
  } finally {
    if (key === undefined) delete process.env.DEEPSEEK_API_KEY;
    else process.env.DEEPSEEK_API_KEY = key;
    if (custom !== undefined) process.env.AI_BASE_URL = custom;
    await fixture.cleanup();
  }
}, 300_000);

test.skipIf(!process.env.TEST_DATABASE_URL)("stores a short error code when generation fails and keeps the detail in the worker log", async () => {
  const fixture = await testgenFixture();
  const warnings: unknown[] = [];
  const ctx = { ...fixture.ctx, log: { warn: (...args: unknown[]) => warnings.push(args) } } as typeof fixture.ctx;
  try {
    await runTestGeneration(ctx, async () => { throw new Error("connect ECONNREFUSED /srv/worker/private.sock"); });
    const result = await prisma.testGenRun.findUniqueOrThrow({ where: { id: fixture.run.id } });
    expect(result).toMatchObject({ status: "FAILED", error: "GENERATION_FAILED" });
    expect(JSON.stringify(result)).not.toContain("/srv/worker");
    expect(JSON.stringify(warnings)).toContain("/srv/worker/private.sock");
  } finally {
    await fixture.cleanup();
  }
});

test.skipIf(!process.env.TEST_DATABASE_URL || !process.env.DOCKER_TESTS)("verifies the observed micro-USDC bigint against the source", async () => {
  const actual = "1000000n", expected = "1000001n";
  const input = 'toMicroUsdc("1.000001")';
  const source = "export function toMicroUsdc(value) { return BigInt(Math.floor(Number(value) * 1_000_000)); }";
  const fixture = await testgenFixture(actual, expected, [], source, undefined, input);
  const reply = JSON.parse(fixtureCompletion(actual, "../src/fee", expected));
  reply.cases[0].testCode = reply.cases[0].testCode.replace("{ fee }", "{ toMicroUsdc }").replace("expect(fee(100))", `expect(${input})`);
  try {
    await runTestGeneration(fixture.ctx, async () => ({ text: JSON.stringify(reply), model: "fixture", provider: "fixture", latencyMs: 0, promptTokens: 1, cacheHitTokens: 0, completionTokens: 1, status: "SUCCESS" }));
    const result = await prisma.testGenRun.findUniqueOrThrow({ where: { id: fixture.run.id } });
    expect(result.examples).toEqual([{ id: "EX-1", status: "verified" }]);
  } finally {
    await fixture.cleanup();
  }
}, 300_000);

for (const [name, actual, expected, message, status] of [
  ["rejects bigint", "999999n", "1000001n", "expected 1000000n to deeply equal 1000001n", "FAILED"],
  ["rejects", "909", "1000", "expected 900 to deeply equal 1000", "FAILED"],
  ["accepts", "900", "1000", "expected 900 to deeply equal 1000", "DONE"],
  ["keeps a truncated object for", '{"tags":["a"],"visible":true}', '{"tags":["a"],"visible":false}', "expected { Object (tags, visible) } to deeply equal { tags: [ 'a' ], visible: false }", "DONE"],
] as const) {
  test.skipIf(!process.env.TEST_DATABASE_URL || !process.env.DOCKER_TESTS)(`${name} final evidence that differs from the actual literal`, async () => {
    const source = `import { expect } from "vitest";\nexpect.extend({ toEqual() { return (expect.getState().currentTestName ?? "").includes("obs-") ? { pass: true, message: () => "" } : { pass: false, message: () => ${JSON.stringify(message)} }; } });\nexport const fee = (a: number) => a * 0.02;\n`;
    const fixture = await testgenFixture(actual, expected, [], source);
    const key = process.env.DEEPSEEK_API_KEY, custom = process.env.AI_BASE_URL;
    process.env.DEEPSEEK_API_KEY = "test-provider-key";
    delete process.env.AI_BASE_URL;
    try {
      await runTestGeneration(fixture.ctx, (input, deps) => completeAI(input, { ...deps, fetcher: async () =>
        Response.json({ choices: [{ message: { content: fixtureCompletion(actual, "../src/fee", expected) } }], usage: { prompt_tokens: 44, completion_tokens: 32 } }) }));
      const result = await prisma.testGenRun.findUniqueOrThrow({ where: { id: fixture.run.id } });
      expect(result.status, JSON.stringify(result.examples)).toBe(status);
      if (status === "FAILED") expect(result.examples).toMatchObject([{ id: "EX-1", status: "dropped", reason: "EVIDENCE_MISMATCH" }]);
    } finally {
      if (key === undefined) delete process.env.DEEPSEEK_API_KEY;
      else process.env.DEEPSEEK_API_KEY = key;
      if (custom !== undefined) process.env.AI_BASE_URL = custom;
      await fixture.cleanup();
    }
  }, 300_000);
}

test.skipIf(!process.env.TEST_DATABASE_URL)("logs a masked copy of generated code that fails the static check", async () => {
  const fixture = await testgenFixture();
  const warnings: unknown[][] = [];
  const ctx = { ...fixture.ctx, log: { warn: (...args: unknown[]) => warnings.push(args) } } as typeof fixture.ctx;
  const secret = "ghp_" + "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8";
  const key = process.env.DEEPSEEK_API_KEY, custom = process.env.AI_BASE_URL;
  process.env.DEEPSEEK_API_KEY = "test-provider-key";
  delete process.env.AI_BASE_URL;
  let call = 0;
  try {
    await runTestGeneration(ctx, (input, deps) => completeAI(input, { ...deps, fetcher: async () =>
      Response.json({ choices: [{ message: { content: call++ ? "not json" : fixtureCompletion().replace("__BR_EXPECT__", JSON.stringify(secret).replaceAll('"', '\\"')) } }], usage: { prompt_tokens: 44, completion_tokens: 32 } }) }));
    const rejected = warnings.filter((args) => args[1] === "Generated test failed the static check");
    expect(rejected).toHaveLength(1);
    expect(rejected[0]![0]).toMatchObject({ runId: fixture.run.id, exampleId: "EX-1", issues: expect.arrayContaining(["Expected a test marker and exactly one __BR_EXPECT__"]), testCode: expect.stringContaining("[REDACTED]") });
    expect(JSON.stringify(warnings)).not.toContain(secret);
  } finally {
    if (key === undefined) delete process.env.DEEPSEEK_API_KEY;
    else process.env.DEEPSEEK_API_KEY = key;
    if (custom !== undefined) process.env.AI_BASE_URL = custom;
    await fixture.cleanup();
  }
}, 300_000);

test.skipIf(!process.env.TEST_DATABASE_URL || !process.env.DOCKER_TESTS)("names a failed dependency install as the masked detail", async () => {
  const secret = "ghp_" + "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8";
  const fixture = await testgenFixture("2", "2.5", [], undefined, JSON.stringify({ type: "module", devDependencies: { vitest: "2.1.9", "local-only": `file:./${secret}` } }));
  const key = process.env.DEEPSEEK_API_KEY, custom = process.env.AI_BASE_URL;
  process.env.DEEPSEEK_API_KEY = "test-provider-key";
  delete process.env.AI_BASE_URL;
  try {
    await runTestGeneration(fixture.ctx, (input, deps) => completeAI(input, { ...deps, fetcher: async () =>
      Response.json({ choices: [{ message: { content: fixtureCompletion() } }], usage: { prompt_tokens: 44, completion_tokens: 32 } }) }));
    const result = await prisma.testGenRun.findUniqueOrThrow({ where: { id: fixture.run.id } });
    const [example] = result.examples as Array<{ detail?: string }>;
    expect(example?.detail).toStartWith("Dependency install failed: ");
    expect(example?.detail).toContain("[REDACTED]");
    expect(JSON.stringify(result)).not.toContain(secret);
  } finally {
    if (key === undefined) delete process.env.DEEPSEEK_API_KEY;
    else process.env.DEEPSEEK_API_KEY = key;
    if (custom !== undefined) process.env.AI_BASE_URL = custom;
    await fixture.cleanup();
  }
}, 300_000);
