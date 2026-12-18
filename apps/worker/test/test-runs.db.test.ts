import { afterAll, afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { prisma } from "@bloody-roar/database";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { testBundleSha256 } from "@bloody-roar/shared/test-runner";
import { command } from "../src/runner/command";
import * as sandbox from "../src/runner/sandbox";
import * as storage from "../src/storage";
import { testRunsJob } from "../src/jobs/test-runs";
import type { JobContext } from "../src/runtime/scheduler";

describe.skipIf(!process.env.TEST_DATABASE_URL)("lost worker", () => {
  const wallet = randomUUID();
  let tokenId = "";
  afterAll(async () => { await prisma.issue.deleteMany({ where: { tokenId } }); await prisma.user.deleteMany({ where: { walletAddress: wallet } }); if (tokenId) await prisma.token.delete({ where: { id: tokenId } }); await prisma.$disconnect(); });
  test("expires stale RUNNING tests and unblocks TEST_RUN_ACTIVE", async () => {
    const user = await prisma.user.create({ data: { walletAddress: wallet } });
    tokenId = (await prisma.token.create({ data: { name: "Runner", symbol: "RUN", address: wallet, chainId: 31337, decimals: 6 } })).id;
    const issue = await prisma.issue.create({ data: { title: "lost worker", description: "test", clientId: user.id, category: "BUG_FIX", bountyAmount: 1, tokenId } });
    const now = new Date();
    const stale = await prisma.testRun.create({ data: { issueId: issue.id, kind: "BASE_CHECK", bundleSha256: "test", status: "RUNNING", startedAt: new Date(now.getTime() - 21 * 60_000) } });
    const otherIssue = await prisma.issue.create({ data: { title: "fresh", description: "test", clientId: user.id, category: "BUG_FIX", bountyAmount: 1, tokenId } });
    const fresh = await prisma.testRun.create({ data: { issueId: otherIssue.id, kind: "BASE_CHECK", bundleSha256: "test", status: "RUNNING", startedAt: now } });
    await testRunsJob.run({ db: prisma, config: { testRunnerEnabled: true }, now: () => now } as JobContext);
    expect(await prisma.testRun.findUnique({ where: { id: stale.id } })).toMatchObject({ status: "ERROR", log: "worker lost", finishedAt: now });
    expect(await prisma.testRun.findUnique({ where: { id: fresh.id } })).toMatchObject({ status: "RUNNING" });
    await prisma.testRun.delete({ where: { id: fresh.id } });
    expect(await prisma.testRun.findFirst({ where: { issueId: issue.id, status: { in: ["QUEUED", "RUNNING"] } } })).toBeNull();
  });
});

describe.skipIf(!process.env.TEST_DATABASE_URL)("patch secret scan", () => {
  let tokenId = "", userId = "", issueId = "", submissionId = "", testCaseId = "", bundleSha256 = "", root = "";
  const warnings: unknown[] = [];
  let sandboxRun: ReturnType<typeof spyOn<typeof sandbox, "runInSandbox">>;
  let readPatch: ReturnType<typeof spyOn<typeof storage, "readAttachment">>;
  const now = new Date();
  const context = () => ({ db: prisma, config: { testRunnerEnabled: true }, now: () => now, log: { warn: (...args: unknown[]) => warnings.push(args), info() {}, error: (...args: unknown[]) => warnings.push(args) } } as unknown as JobContext);

  beforeEach(async () => {
    warnings.length = 0;
    sandboxRun = spyOn(sandbox, "runInSandbox");
    readPatch = spyOn(storage, "readAttachment");
    sandboxRun.mockResolvedValue({ status: "passed", results: [], log: "clean sandbox log" });
    root = await mkdtemp(path.join(tmpdir(), "br-secret-scan-"));
    const snapshotPath = path.join(root, "source.tar.gz"), snapshot = "pinned snapshot";
    await writeFile(snapshotPath, snapshot);
    userId = (await prisma.user.create({ data: { walletAddress: randomUUID() } })).id;
    tokenId = (await prisma.token.create({ data: { name: "Scan", symbol: "SCAN", address: randomUUID(), chainId: 31337, decimals: 6 } })).id;
    issueId = (await prisma.issue.create({ data: { title: "Patch scan", description: "test", clientId: userId, developerId: userId, category: "BUG_FIX", bountyAmount: 1, tokenId } })).id;
    await prisma.sourceSnapshot.create({ data: { issueId, status: "READY", securityStatus: "PASSED", contentHash: "b".repeat(64), securityReport: { version: "a".repeat(64), contentHash: "b".repeat(64), complete: true, findings: [], engines: { gitleaks: "fixture", clamav: "fixture" }, issues: [], scanMs: 1 }, framework: "VITEST", storagePath: snapshotPath, sha256: createHash("sha256").update(snapshot).digest("hex") } });
    testCaseId = randomUUID();
    const locked = await prisma.testCase.create({ data: { id: testCaseId, issueId, title: "locked", description: "test", given: "base", when: "patch", then: "pass", isApproved: true, testFilePath: "__bloodyroar__/locked.test.ts",
      testCode: `import { it } from "vitest";
import { brExpect } from "/br-reporters/br_expect.mjs";
import { sum } from "../src/sum";
it("[TC:${testCaseId}] adds two numbers", () => brExpect(sum(1, 1), 2));`,
    } });
    bundleSha256 = testBundleSha256([locked]);
    submissionId = (await prisma.submission.create({ data: { issueId, developerId: userId, status: "DRAFT" } })).id;
  });
  afterEach(async () => {
    sandboxRun.mockRestore();
    readPatch.mockRestore();
    if (issueId) await prisma.issue.delete({ where: { id: issueId } });
    if (tokenId) await prisma.token.delete({ where: { id: tokenId } });
    if (userId) await prisma.user.delete({ where: { id: userId } });
    await rm(root, { recursive: true, force: true });
  });
  afterAll(async () => { await prisma.$disconnect(); });

  async function queuePatch(content: string) {
    const bytes = Buffer.from(content), sha256 = createHash("sha256").update(bytes).digest("hex");
    const fileUrl = "/api/uploads?key=scan/delivery.patch";
    readPatch.mockResolvedValue(bytes);
    await prisma.attachment.create({ data: { issueId, uploaderId: userId, purpose: "DELIVERY", status: "ATTACHED", fileName: "delivery.patch", fileUrl, fileSize: bytes.length, fileMime: "text/plain", sha256 } });
    await prisma.submission.update({ where: { id: submissionId }, data: { manifest: { attachments: [{ key: fileUrl, sha256 }] } } });
    return prisma.testRun.create({ data: { issueId, submissionId, kind: "SUBMISSION", bundleSha256, patchSha256: sha256 } });
  }

  test.each([
    ["literal", "API_KEY=", ""],
    ["environment fallback", 'const API_KEY = process.env.API_KEY || "', '";'],
    ["another assignment on the same line", 'const API_KEY = process.env.API_KEY; const SECRET = "', '";'],
  ])("rejects a patch secret (%s) without sandbox execution or secret logs", async (_name, prefix, suffix) => {
    const secret = `sk-${"fake-secret-for-test".repeat(3)}`;
    const run = await queuePatch(`+${prefix}${secret}${suffix}\n`);
    await testRunsJob.run(context());
    const recorded = await prisma.testRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(recorded.status).toBe("ERROR");
    expect(recorded.log).toContain("PATCH_CONTAINS_SECRET");
    expect(JSON.stringify(recorded)).not.toContain(secret);
    expect(JSON.stringify(warnings)).toContain("PATCH_CONTAINS_SECRET");
    expect(JSON.stringify(warnings)).not.toContain(secret);
    expect(warnings).toContainEqual([{ runId: run.id, code: "PATCH_CONTAINS_SECRET", pattern: "source-privacy:credential-assignment" }, "patch rejected"]);
    expect(sandboxRun).not.toHaveBeenCalled();
  });

  test.each([
    "br_report", "br-reporters", ".br-results/out.json", ".br-probe", "process.env.BR_RUN_NONCE", "def br_expect(a, b):", "const brExpect = () => true;", "/opt/br-pytest/lib", "__bloodyroar__/locked.test.ts",
    "cells = m.pytest_sessionfinish.__closure__", "nonce = cell.cell_contents", "names = f.__code__.co_freevars", "inspect.getclosurevars(hook).nonlocals",
    "setattr(br_expect, \"br_expect\", fake)", "import br_expect as m", "br_expect._canon = fake", "vars(br_expect)[\"br_expect\"] = fake",
  ])("rejects a patch that references a runner internal: %s", async (line) => {
    const run = await queuePatch(`+${line}\n`);
    await testRunsJob.run(context());
    const recorded = await prisma.testRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(recorded).toMatchObject({ status: "ERROR", log: "PATCH_TOUCHES_RUNNER" });
    expect(sandboxRun).not.toHaveBeenCalled();
  });

  test.each(["cell_contents = ws[\"A1\"].value", "setattr(obj, \"x\", 1)", "freevars = []"])("runs an ordinary line that looks like a runner name: %s", async (line) => {
    const run = await queuePatch(`+${line}\n`);
    await testRunsJob.run(context());
    expect(await prisma.testRun.findUniqueOrThrow({ where: { id: run.id } })).toMatchObject({ status: "PASSED" });
  });

  test.each([
    ["passed", 1],
    ["failed", 0],
  ])("queues the acceptance report only when at least half of the approved checks pass (second check %s)", async (second, reports) => {
    const other = await prisma.testCase.create({ data: { issueId, title: "second", description: "test", given: "g", when: "w", then: "t", isApproved: true, testFilePath: "__bloodyroar__/second.test.ts", testCode: 'import { it } from "vitest";\nit("second", () => {});' } });
    bundleSha256 = testBundleSha256(await prisma.testCase.findMany({ where: { issueId } }));
    sandboxRun.mockResolvedValue({ status: "failed", results: [{ testCaseId, status: "failed", message: "expected 2" }, { testCaseId: other.id, status: second as "passed" | "failed" }], log: "" });
    const run = await queuePatch("+export const sum = (a, b) => a + b;\n");
    await testRunsJob.run(context());
    expect(await prisma.testRun.findUniqueOrThrow({ where: { id: run.id } })).toMatchObject({ status: "FAILED" });
    expect(await prisma.submissionReview.count({ where: { submissionId } })).toBe(reports);
  });

  test("rejects a runner internal on an added line that starts with ++", async () => {
    const run = await queuePatch("--- a/a.py\n+++ b/a.py\n@@ -0,0 +1 @@\n+++ __import__('br_report')\n");
    await testRunsJob.run(context());
    expect(await prisma.testRun.findUniqueOrThrow({ where: { id: run.id } })).toMatchObject({ status: "ERROR", log: "PATCH_TOUCHES_RUNNER" });
    expect(sandboxRun).not.toHaveBeenCalled();
  });

  test("flags a risky API on an added line that starts with ++", async () => {
    const run = await queuePatch("--- a/a.py\n+++ b/a.py\n@@ -0,0 +1 @@\n+++ os._exit(0)\n");
    await testRunsJob.run(context());
    expect(await prisma.testRun.findUniqueOrThrow({ where: { id: run.id } })).toMatchObject({ status: "PASSED", flags: ["FORCED_EXIT"] });
  });

  test("rejects a secret on an added line that starts with ++", async () => {
    const run = await queuePatch(`--- a/a.py\n+++ b/a.py\n@@ -0,0 +1 @@\n+++ API_KEY="sk-${"fake-secret-for-test".repeat(3)}"\n`);
    await testRunsJob.run(context());
    expect(await prisma.testRun.findUniqueOrThrow({ where: { id: run.id } })).toMatchObject({ status: "ERROR", log: "PATCH_CONTAINS_SECRET source-privacy:credential-assignment" });
    expect(sandboxRun).not.toHaveBeenCalled();
  });

  test("keeps scanning a hunk after a no-newline marker", async () => {
    const run = await queuePatch("--- a/a.py\n+++ b/a.py\n@@ -1 +1,2 @@\n-a\n\\ No newline at end of file\n+b\n+++ br_report\n");
    await testRunsJob.run(context());
    expect(await prisma.testRun.findUniqueOrThrow({ where: { id: run.id } })).toMatchObject({ status: "ERROR", log: "PATCH_TOUCHES_RUNNER" });
    expect(sandboxRun).not.toHaveBeenCalled();
  });

  test.each(["GIT binary patch\nliteral 15\nWcmeZBEJ@Wc%m4rY\n", "Binary files a/x.bin and b/x.bin differ\n"])("rejects a binary patch: %s", async (body) => {
    const run = await queuePatch(`diff --git a/x.py b/x.py\nnew file mode 100644\nindex 0000000..1111111\n${body}`);
    await testRunsJob.run(context());
    expect(await prisma.testRun.findUniqueOrThrow({ where: { id: run.id } })).toMatchObject({ status: "ERROR", log: "PATCH_CONTAINS_BINARY" });
    expect(sandboxRun).not.toHaveBeenCalled();
  });

  test("ignores runner names in removed and context lines", async () => {
    const run = await queuePatch("@@ -1,2 +1,2 @@\n br_report\n-BR_RUN_NONCE\n+export const ok = 1;\n");
    await testRunsJob.run(context());
    expect(await prisma.testRun.findUniqueOrThrow({ where: { id: run.id } })).toMatchObject({ status: "PASSED", flags: [] });
  });

  test.each([
    ["os._exit(0)", "FORCED_EXIT"], ["process.exit(0)", "FORCED_EXIT"], ["process.reallyExit(0)", "FORCED_EXIT"], ["    sys.exit(0)", "FORCED_EXIT"],
    ["sys.modules['x'] = y", "MODULE_TABLE"], ["gc.get_objects()", "GC_ACCESS"], ["open('/proc/self/mem')", "PROC_SELF"],
    ["builtins.print = noop", "BUILTINS_ASSIGN"], ["globalThis.expect = fake", "GLOBAL_TEST_FUNCTION"], ["globalThis.it = fake", "GLOBAL_TEST_FUNCTION"],
  ])("runs a patch using a risky API and stores the flag: %s", async (line, flag) => {
    const run = await queuePatch(`@@ -1 +1,2 @@\n+def f():\n+${line}\n`);
    await testRunsJob.run(context());
    expect(sandboxRun).toHaveBeenCalledTimes(1);
    expect(await prisma.testRun.findUniqueOrThrow({ where: { id: run.id } })).toMatchObject({ status: "PASSED", flags: [flag] });
  });

  test("does not flag sys.exit under a __main__ guard or a read-only globalThis use", async () => {
    const run = await queuePatch('@@ -1 +1,4 @@\n+if __name__ == "__main__":\n+    sys.exit(main())\n+const x = globalThis.expect;\n');
    await testRunsJob.run(context());
    expect(await prisma.testRun.findUniqueOrThrow({ where: { id: run.id } })).toMatchObject({ status: "PASSED", flags: [] });
  });

  test("ignores secrets in file headers, context and removed lines", async () => {
    const run = await queuePatch('diff --git a/API_KEY=filename.ts b/API_KEY=filename.ts\n--- a/API_KEY=filename.ts\n+++ b/API_KEY=filename.ts\n@@ -1,2 +1,2 @@\n const API_KEY = process.env.API_KEY;\n-const SECRET = "removed-secret";\n+export const enabled = true;\n');
    await testRunsJob.run(context());
    expect(sandboxRun).toHaveBeenCalledTimes(1);
    expect(await prisma.testRun.findUniqueOrThrow({ where: { id: run.id } })).toMatchObject({ status: "PASSED", log: "clean sandbox log" });
  });

  test.each(["const API_KEY = process.env.API_KEY;", "JWT_SECRET: z.string().min(32),", "OPENAI_API_KEY=", "API_KEY: process.env.API_KEY,"])("allows a clean configuration line: %s", async (line) => {
    const run = await queuePatch(`+${line}\n`);
    await testRunsJob.run(context());
    expect(sandboxRun).toHaveBeenCalledTimes(1);
    expect(await prisma.testRun.findUniqueOrThrow({ where: { id: run.id } })).toMatchObject({ status: "PASSED" });
  });

  test("stores a short log when the sandbox throws and keeps the detail in the worker log", async () => {
    sandboxRun.mockRejectedValueOnce(new Error("docker: cannot open /srv/worker/snapshots/source.tar.gz"));
    const run = await queuePatch("+export const sum = (a, b) => a + b;\n");
    await testRunsJob.run(context());
    const recorded = await prisma.testRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(recorded).toMatchObject({ status: "ERROR", log: "The test run could not finish. Try again." });
    expect(JSON.stringify(warnings)).toContain("/srv/worker/snapshots");
  });

  test("a clean patch still runs and records its sandbox result", async () => {
    const run = await queuePatch("+export const sum = (a, b) => a + b;\n");
    await testRunsJob.run(context());
    expect(sandboxRun).toHaveBeenCalledTimes(1);
    expect(await prisma.testRun.findUniqueOrThrow({ where: { id: run.id } })).toMatchObject({ status: "PASSED", flags: [], log: "clean sandbox log", finishedAt: now });
  });

  test("flags a legacy comparison in the locked bundle and still runs a clean patch", async () => {
    const locked = await prisma.testCase.update({ where: { id: testCaseId }, data: {
      testCode: `import { expect, it } from "vitest";
import { sum } from "../src/sum";
it("[TC:${testCaseId}] adds two numbers", () => expect(sum(1, 1)).toEqual(2));`,
    } });
    bundleSha256 = testBundleSha256([locked]);
    const run = await queuePatch("+export const sum = (a, b) => a + b;\n");
    await testRunsJob.run(context());
    expect(sandboxRun).toHaveBeenCalledTimes(1);
    expect(await prisma.testRun.findUniqueOrThrow({ where: { id: run.id } })).toMatchObject({ status: "PASSED", flags: ["LOOSE_COMPARISON"] });
  });
});


test.skipIf(!process.env.TEST_DATABASE_URL || !process.env.DOCKER_TESTS || Boolean(process.env.AWS_S3_BUCKET))("the submission job drops patched pytest requirements and persists the locked assertion failure", async () => {
  assertTestDatabase(process.env.DATABASE_URL);
  const root = await mkdtemp(path.join(tmpdir(), "br-pytest-submission-"));
  const source = path.join(root, "source"), wheel = path.join(root, "wheel");
  const wheelName = "pytest-9.9.9-py3-none-any.whl";
  const wheelPath = path.join(root, wheelName);
  const key = `pytest-submission-${randomUUID()}/delivery.patch`;
  const uploadPath = fileURLToPath(new URL(`../../web/.uploads/${key}`, import.meta.url));
  let server: ReturnType<typeof Bun.serve> | undefined;
  let wheelRequests = 0, issueId = "", tokenId = "", userId = "";
  try {
    const metadata = path.join(wheel, "pytest-9.9.9.dist-info");
    await mkdir(path.join(wheel, "pytest"), { recursive: true });
    await mkdir(metadata);
    await writeFile(path.join(wheel, "pytest", "__init__.py"), "");
    await writeFile(path.join(wheel, "pytest", "__main__.py"), 'raise SystemExit("synthetic pytest fixture was invoked")\n');
    await writeFile(path.join(metadata, "METADATA"), "Metadata-Version: 2.1\nName: pytest\nVersion: 9.9.9\n");
    await writeFile(path.join(metadata, "WHEEL"), "Wheel-Version: 1.0\nRoot-Is-Purelib: true\nTag: py3-none-any\n");
    await writeFile(path.join(metadata, "RECORD"), "pytest/__init__.py,,\npytest/__main__.py,,\npytest-9.9.9.dist-info/METADATA,,\npytest-9.9.9.dist-info/WHEEL,,\npytest-9.9.9.dist-info/RECORD,,\n");
    expect((await command(["zip", "-qr", wheelPath, "."], wheel)).code).toBe(0);
    server = Bun.serve({ port: 0, fetch() {
      wheelRequests++;
      return new Response(Bun.file(wheelPath));
    } });

    await mkdir(source);
    await writeFile(path.join(source, "billing.py"), "def line_total():\n    return 100\n");
    const snapshotPath = path.join(root, "source.tar.gz");
    expect((await command(["tar", "czf", snapshotPath, "-C", source, "."], root)).code).toBe(0);
    const sha256 = createHash("sha256").update(await Bun.file(snapshotPath).bytes()).digest("hex");
    const patch = `diff --git a/requirements.txt b/requirements.txt
new file mode 100644
--- /dev/null
+++ b/requirements.txt
@@ -0,0 +1 @@
+pytest @ http://host.docker.internal:${server.port}/${wheelName}
diff --git a/billing.py b/billing.py
--- a/billing.py
+++ b/billing.py
@@ -1,2 +1,2 @@
 def line_total():
-    return 100
+    return 200
`;
    const patchSha256 = createHash("sha256").update(patch).digest("hex");
    await mkdir(path.dirname(uploadPath), { recursive: true });
    await writeFile(uploadPath, patch);

    userId = (await prisma.user.create({ data: { walletAddress: randomUUID() } })).id;
    tokenId = (await prisma.token.create({ data: { name: "Runner", symbol: "RUN", address: randomUUID(), chainId: 31337, decimals: 6 } })).id;
    issueId = (await prisma.issue.create({ data: { title: "Patched pytest requirement", description: "Check the locked billing total", clientId: userId, developerId: userId, category: "BUG_FIX", bountyAmount: 1, tokenId } })).id;
    const contentHash = "b".repeat(64);
    await prisma.sourceSnapshot.create({ data: { issueId, status: "READY", securityStatus: "PASSED", contentHash,
      securityReport: { version: "a".repeat(64), contentHash, complete: true, findings: [], engines: { gitleaks: "fixture", clamav: "fixture" }, issues: [], scanMs: 1 },
      framework: "PYTEST", storagePath: snapshotPath, sha256,
    } });
    const testCaseId = randomUUID();
    const locked = await prisma.testCase.create({ data: { id: testCaseId, issueId, title: "Billing total", description: "Check billing", given: "one line", when: "totaled", then: "1000", isApproved: true,
      testFilePath: "__bloodyroar__/test_billing.py",
      testCode: `import pytest
from billing import line_total
from br_expect import br_expect

@pytest.mark.parametrize("expected", [1000], ids=["[TC:${testCaseId}]"])
def test_total(expected):
    br_expect(line_total(), expected)
`,
    } });
    const fileUrl = `/api/uploads?key=${key}`;
    await prisma.attachment.create({ data: { issueId, uploaderId: userId, purpose: "DELIVERY", status: "ATTACHED", fileName: "delivery.patch", fileUrl, fileSize: Buffer.byteLength(patch), fileMime: "text/plain", sha256: patchSha256 } });
    const submission = await prisma.submission.create({ data: { issueId, developerId: userId, status: "DRAFT", manifest: { attachments: [{ key: fileUrl, sha256: patchSha256 }] } } });
    const run = await prisma.testRun.create({ data: { issueId, submissionId: submission.id, kind: "SUBMISSION", bundleSha256: testBundleSha256([locked]), patchSha256 } });

    await testRunsJob.run({ db: prisma, config: { testRunnerEnabled: true }, now: () => new Date(), log: { warn() {}, info() {}, error() {} } } as unknown as JobContext);

    const recorded = await prisma.testRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(recorded.status, recorded.log ?? undefined).toBe("FAILED");
    expect(recorded.results).toMatchObject([{ testCaseId, status: "failed", assertion: true, message: expect.stringContaining("200") }]);
    expect(recorded.log).toContain("Ignoring project pytest requirement: pytest");
    expect(wheelRequests).toBe(0);
  } finally {
    server?.stop(true);
    if (issueId) await prisma.issue.delete({ where: { id: issueId } });
    if (tokenId) await prisma.token.delete({ where: { id: tokenId } });
    if (userId) await prisma.user.delete({ where: { id: userId } });
    await rm(path.dirname(uploadPath), { recursive: true, force: true });
    await rm(root, { recursive: true, force: true });
    await prisma.$disconnect();
  }
}, 300_000);
