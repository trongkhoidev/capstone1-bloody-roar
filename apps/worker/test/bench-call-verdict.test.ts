import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";
import { benchmarkVariantPasses } from "../scripts/bench-call-verdict";

test("scores only complete, consistent reports and confirmed assertion failures", () => {
  const passed = { testCaseId: "a", status: "passed" as const };
  const failed = { ...passed, status: "failed" as const, assertion: true };
  const other = { ...passed, testCaseId: "b" };
  expect(benchmarkVariantPasses("correct", ["a"], { status: "error", results: [] })).toBe(false);
  expect(benchmarkVariantPasses("obs", ["a"], { status: "passed", results: [{ ...passed, status: "skipped" }] })).toBe(false);
  expect(benchmarkVariantPasses("wrong", ["a"], { status: "failed", results: [{ ...failed, assertion: false }] })).toBe(false);
  expect(benchmarkVariantPasses("correct", ["a", "b"], { status: "passed", results: [passed, passed] })).toBe(false);
  expect(benchmarkVariantPasses("wrong", ["a", "b"], { status: "failed", results: [failed, other] })).toBe(true);
  expect(benchmarkVariantPasses("base", ["a", "b"], { status: "failed", results: [failed, other] })).toBe(false);
});

test("rejects unknown fixture IDs before running any sandbox", () => {
  const script = new URL("../scripts/bench-call-v2.ts", import.meta.url);
  const sampleDir = fileURLToPath(new URL("./fixtures/benchmark", import.meta.url));
  const result = Bun.spawnSync([process.execPath, "--no-env-file", fileURLToPath(script), "roulette", "missing-fixture-id"], {
    env: { ...process.env, SAMPLE_DIR: sampleDir },
  });
  expect(result.exitCode).toBe(1);
  expect(result.stdout.toString()).toBe("");
  expect(result.stderr.toString()).toContain("Unknown fixture: missing-fixture-id");
});
