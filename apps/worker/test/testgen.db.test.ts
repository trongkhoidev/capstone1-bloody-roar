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
        return Response.json({ choices: [{ message: { content: fixtureCompletion(mode === "needs info" ? "1.8" : "2", mode === "repair" && calls.length === 1 ? "../src/missing" : "../src/fee") } }], usage: { prompt_tokens: 44, prompt_cache_hit_tokens: calls.length > 1 ? 32 : 0, completion_tokens: 32 } });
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
        expect(result.examples).toEqual([{ id: "EX-1", reason: "STATIC", status: "dropped" }]);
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
