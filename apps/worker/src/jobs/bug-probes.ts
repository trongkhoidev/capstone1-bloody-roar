import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { probeVersion, type BugProbe, type Prisma } from "@bloody-roar/database";
import { scanAndMask } from "@bloody-roar/shared/ai/scanner";
import { CallTarget, callHarness, isLiteral, type TestgenFramework } from "@bloody-roar/shared/testgen";
import { dependencyCacheDir, runInSandbox } from "../runner/sandbox";
import type { Job } from "../runtime/scheduler";

export async function measureCall(input: { snapshotPath: string; framework: TestgenFramework; fileTree: unknown; call: CallTarget; cacheDir?: string }) {
  const { imports, expression } = callHarness(input.call, input.framework, input.fileTree);
  const id = "probe";
  const file = input.framework === "PYTEST" ? {
    id, path: "__bloodyroar__/test_probe.py", code: `import pytest
from br_probe import measure
${imports}
async def value():
    return ${expression}

@pytest.mark.parametrize("case", [0], ids=["[TC:probe]"])
def test_probe(case):
    asyncio.run(measure(value))
`,
  } : {
    id, path: "__bloodyroar__/probe.test.ts", code: `import { it } from "vitest";
import { measure } from "/br-reporters/probe.mjs";
${imports}
it("[TC:probe]", async () => { await measure(async () => ${expression}); });`,
  };
  const run = await runInSandbox({ ...input, installCommand: "", files: [file], probe: true, timeoutMs: 30_000, deadlineMs: Date.now() + 150_000 });
  if (run.status === "timeout") return { error: "TIMEOUT" };
  if (!run.measurement) return { error: run.log.includes("NEEDS_SETUP") ? "NEEDS_SETUP" : run.log.includes("Dependency install failed") ? "DEPENDENCIES" : "IMPORT_PATH" };
  if ("error" in run.measurement) return run.measurement;
  const { actual } = run.measurement;
  if (scanAndMask(actual).wasModified) return { error: "SENSITIVE_VALUE" };
  return isLiteral(actual, input.framework) ? { actual } : { error: "VALUE_UNSUPPORTED" };
}

async function currentSource(tx: Prisma.TransactionClient, probe: BugProbe) {
  if (probe.version !== probeVersion || await tx.fundingReservation.findFirst({ where: { issueId: probe.issueId, status: { in: ["FUNDED", "AWAITING_FUNDING"] } }, select: { id: true } })) return null;
  return tx.sourceSnapshot.findFirst({ where: {
    id: probe.snapshotId, issueId: probe.issueId, attempt: probe.sourceAttempt, sha256: probe.sourceSha256, status: "READY", framework: probe.framework,
    issue: { clientId: probe.ownerId, category: "BUG_FIX", status: "OPEN" },
  } });
}

export const bugProbeJob: Job = { name: "bug-probes", everyMs: 1500, run: async ({ db, config, now }) => {
  if (!config.testRunnerEnabled) return;
  await db.bugProbe.updateMany({ where: { status: "RUNNING", updatedAt: { lt: new Date(now().getTime() - 4 * 60_000) } }, data: { status: "FAILED", error: "WORKER_LOST" } });
  const probe = await db.$transaction(async tx => {
    const row = await tx.$queryRaw<{id:string}[]>`SELECT p.id FROM bug_probes p JOIN issues i ON i.id = p."issueId"
      WHERE p.status = 'QUEUED' AND NOT EXISTS (SELECT 1 FROM bug_probes r WHERE r."issueId" = i.id AND r.status = 'RUNNING')
      ORDER BY p."createdAt",p.id LIMIT 1 FOR UPDATE OF i,p SKIP LOCKED`;
    if (!row[0]) return null;
    return tx.bugProbe.update({ where: { id: row[0].id }, data: { status: "RUNNING" } });
  });
  if (!probe) return;
  const live = { id: probe.id, status: "RUNNING" };
  let measured: { actual: string } | { error: string } = { error: "SOURCE_CHANGED" };
  try {
    const source = await currentSource(db, probe);
    if (source?.storagePath && createHash("sha256").update(await readFile(source.storagePath)).digest("hex") === probe.sourceSha256) {
      await db.bugProbe.updateMany({ where: live, data: { sandboxRuns: { increment: 1 } } });
      measured = await measureCall({ snapshotPath: source.storagePath, framework: probe.framework, fileTree: source.fileTree, call: CallTarget.parse(probe.call), cacheDir: dependencyCacheDir(config.snapshotDir, probe.sourceSha256, probe.framework) });
    }
  } catch { measured = { error: "PROBE_FAILED" }; }
  await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM issues WHERE id = ${probe.issueId} FOR UPDATE`;
    if (!await currentSource(tx, probe)) measured = { error: "SOURCE_CHANGED" };
    await tx.bugProbe.updateMany({ where: live, data: "actual" in measured ? { status: "DONE", actual: measured.actual } : { status: "FAILED", error: measured.error } });
  });
} };
