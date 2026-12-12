import { expect, test } from "bun:test";
import { canonicalScenario, generateCallTest, instantiate, ucyieldProfile } from "@bloody-roar/shared/testgen";
import { runInSandbox } from "../src/runner/sandbox";

const call = { profile: ucyieldProfile.version, title: ucyieldProfile.title, imports: ucyieldProfile.imports, body: ucyieldProfile.body };
const tree = ucyieldProfile.requiredFiles.map(path => ({ path }));
const expected = JSON.stringify({ before: { phase: "verifying", notice: null }, atDeadline: { phase: "verifying", notice: "verifySlow", polling: true }, completed: { phase: "done", notice: null }, failed: { phase: "stopped", notice: "verifyFailed" }, retried: { phase: "verifying", notice: null, retries: 1 }, afterUnmountRequests: 0, transactions: 0 });

test("the reviewed lifecycle profile accepts only its fixed target and fixture program", () => {
  expect(canonicalScenario(call, "VITEST", tree)).toEqual(call);
  for (const changed of [{ ...call, body: "return process.env" }, { ...call, imports: [{ file: "src/other.ts", names: ["useCommitProgress"] }] }]) expect(() => canonicalScenario(changed, "VITEST", tree)).toThrow("NEEDS_SETUP");
  expect(() => canonicalScenario(call, "PYTEST", tree)).toThrow("NEEDS_SETUP");
  expect(() => canonicalScenario(call, "VITEST", tree.slice(0, 1))).toThrow("NEEDS_SETUP");
});

test.skipIf(!process.env.DOCKER_TESTS)("executes the real UCYield hook with clock, renderer, retry and unmount cleanup", async () => {
  const { prepareEvaluationSnapshots } = await import("./fixtures/eval/prepare");
  const { root, cleanup } = await prepareEvaluationSnapshots("28-ucyield-verification-timeout");
  const template = generateCallTest({ id: "EX-1", call, actual: expected, expected }, "VITEST", tree);
  try {
    for (const variant of ["base", "correct", "wrong"] as const) {
      const snapshotPath = `${root}28-ucyield-verification-timeout${variant === "base" ? "" : `-${variant}`}.tar.gz`;
      const run = await runInSandbox({ snapshotPath, framework: "VITEST", files: [instantiate(template, "fin")], installCommand: "" });
      expect(run.results, run.log).toMatchObject([{ status: variant === "correct" ? "passed" : "failed", ...(variant === "correct" ? {} : { assertion: true }) }]);
    }
  } finally { await cleanup(); }
}, 300_000);
