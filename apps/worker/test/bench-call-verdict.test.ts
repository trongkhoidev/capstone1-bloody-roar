import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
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

test("rejects unknown fixture IDs before running any sandbox", async () => {
  const fixture = await mkdtemp(path.join(tmpdir(), "br-bench-cases-"));
  try {
    await Bun.write(path.join(fixture, "cases.json"), "[]");
    const script = new URL("../scripts/bench-call-v2.ts", import.meta.url);
    const result = Bun.spawnSync([process.execPath, script.pathname, "missing-fixture-id"], { env: { ...process.env, SAMPLE_DIR: fixture } });
    expect(result.exitCode).toBe(1);
    expect(result.stderr.toString()).toContain("Unknown fixture: missing-fixture-id");
  } finally { await rm(fixture, { recursive: true, force: true }); }
});
