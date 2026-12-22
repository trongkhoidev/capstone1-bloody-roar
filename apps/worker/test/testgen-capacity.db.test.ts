import { expect, test } from "bun:test";
import { prisma } from "@bloody-roar/database";
import { hasStableEvidence } from "@bloody-roar/shared/testgen";
import { runTestGeneration } from "../src/jobs/testgen";
import { bandDescription, bandFile, bandSeed, bandSources, capacityPlan } from "./testgen-plan-fixtures";
import { coverageFixture, plannerAI } from "./testgen-fixture";

const enabled = Boolean(process.env.TEST_DATABASE_URL && process.env.DOCKER_TESTS);

for (const proposed of [5, 20, 50]) {
  const total = Math.min(25, proposed);
  test.skipIf(!enabled)(`runner capacity: ${total} of ${proposed} distinct cases through batches, probes and the confirmation run (capacity only, not planner quality)`, async () => {
    const fixture = await coverageFixture({ files: { [bandFile]: bandSources.baseline }, description: bandDescription + "\nReviewed oracle src/band.ts#band: floor($1 / 7) * 7", seeds: [bandSeed] });
    try {
      const run = await fixture.queue();
      const started = Date.now();
      await runTestGeneration(fixture.ctx, plannerAI(capacityPlan(proposed - 1, total === 5 ? "low" : "critical")).complete);
      const seconds = Math.round((Date.now() - started) / 1000);
      const result = await prisma.testGenRun.findUniqueOrThrow({ where: { id: run.id } });
      const cases = await prisma.testCase.findMany({ where: { issueId: fixture.issue.id } });
      const batches = Math.ceil((total - 1) / 10);
      console.log(`CAPACITY total=${total} status=${result.status} error=${result.error ?? "-"} cases=${cases.length} sandboxRuns=${result.sandboxRuns} (probes ${total - 1}, batches ${batches}) calls=${result.calls} promptTokens=${result.promptTokens} completionTokens=${result.completionTokens} seconds=${seconds}`);
      expect(result, result.error ?? "").toMatchObject({ status: "DONE", calls: 1 });
      expect(cases).toHaveLength(total);
      expect(new Set(cases.map((row) => row.criterionRef)).size).toBe(total);
      expect(cases.every((row) => hasStableEvidence(row, fixture.hash, fixture.sha256))).toBe(true);
      expect(result.sandboxRuns).toBe(2 + (total - 1) + 2 * batches);
      expect((result.examples as { status: string }[]).filter((item) => item.status === "verified")).toHaveLength(total);
    } finally { await fixture.cleanup(); }
  }, 3_000_000);
}
