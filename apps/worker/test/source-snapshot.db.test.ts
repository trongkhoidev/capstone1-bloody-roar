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
    const files = {
      "package.json": JSON.stringify({ devDependencies: { vitest: "2.1.9" } }),
      "src/a.ts": "export function sum(a: number, b: number) { return a + b; }",
      ".next/x.js": "export const artifact = 1;",
      "repomix.config.json": JSON.stringify({ ignore: { customPatterns: ["src/**"] } }),
      "config/secrets.json": '{ "database": { "password": "BRQA_R6_CANARY_A" }, "webhookToken": "BRQA_R6_CANARY_B" }',
      "src/settings.json": '{ "smtpPassword": "BRQA_R6_CANARY_C" }',
      ".npmrc": "//registry.npmjs.org/:_authToken=BRQA_R6_CANARY_D",
    };
    expect((await command(["python3", "-c", "import json,sys,zipfile\nwith zipfile.ZipFile(sys.argv[1], 'w') as z:\n for name,content in json.loads(sys.argv[2]).items(): z.writestr(name,content)", zip, JSON.stringify(files)], root)).code).toBe(0);
    const archive = await readFile(zip);
    const attachment = await prisma.attachment.create({ data: {
      issueId: issue.id, uploaderId: user.id, purpose: "SOURCE", status: "ATTACHED",
      fileName: "source.zip", fileSize: archive.length, fileMime: "application/zip",
      fileUrl: `/api/uploads?key=${wallet}/source.zip`, sha256: createHash("sha256").update(archive).digest("hex"),
    } });
    await prisma.sourceSnapshot.create({ data: { issueId: issue.id, attachmentId: attachment.id } });
    await sourceSnapshotJob.run({ db: prisma, config: { testRunnerEnabled: true, snapshotDir: path.join(root, "snapshots") }, now: () => new Date(), log: { warn() {} } } as unknown as JobContext);
    const snapshot = await prisma.sourceSnapshot.findUniqueOrThrow({ where: { issueId: issue.id } });
    expect(snapshot.status, snapshot.error ?? "").toBe("READY");
    expect(snapshot.skeleton).toMatchObject({ "src/a.ts": expect.stringContaining("function sum") });
    expect(Object.keys(snapshot.skeleton ?? {})).not.toContain(".next/x.js");
    expect(JSON.stringify(snapshot)).not.toContain("BRQA_R6_CANARY");
    const unpacked = path.join(root, "unpacked"); await mkdir(unpacked);
    expect((await command(["tar", "xzf", snapshot.storagePath!, "-C", unpacked], root)).code).toBe(0);
    expect((await command(["grep", "-rl", "BRQA_R6_CANARY", unpacked], root)).log).toBe("");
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
