import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { command } from "../src/runner/command";

for (const framework of ["VITEST", "PYTEST"] as const) {
  test.skipIf(!process.env.DOCKER_TESTS)(`measures the confirmed async call on ${framework} and preserves its return type`, async () => {
    const { measureCall } = await import("../src/jobs/bug-probes");
    const root = await mkdtemp(path.join(tmpdir(), "us46-probe-"));
    const file = framework === "VITEST" ? "src/fee.ts" : "src/fee.py";
    try {
      await mkdir(path.join(root, "src"));
      await writeFile(path.join(root, file), framework === "VITEST" ? "export async function fee(a: number){return BigInt(a)*10000n}" : "async def fee(a):\n    return (a, '12')\n");
      await writeFile(path.join(root, framework === "VITEST" ? "package.json" : "requirements.txt"), framework === "VITEST" ? '{"type":"module","devDependencies":{"vitest":"2.1.9"}}' : "pytest==8.3.5\n");
      const snapshotPath = root + "/base.tar.gz";
      expect((await command(["tar", "czf", snapshotPath, "src", framework === "VITEST" ? "package.json" : "requirements.txt"], root)).code).toBe(0);
      const result = await measureCall({ snapshotPath, framework, fileTree: [{ path: file }], call: { file, export: "fee", args: ["100"] } });
      expect(result).toEqual({ actual: framework === "VITEST" ? "1000000n" : "(100, '12')" });
    } finally { await rm(root, { recursive: true, force: true }); }
  }, 120_000);
}

test("classifies missing dependencies and collection errors separately from measurements", async () => {
  const { probeFailure } = await import("../src/jobs/bug-probes");
  expect(probeFailure({ status: "failed", log: "", results: [{ message: "Collection failure: Cannot find module consola" }] })).toEqual({ error: "IMPORT_ERROR: collection: Collection failure: Cannot find module consola" });
  expect(probeFailure({ status: "error", log: "Dependency install failed", results: [] })).toEqual({ error: "DEPENDENCIES: setup: Dependency install failed" });
  expect(probeFailure({ status: "timeout", log: "Dependency install failed: timed out", results: [] })).toEqual({ error: "TIMEOUT: setup" });
  expect(probeFailure({ status: "timeout", log: "", results: [] })).toEqual({ error: "TIMEOUT: execution" });
  expect(probeFailure({ status: "failed", log: "", results: [{ message: "Collection failure: SyntaxError: bad token" }] })).toEqual({ error: "SYNTAX_ERROR: collection: Collection failure: SyntaxError: bad token" });
});
