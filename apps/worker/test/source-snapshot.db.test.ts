import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { prisma } from "@bloody-roar/database";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { command } from "../src/runner/command";
import { sourceSnapshotJob } from "../src/jobs/source-snapshot";
import { dependencyCacheDir, prepareDependencies } from "../src/runner/sandbox";
import type { JobContext } from "../src/runtime/scheduler";

describe.skipIf(!process.env.TEST_DATABASE_URL)("snapshot worker recovery", () => {
  const wallet = randomUUID();
  let tokenId = "";
  beforeAll(async () => {
    await prisma.user.create({ data: { walletAddress: wallet } });
    tokenId = (await prisma.token.create({ data: { name: "Snapshot", symbol: "SRC", address: wallet, chainId: 31337, decimals: 6 } })).id;
  });
  afterAll(async () => {
    if (tokenId) await prisma.issue.deleteMany({ where: { tokenId } });
    await prisma.user.deleteMany({ where: { walletAddress: wallet } });
    if (tokenId) await prisma.token.delete({ where: { id: tokenId } });
    await prisma.$disconnect();
  });
  test.skipIf(!process.env.DOCKER_TESTS).each([false, true])("reprocesses a pinned snapshot without acknowledgement, corrupted: %s", async (corrupted) => {
    const root = await mkdtemp(path.join(tmpdir(), "br-pinned-"));
    const user = await prisma.user.findUniqueOrThrow({ where: { walletAddress: wallet } });
    const issue = await prisma.issue.create({ data: { title: "Pinned snapshot", description: "Archived source", clientId: user.id, category: "BUG_FIX", bountyAmount: 1, tokenId } });
    try {
      const project = path.join(root, "project");
      await mkdir(project);
      await Bun.write(path.join(project, "archived.ts"), "export const archived = 42;\n");
      const storagePath = path.join(root, "stored.tar.gz");
      expect((await command(["python3", "-c", "import sys,tarfile; t=tarfile.open(sys.argv[1],'w:gz'); t.add(sys.argv[2],arcname='.'); t.close()", storagePath, project], root)).code).toBe(0);
      const sha256 = createHash("sha256").update(await readFile(storagePath)).digest("hex");
      if (corrupted) await Bun.write(storagePath, "corrupted archive");
      await prisma.sourceSnapshot.create({ data: { issueId: issue.id, status: "PENDING", acknowledgement: null, repoUrl: "http://127.0.0.1:1/unreachable.git", ref: "HEAD", storagePath, sha256, commitSha: "old-pinned-commit" } });
      await sourceSnapshotJob.run({ db: prisma, config: { testRunnerEnabled: false, snapshotDir: path.join(root, "snapshots") }, now: () => new Date() } as JobContext);
      const saved = await prisma.sourceSnapshot.findUniqueOrThrow({ where: { issueId: issue.id } });
      expect(saved.commitSha).toBe("old-pinned-commit");
      if (corrupted) expect(saved).toMatchObject({ status: "FAILED", error: "The uploaded file did not match its checksum. Upload it again." });
      else {
        expect(saved.status, saved.error ?? "").toBe("READY");
        expect(saved.fileTree).toEqual([{ path: "archived.ts", size: 28 }]);
        expect(saved.context).toContain("archived.ts");
      }
    } finally {
      await prisma.issue.delete({ where: { id: issue.id } });
      await rm(root, { recursive: true, force: true });
    }
  }, 120_000);
  test("requeues a stale PROCESSING snapshot and leaves a fresh one running", async () => {
    const user = await prisma.user.findUniqueOrThrow({ where: { walletAddress: wallet } });
    const now = new Date();
    const issue = await prisma.issue.create({ data: { title: "stale snapshot", description: "test", clientId: user.id, category: "BUG_FIX", bountyAmount: 1, tokenId } });
    const freshIssue = await prisma.issue.create({ data: { title: "fresh snapshot", description: "test", clientId: user.id, category: "BUG_FIX", bountyAmount: 1, tokenId } });
    const stale = await prisma.sourceSnapshot.create({ data: { issueId: issue.id, status: "PROCESSING", processingToken: "old-job", updatedAt: new Date(now.getTime() - 21 * 60_000) } });
    const fresh = await prisma.sourceSnapshot.create({ data: { issueId: freshIssue.id, status: "PROCESSING", processingToken: "active-job", updatedAt: now } });
    await sourceSnapshotJob.run({ db: prisma, config: { testRunnerEnabled: true }, now: () => now } as JobContext);
    expect(await prisma.sourceSnapshot.findUnique({ where: { id: stale.id } })).toMatchObject({ status: "PENDING", processingToken: null, attempts: 1 });
    expect(await prisma.sourceSnapshot.findUnique({ where: { id: fresh.id } })).toMatchObject({ status: "PROCESSING", processingToken: "active-job" });
  });
  test("fails a stale PROCESSING snapshot after two retries", async () => {
    const user = await prisma.user.findUniqueOrThrow({ where: { walletAddress: wallet } });
    const issue = await prisma.issue.create({ data: { title: "exhausted snapshot", description: "test", clientId: user.id, category: "BUG_FIX", bountyAmount: 1, tokenId } });
    const now = new Date();
    const snapshot = await prisma.sourceSnapshot.create({ data: { issueId: issue.id, status: "PROCESSING", processingToken: "old-job", attempts: 2, updatedAt: new Date(now.getTime() - 21 * 60_000) } });
    await sourceSnapshotJob.run({ db: prisma, config: { testRunnerEnabled: true }, now: () => now } as JobContext);
    expect(await prisma.sourceSnapshot.findUnique({ where: { id: snapshot.id } })).toMatchObject({ status: "FAILED", processingToken: null, error: "worker lost", attempts: 2 });
  });
});

test.skipIf(!process.env.TEST_DATABASE_URL || !process.env.DOCKER_TESTS)("builds a skeleton without reading the repository repomix config", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "br-skeleton-"));
  const wallet = randomUUID();
  const upload = path.resolve(import.meta.dir, "../../web/.uploads", wallet);
  try {
    const user = await prisma.user.create({ data: { walletAddress: wallet } });
    const token = await prisma.token.create({ data: { name: "Skeleton", symbol: "PACK", address: wallet, chainId: 31337, decimals: 6 } });
    const issue = await prisma.issue.create({ data: { title: "Snapshot skeleton", description: "test", clientId: user.id, category: "BUG_FIX", bountyAmount: 1, tokenId: token.id } });
    await mkdir(upload, { recursive: true });
    const zip = path.join(upload, "source.zip");
    const canary = (suffix: string) => ["BRQA_R6_CANARY_", suffix].join("");
    const files = {
      "package.json": JSON.stringify({ devDependencies: { vitest: "2.1.9" } }),
      "src/a.ts": "export function sum(a: number, b: number) { return a + b; }",
      ".next/x.js": "export const artifact = 1;",
      "repomix.config.json": JSON.stringify({ ignore: { customPatterns: ["src/**"] } }),
      "config/secrets.json": JSON.stringify({ database: { password: canary("A") }, webhookToken: canary("B") }),
      "src/settings.json": JSON.stringify({ smtpPassword: canary("C") }),
      ".npmrc": "//registry.npmjs.org/:_authToken=" + canary("D"),
    };
    expect((await command(["python3", "-c", "import json,sys,zipfile\nwith zipfile.ZipFile(sys.argv[1], 'w') as z:\n for name,content in json.loads(sys.argv[2]).items(): z.writestr(name,content)", zip, JSON.stringify(files)], root)).code).toBe(0);
    const archive = await readFile(zip);
    const attachment = await prisma.attachment.create({ data: {
      issueId: issue.id, uploaderId: user.id, purpose: "SOURCE", status: "ATTACHED",
      fileName: "source.zip", fileSize: archive.length, fileMime: "application/zip",
      fileUrl: `/api/uploads?key=${wallet}/source.zip`, sha256: createHash("sha256").update(archive).digest("hex"),
    } });
    await prisma.sourceSnapshot.create({ data: { issueId: issue.id, attachmentId: attachment.id } });
    const ctx = { db: prisma, config: { testRunnerEnabled: false, snapshotDir: path.join(root, "snapshots") }, now: () => new Date(), log: { warn() {} } } as unknown as JobContext;
    await sourceSnapshotJob.run(ctx);
    const warning = await prisma.sourceSnapshot.findUniqueOrThrow({ where: { issueId: issue.id } });
    expect(warning).toMatchObject({ status: "FAILED", securityStatus: "WARNING", context: null, skeleton: null });
    const { parseSecurityReport } = await import("@bloody-roar/shared/source-security");
    const report = parseSecurityReport(warning.securityReport);
    expect(report?.complete).toBe(true);
    await prisma.sourceSnapshot.update({ where: { id: warning.id }, data: { status: "PENDING", acknowledgement: report!.version, acknowledgedBy: user.id, acknowledgedAt: new Date(), attempt: { increment: 1 } } });
    await sourceSnapshotJob.run(ctx);
    const snapshot = await prisma.sourceSnapshot.findUniqueOrThrow({ where: { issueId: issue.id } });
    expect(snapshot.status, snapshot.error ?? "").toBe("READY");
    expect(snapshot.skeleton).toMatchObject({ "src/a.ts": expect.stringContaining("function sum") });
    expect(Object.keys(snapshot.skeleton ?? {})).not.toContain(".next/x.js");
    expect(JSON.stringify(snapshot)).not.toContain("BRQA_R6_CANARY");
    const unpacked = path.join(root, "unpacked"); await mkdir(unpacked);
    expect((await command(["tar", "xzf", snapshot.storagePath!, "-C", unpacked], root)).code).toBe(0);
    expect(await readFile(path.join(unpacked, "config/secrets.json"), "utf8")).toBe(files["config/secrets.json"]);
    expect(await readFile(path.join(unpacked, "src/settings.json"), "utf8")).toBe(files["src/settings.json"]);
    expect(await readFile(path.join(unpacked, ".npmrc"), "utf8")).toBe(files[".npmrc"]);
    expect(await readdir(path.join(root, "deps-cache")).catch(() => [])).toHaveLength(0);
    await prepareDependencies({ snapshotPath: snapshot.storagePath!, framework: "VITEST", cacheDir: dependencyCacheDir(path.join(root, "snapshots"), snapshot.sha256!, "VITEST") });
    expect(await readdir(path.join(root, "deps-cache"))).toHaveLength(1);
  } finally {
    await prisma.issue.deleteMany({ where: { client: { walletAddress: wallet } } });
    await prisma.token.deleteMany({ where: { address: wallet } });
    await prisma.user.deleteMany({ where: { walletAddress: wallet } });
    await rm(root, { recursive: true, force: true });
    await rm(upload, { recursive: true, force: true });
  }
}, 300_000);

test.skipIf(!process.env.TEST_DATABASE_URL)("runtime discoveries quarantine downloads and stale reports cannot quarantine a replacement", async () => {
  const { assertTestDatabase } = await import("@bloody-roar/database/test-guard");
  assertTestDatabase(process.env.TEST_DATABASE_URL);
  const { observeSourceSecurity } = await import("../src/runner/source-security");
  const { sourceReleased } = await import("@bloody-roar/shared/source-security");
  const wallet = randomUUID();
  const user = await prisma.user.create({ data: { walletAddress: wallet } });
  const token = await prisma.token.create({ data: { name: "Runtime guard", symbol: "RG", address: wallet, decimals: 6, chainId: 31337 } });
  const issue = await prisma.issue.create({ data: { clientId: user.id, tokenId: token.id, title: "Runtime detection", description: "Guard report lifecycle", category: "BUG_FIX", bountyAmount: 1 } });
  const passed = { version: "a".repeat(64), contentHash: "b".repeat(64), complete: true, findings: [], engines: { gitleaks: "old", clamav: "old" }, issues: [], scanMs: 1 };
  try {
    const source = await prisma.sourceSnapshot.create({ data: { issueId: issue.id, status: "READY", securityStatus: "PASSED", securityReport: passed, contentHash: passed.contentHash, storagePath: "/tmp/old-source", sha256: "old-sha" } });
    const blocked = { ...passed, version: "c".repeat(64), findings: [{ kind: "malware" as const, severity: "CRITICAL" as const, confidence: "HIGH" as const, path: "payload", rule: "Test.Signature", engine: "clamav", message: "Signature detected", action: "Replace source", evidence: "[redacted; see rule and location]" }] };
    await expect(observeSourceSecurity(prisma, source)(blocked)).rejects.toThrow("Source security decision changed");
    const saved = await prisma.sourceSnapshot.findUniqueOrThrow({ where: { id: source.id } });
    expect(saved).toMatchObject({ status: "FAILED", securityStatus: "BLOCKED", acknowledgement: null });
    expect(sourceReleased(saved)).toBe(false);
    await prisma.sourceSnapshot.update({ where: { id: source.id }, data: { status: "PENDING", attempt: { increment: 1 }, sha256: "replacement" } });
    await expect(observeSourceSecurity(prisma, source)(blocked)).rejects.toThrow();
    expect(await prisma.sourceSnapshot.findUniqueOrThrow({ where: { id: source.id } })).toMatchObject({ status: "PENDING", sha256: "replacement", attempt: source.attempt + 1 });
  } finally {
    await prisma.issue.delete({ where: { id: issue.id } }); await prisma.token.delete({ where: { id: token.id } }); await prisma.user.delete({ where: { id: user.id } });
  }
});

test.skipIf(!process.env.TEST_DATABASE_URL)("runtime extraction failures preserve source release without running dependencies or tests", async () => {
  const { observeSourceSecurity } = await import("../src/runner/source-security");
  const { runInSandbox } = await import("../src/runner/sandbox");
  const { sourceReleased } = await import("@bloody-roar/shared/source-security");
  const root = await mkdtemp(path.join(tmpdir(), "br-runtime-extract-"));
  const wallet = randomUUID();
  const user = await prisma.user.create({ data: { walletAddress: wallet } });
  const token = await prisma.token.create({ data: { name: "Runtime extraction", symbol: "RE", address: wallet, decimals: 6, chainId: 31337 } });
  const passed = { version: "a".repeat(64), contentHash: "b".repeat(64), complete: true, findings: [], engines: { gitleaks: "fixture", clamav: "fixture" }, issues: [], scanMs: 1 };
  try {
    const snapshotPath = path.join(root, "unreadable.tar.gz");
    await Bun.write(snapshotPath, "not an archive");
    for (const boundary of ["dependencies", "runner"]) {
      const issue = await prisma.issue.create({ data: { clientId: user.id, tokenId: token.id, title: boundary, description: "Unreadable snapshot", category: "BUG_FIX", bountyAmount: 1 } });
      const source = await prisma.sourceSnapshot.create({ data: { issueId: issue.id, status: "READY", securityStatus: "PASSED", securityReport: passed, contentHash: passed.contentHash, storagePath: snapshotPath, sha256: "old-sha" } });
      const input = { snapshotPath, framework: "VITEST" as const, onSecurityReport: observeSourceSecurity(prisma, source) };
      if (boundary === "dependencies") await expect(prepareDependencies({ ...input, cacheDir: path.join(root, "cache") })).rejects.toThrow();
      else expect((await runInSandbox({ ...input, installCommand: "", files: [{ id: "test", path: "__bloodyroar__/check.test.ts", code: 'throw new Error("MUST_NOT_EXECUTE")' }] })).status).toBe("error");
      const saved = await prisma.sourceSnapshot.findUniqueOrThrow({ where: { id: source.id } });
      expect(saved).toEqual(source);
      expect(sourceReleased(saved)).toBe(true);
      expect(await readdir(path.join(root, "cache")).catch(() => [])).toEqual([]);
    }
  } finally {
    await prisma.issue.deleteMany({ where: { clientId: user.id } });
    await prisma.token.delete({ where: { id: token.id } });
    await prisma.user.delete({ where: { id: user.id } });
    await rm(root, { recursive: true, force: true });
  }
}, 120_000);

test.skipIf(!process.env.TEST_DATABASE_URL)("runtime rescan preserves matching acknowledgement and incomplete reports but revokes changed warnings", async () => {
  const { observeSourceSecurity } = await import("../src/runner/source-security");
  const { sourceReleased } = await import("@bloody-roar/shared/source-security");
  const wallet = randomUUID();
  const user = await prisma.user.create({ data: { walletAddress: wallet } });
  const token = await prisma.token.create({ data: { name: "Runtime reports", symbol: "RR", address: wallet, decimals: 6, chainId: 31337 } });
  const issue = await prisma.issue.create({ data: { clientId: user.id, tokenId: token.id, title: "Runtime warning", description: "Report acknowledgement", category: "BUG_FIX", bountyAmount: 1 } });
  const warning = { version: "a".repeat(64), contentHash: "b".repeat(64), complete: true, findings: [{ kind: "secret" as const, severity: "HIGH" as const, confidence: "HIGH" as const, path: "settings.ts", rule: "credential-literal", engine: "br-static", message: "Possible credential", action: "Rotate and review", evidence: "[redacted; see rule and location]" }], engines: { gitleaks: "fixture", clamav: "fixture" }, issues: [], scanMs: 1 };
  try {
    const source = await prisma.sourceSnapshot.create({ data: { issueId: issue.id, status: "READY", securityStatus: "WARNING", securityReport: warning, contentHash: warning.contentHash, acknowledgement: warning.version, acknowledgedBy: user.id, acknowledgedAt: new Date(), storagePath: "/tmp/warning-source", sha256: "warning-sha", context: "source context" } });
    await observeSourceSecurity(prisma, source)(warning);
    expect(sourceReleased(await prisma.sourceSnapshot.findUniqueOrThrow({ where: { id: source.id } }))).toBe(true);
    await expect(observeSourceSecurity(prisma, source)({ ...warning, version: "c".repeat(64) })).rejects.toThrow("Source security decision changed");
    expect(await prisma.sourceSnapshot.findUniqueOrThrow({ where: { id: source.id } })).toMatchObject({ status: "FAILED", securityStatus: "WARNING", acknowledgement: null, acknowledgedBy: null, acknowledgedAt: null, context: null });
    await prisma.sourceSnapshot.update({ where: { id: source.id }, data: { status: "READY", securityReport: warning, acknowledgement: warning.version, acknowledgedBy: user.id, acknowledgedAt: new Date() } });
    const before = await prisma.sourceSnapshot.findUniqueOrThrow({ where: { id: source.id } });
    await observeSourceSecurity(prisma, source)({ ...warning, complete: false, issues: ["Scanner unavailable"] });
    const saved = await prisma.sourceSnapshot.findUniqueOrThrow({ where: { id: source.id } });
    expect(saved).toEqual(before);
    expect(sourceReleased(saved)).toBe(true);
  } finally {
    await prisma.issue.delete({ where: { id: issue.id } });
    await prisma.token.delete({ where: { id: token.id } });
    await prisma.user.delete({ where: { id: user.id } });
  }
});
