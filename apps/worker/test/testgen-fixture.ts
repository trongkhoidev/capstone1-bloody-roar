import { createHash, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { prisma } from "@bloody-roar/database";
import { BugBrief, briefHash } from "@bloody-roar/shared/testgen";
import { command } from "../src/runner/command";
import type { JobContext } from "../src/runtime/scheduler";

export async function testgenFixture(actual = "2", expected = "2.5", extra: Array<{ id: string; input: string; actual: string; expected: string }> = []) {
  const root = await mkdtemp(path.join(tmpdir(), "br-testgen-"));
  const wallet = randomUUID();
  const cleanup = async () => {
    await prisma.issue.deleteMany({ where: { client: { walletAddress: wallet } } });
    await prisma.user.deleteMany({ where: { walletAddress: wallet } });
    await prisma.token.deleteMany({ where: { address: wallet } });
    await rm(root, { recursive: true, force: true });
  };
  try {
    const directory = path.join(root, "source");
    await mkdir(path.join(directory, "src"), { recursive: true });
    const source = "export const fee = (a: number) => a * 0.02;\n";
    await writeFile(path.join(directory, "src/fee.ts"), source);
    await writeFile(path.join(directory, "package.json"), '{"type":"module","devDependencies":{"vitest":"2.1.9"}}');
    const storagePath = path.join(root, "source.tar.gz");
    const tar = await command(["tar", "czf", storagePath, "-C", directory, "."], root);
    if (tar.code) throw new Error(tar.log);
    const sha256 = createHash("sha256").update(await readFile(storagePath)).digest("hex");
    const brief = BugBrief.parse({
      kind: "BUG", actual: "The fee is too low for an amount of 100.",
      expected: "The fee should be 2.5 for an amount of 100.",
      focusFiles: ["src/fee.ts"], steps: ["Call fee(100)"],
      examples: [{ id: "EX-1", input: "fee(100)", actual, expected }, ...extra],
    });
    const hash = briefHash(brief);
    const user = await prisma.user.create({ data: { walletAddress: wallet } });
    const token = await prisma.token.create({ data: { name: "Testgen", symbol: "TG", address: wallet, chainId: 31337, decimals: 6 } });
    const issue = await prisma.issue.create({ data: { category: "BUG_FIX", title: "Fee regression", description: "The current fee is too low.", clientId: user.id, tokenId: token.id, bountyAmount: 10, brief, briefHash: hash } });
    await prisma.sourceSnapshot.create({ data: { issueId: issue.id, status: "READY", securityStatus: "PASSED", contentHash: "b".repeat(64), securityReport: { version: "a".repeat(64), contentHash: "b".repeat(64), complete: true, findings: [], engines: { gitleaks: "fixture", clamav: "fixture" }, issues: [], scanMs: 1 }, framework: "VITEST", storagePath, sha256, fileTree: [{ path: "src/fee.ts", size: source.length }], skeleton: {} } });
    const run = await prisma.testGenRun.create({ data: { issueId: issue.id, createdById: user.id, briefHash: hash, sourceSha256: sha256 } });
    const ctx = {
      db: prisma, config: { testRunnerEnabled: true, snapshotDir: path.join(root, "snapshots") },
      now: () => new Date(), log: { warn() {} },
    } as unknown as JobContext;
    return { ctx, run, issue, brief, cleanup };
  } catch (error) {
    await cleanup();
    throw error;
  }
}

export function fixtureCompletion(actualLiteral = "2", importPath = "../src/fee", expectedLiteral = "2.5") {
  return JSON.stringify({ cases: [{
    exampleId: "EX-1", title: "fee(100) returns 2.5", given: "an amount of 100", when: "fee is calculated",
    then: "the fee is 2.5", testFilePath: "__bloodyroar__/fee.test.ts",
    testCode: `import { test, expect } from "vitest"; import { fee } from "${importPath}"; test("[TC:{{ID}}] fee(100)", () => expect(fee(100)).toEqual(__BR_EXPECT__));`,
    actualLiteral, expectedLiteral,
  }], skipped: [] });
}
