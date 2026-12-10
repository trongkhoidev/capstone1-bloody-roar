import { expect, test } from "bun:test";
import { prisma } from "@bloody-roar/database";
import { runTestGeneration } from "../src/jobs/testgen";
import { testgenFixture } from "./testgen-fixture";

const hasApiKey = Boolean(
  process.env.DEEPSEEK_API_KEY?.trim() || process.env.GROQ_API_KEY?.trim() || process.env.OPENAI_API_KEY?.trim() ||
  (process.env.AI_BASE_URL?.trim() && process.env.AI_API_KEY?.trim()),
);

test.skipIf(process.env.TESTGEN_LIVE !== "1" || process.env.DOCKER_TESTS !== "1" || !hasApiKey)("verifies a fee regression using the configured provider", async () => {
  const fixture = await testgenFixture();
  const stages: { stage: string; ms: number }[] = [];
  let previous = "", since = performance.now();
  const poll = setInterval(() => {
    void prisma.testGenRun.findUnique({ where: { id: fixture.run.id } }).then((run) => {
      if (!run?.stage || run.stage === previous) return;
      const now = performance.now();
      if (previous) stages.push({ stage: previous, ms: Math.round(now - since) });
      previous = run.stage;
      since = now;
    }).catch(() => undefined);
  }, 250);
  try {
    await runTestGeneration(fixture.ctx);
    const run = await prisma.testGenRun.findUniqueOrThrow({ where: { id: fixture.run.id } });
    if (previous) stages.push({ stage: previous, ms: Math.round(performance.now() - since) });
    const usage = await prisma.aILog.findMany({ where: { runId: run.id }, orderBy: { createdAt: "asc" }, select: { provider: true, promptTokens: true, cacheHitTokens: true, completionTokens: true } });
    console.log(JSON.stringify({ status: run.status, calls: run.calls, promptTokens: run.promptTokens, cacheHitTokens: run.cacheHitTokens, completionTokens: run.completionTokens, stages, usage }));
    expect(["DONE", "NEEDS_INFO"], run.error ?? "").toContain(run.status);
  } finally {
    clearInterval(poll);
    await fixture.cleanup();
  }
}, 1_250_000);
