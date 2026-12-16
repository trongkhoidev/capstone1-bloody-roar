import { createHash, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test } from "bun:test";
import { prisma } from "@bloody-roar/database";
import { BugBrief, briefHash, hasStableEvidence } from "@bloody-roar/shared/testgen";
import { runTestGeneration } from "../src/jobs/testgen";
import { command } from "../src/runner/command";
import { runInSandbox } from "../src/runner/sandbox";
import { bandDescription, bandFile, bandSeed, bandSources, capacityPlan, feeDescription, feeFile, feeSources, searchDescription, searchFile, searchSources } from "./testgen-plan-fixtures";
import type { JobContext } from "../src/runtime/scheduler";

const security = { securityStatus: "PASSED" as const, contentHash: "b".repeat(64), securityReport: { version: "a".repeat(64), contentHash: "b".repeat(64), complete: true, findings: [], engines: { gitleaks: "fixture", clamav: "fixture" }, issues: [], scanMs: 1 } };

export async function testgenFixture(actual = "2", expected = "2.5", extra: Array<{ id: string; input: string; actual: string; expected: string }> = [], source = "export const fee = (a: number) => a * 0.02;\n", packageJson = '{"type":"module","devDependencies":{"vitest":"2.1.9"}}', input = "fee(100)") {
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
    await writeFile(path.join(directory, "src/fee.ts"), source);
    await writeFile(path.join(directory, "package.json"), packageJson);
    const storagePath = path.join(root, "source.tar.gz");
    const tar = await command(["tar", "czf", storagePath, "-C", directory, "."], root);
    if (tar.code) throw new Error(tar.log);
    const sha256 = createHash("sha256").update(await readFile(storagePath)).digest("hex");
    const brief = BugBrief.parse({
      kind: "BUG", actual: "The fee is too low for an amount of 100.",
      expected: "The fee should be 2.5 for an amount of 100.",
      focusFiles: ["src/fee.ts"], steps: ["Call fee(100)"],
      examples: [{ id: "EX-1", input, actual, expected }, ...extra],
    });
    const hash = briefHash(brief);
    const user = await prisma.user.create({ data: { walletAddress: wallet } });
    const token = await prisma.token.create({ data: { name: "Testgen", symbol: "TG", address: wallet, chainId: 31337, decimals: 6 } });
    const issue = await prisma.issue.create({ data: { category: "BUG_FIX", title: "Fee regression", description: "The current fee is too low.", clientId: user.id, tokenId: token.id, bountyAmount: 10, brief, briefHash: hash } });
    await prisma.sourceSnapshot.create({ data: { ...security, issueId: issue.id, status: "READY", framework: "VITEST", storagePath, sha256, fileTree: [{ path: "src/fee.ts", size: source.length }], skeleton: {} } });
    const run = await prisma.testGenRun.create({ data: { issueId: issue.id, createdById: user.id, briefHash: hash, sourceSha256: sha256 } });
    const ctx = {
      db: prisma, config: { testRunnerEnabled: true, snapshotDir: path.join(root, "snapshots") },
      now: () => new Date(), log: { warn() {} },
    } as unknown as JobContext;
    return { ctx, run, issue, brief, root, storagePath, cleanup };
  } catch (error) {
    await cleanup();
    throw error;
  }
}

export function fixtureCompletion(actualLiteral = "2", importPath = "../src/fee", expectedLiteral = "2.5") {
  return JSON.stringify({ cases: [{
    exampleId: "EX-1", title: "fee(100) returns 2.5", given: "an amount of 100", when: "fee is calculated",
    then: "the fee is 2.5", testFilePath: "__bloodyroar__/fee.test.ts",
    testCode: `import { test } from "vitest"; import { brExpect } from "/br-reporters/br_expect.mjs"; import { fee } from "${importPath}"; test("[TC:{{ID}}] fee(100)", () => brExpect(fee(100), __BR_EXPECT__));`,
    actualLiteral, expectedLiteral,
  }], skipped: [] });
}

type Seed = { id: string; kind: "bug" | "guard"; call: { file: string; export: string; args: string[] }; expected: string };

export async function coverageFixture({ files, description, seeds, packageJson = '{"type":"module","devDependencies":{"vitest":"2.1.9"}}' }: { files: Record<string, string>; description: string; seeds: Seed[]; packageJson?: string }) {
  const { probeCallHash, probeVersion } = await import("@bloody-roar/database");
  const { BugBriefV2 } = await import("@bloody-roar/shared/testgen");
  const { measureCall } = await import("../src/jobs/bug-probes");
  const root = await mkdtemp(path.join(tmpdir(), "br-coverage-"));
  const wallet = randomUUID();
  const cleanup = async () => {
    await prisma.issue.deleteMany({ where: { client: { walletAddress: wallet } } });
    await prisma.user.deleteMany({ where: { walletAddress: wallet } });
    await prisma.token.deleteMany({ where: { address: wallet } });
    await rm(root, { recursive: true, force: true });
  };
  const archive = async (name: string, tree: Record<string, string>) => {
    const directory = path.join(root, name);
    for (const [file, content] of Object.entries(tree)) {
      await mkdir(path.dirname(path.join(directory, file)), { recursive: true });
      await writeFile(path.join(directory, file), content);
    }
    await writeFile(path.join(directory, "package.json"), packageJson);
    const storagePath = path.join(root, `${name}.tar.gz`);
    const tar = await command(["tar", "czf", storagePath, "-C", directory, "."], root);
    if (tar.code) throw new Error(tar.log);
    return { storagePath, sha256: createHash("sha256").update(await readFile(storagePath)).digest("hex") };
  };
  try {
    const fileTree = Object.entries(files).map(([file, content]) => ({ path: file, size: content.length }));
    const { storagePath, sha256 } = await archive("source", files);
    const user = await prisma.user.create({ data: { walletAddress: wallet } });
    const token = await prisma.token.create({ data: { name: "Coverage", symbol: "CV", address: wallet, chainId: 31337, decimals: 6 } });
    const issue = await prisma.issue.create({ data: { category: "BUG_FIX", title: "Coverage fixture", description, clientId: user.id, tokenId: token.id, bountyAmount: 10 } });
    const source = await prisma.sourceSnapshot.create({ data: { ...security, issueId: issue.id, status: "READY", framework: "VITEST", storagePath, sha256, fileTree, skeleton: {} } });
    const examples = [];
    for (const seed of seeds) {
      const measured = await measureCall({ snapshotPath: storagePath, framework: "VITEST", fileTree, call: seed.call });
      if (!("actual" in measured)) throw new Error(`seed probe failed: ${JSON.stringify(measured)}`);
      const probe = await prisma.bugProbe.create({ data: { issueId: issue.id, ownerId: user.id, snapshotId: source.id, sourceAttempt: source.attempt, framework: "VITEST", sourceSha256: sha256, version: probeVersion, call: seed.call, callHash: probeCallHash(seed.call), status: "DONE", actual: measured.actual, sandboxRuns: 1 } });
      examples.push({ id: seed.id, kind: seed.kind, call: seed.call, expected: seed.expected, actual: measured.actual, actualSource: "probe", probeId: probe.id });
    }
    const brief = BugBriefV2.parse({ version: 2, kind: "BUG", description, examples });
    const hash = briefHash(brief);
    await prisma.issue.update({ where: { id: issue.id }, data: { brief, briefHash: hash } });
    const queue = () => prisma.testGenRun.create({ data: { issueId: issue.id, createdById: user.id, briefHash: hash, sourceSha256: sha256, coverage: true } });
    const ctx = { db: prisma, config: { testRunnerEnabled: true, snapshotDir: path.join(root, "snapshots") }, now: () => new Date(), log: { warn() {} } } as unknown as JobContext;
    return { ctx, issue, user, brief, hash, source, storagePath, sha256, queue, archive, cleanup, root };
  } catch (error) {
    await cleanup();
    throw error;
  }
}

export function plannerAI(plans: unknown | (() => unknown)) {
  const requests: Array<{ system: string; prompt: string }> = [];
  const complete = async (input: Parameters<typeof import("@bloody-roar/shared/ai/model-router").completeAI>[0], deps?: Parameters<typeof import("@bloody-roar/shared/ai/model-router").completeAI>[1]) => {
    const { completeAI } = await import("@bloody-roar/shared/ai/model-router");
    const key = process.env.DEEPSEEK_API_KEY, custom = process.env.AI_BASE_URL;
    process.env.DEEPSEEK_API_KEY = "test-provider-key";
    delete process.env.AI_BASE_URL;
    try {
      return await completeAI(input, { ...deps, fetcher: async (_url, init) => {
        const messages = JSON.parse(String(init?.body)).messages as Array<{ role: string; content: string }>;
        requests.push({ system: messages[0]!.content, prompt: messages.slice(1).map((message) => message.content).join("\n") });
        const body = typeof plans === "function" ? (plans as () => unknown)() : plans;
        return Response.json({ choices: [{ message: { content: typeof body === "string" ? body : JSON.stringify(body) } }], usage: { prompt_tokens: 3000, completion_tokens: 900 } });
      } });
    } finally {
      if (key === undefined) delete process.env.DEEPSEEK_API_KEY; else process.env.DEEPSEEK_API_KEY = key;
      if (custom !== undefined) process.env.AI_BASE_URL = custom;
    }
  };
  return { complete, requests };
}

const dockerTestsEnabled = Boolean(process.env.TEST_DATABASE_URL && process.env.DOCKER_TESTS);

export type Fixture = Awaited<ReturnType<typeof coverageFixture>>;

export const searchFixture = () => coverageFixture({
  files: { [searchFile]: searchSources.baseline }, description: searchDescription + "\nReviewed oracle src/search.ts#firstIndex: indexOf($1, $2)",
  seeds: [
    { id: "EX-1", kind: "bug", call: { file: searchFile, export: "firstIndex", args: ["[1,2,2,2,3,4]", "2"] }, expected: "1" },
    { id: "EX-2", kind: "guard", call: { file: searchFile, export: "firstIndex", args: ["[1,3,5]", "3"] }, expected: "1" },
  ],
});
export const feeFixture = () => coverageFixture({
  files: { [feeFile]: feeSources.baseline }, description: feeDescription + '\nReviewed oracle src/fees.ts#computeFee: if(eq($2, "VIP"), floor($1 * 100 / 10000), max(floor($1 * 250 / 10000), 50))',
  seeds: [{ id: "EX-1", kind: "bug", call: { file: feeFile, export: "computeFee", args: ["1000", '"VIP"'] }, expected: "10" }],
});
export const bandFixture = () => coverageFixture({ files: { [bandFile]: bandSources.baseline }, description: bandDescription + "\nReviewed oracle src/band.ts#band: floor($1 / 7) * 7", seeds: [bandSeed] });

export const casesOf = (fixture: Fixture) => prisma.testCase.findMany({ where: { issueId: fixture.issue.id }, orderBy: [{ criterionRef: "asc" }, { id: "asc" }] });
export const refs = async (fixture: Fixture) => (await casesOf(fixture)).map((row) => row.criterionRef).sort();

export async function failingOn(fixture: Fixture, name: string, source: string, file: string) {
  const cases = await casesOf(fixture);
  const { storagePath } = await fixture.archive(name, { [file]: source });
  const run = await runInSandbox({ snapshotPath: storagePath, framework: "VITEST", installCommand: "", files: cases.map((row) => ({ id: row.id, path: row.testFilePath!, code: row.testCode! })) });
  expect(run.results).toHaveLength(cases.length);
  return cases.filter((row) => run.results.find((item) => item.testCaseId === row.id)?.status === "failed").map((row) => row.criterionRef).sort();
}

export const capacityTest = (proposed: number, total = Math.min(25, proposed)) =>
  test.skipIf(!dockerTestsEnabled)(`runner capacity: ${total} of ${proposed} distinct cases through batches, probes and the confirmation run (capacity only, not planner quality)`, async () => {
    const fixture = await bandFixture();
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
