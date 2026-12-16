import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { assertTestDatabase } from "../../packages/database/src/test-guard.ts";
assertTestDatabase(process.env.TEST_DATABASE_URL);
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.DIRECT_URL = process.env.TEST_DATABASE_URL;
for (const key of ["AWS_S3_BUCKET", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"]) delete process.env[key];
const { prisma } = await import("../../packages/database/src/index.ts");
const { sourceSnapshotJob } = await import("../../apps/worker/src/jobs/source-snapshot.ts");
const { bugProbeJob } = await import("../../apps/worker/src/jobs/bug-probes.ts");
const { runTestGeneration } = await import("../../apps/worker/src/jobs/testgen.ts");
const { command } = await import("../../apps/worker/src/runner/command.ts");
const { execute, loadSchema } = await import("../../apps/web/src/test/graphql-execute.ts");
const { ucyieldProfile, sameValue } = await import("../../packages/shared/src/testgen/index.ts");
const { scanAndMask } = await import("../../packages/shared/src/ai/scanner.ts");
const output = process.argv[2];
assert(output && !await Bun.file(output).exists(), "Supply a NEW JSON result path");
assert.equal(await prisma.sourceSnapshot.count({ where: { status: { in: ["PENDING", "PROCESSING"] } } }), 0, "Other source jobs exist in this database");
assert.equal(await prisma.testGenRun.count({ where: { status: { in: ["QUEUED", "RUNNING"] } } }), 0, "Other generation jobs exist in this database");
assert.equal(await prisma.bugProbe.count({ where: { status: { in: ["QUEUED", "RUNNING"] } } }), 0, "Other probe jobs exist in this database");
await loadSchema();
const root = await mkdtemp(path.join(tmpdir(), "br-live-v2-"));
process.env.SNAPSHOT_DIR = root;
const query = async (q, user, variables) => {
  const result = await execute(q, { user, db: prisma }, variables);
  assert(!result.errors?.length, result.errors?.map(e => e.message).join("; "));
  return result.data;
};
const hookExpected = JSON.stringify({ before: { phase: "verifying", notice: null }, atDeadline: { phase: "verifying", notice: "verifySlow", polling: true }, completed: { phase: "done", notice: null }, failed: { phase: "stopped", notice: "verifyFailed" }, retried: { phase: "verifying", notice: null, retries: 1 }, afterUnmountRequests: 0, transactions: 0 });
const specs = [
  { id: "sympy-original-zip", zip: "/tmp/capstone-qa-sympy-1.15.0rc1.zip" },
  { id: "sympy-github", repoUrl: "https://github.com/sympy/sympy", ref: "sympy-1.15.0rc1" },
  { id: "ucyield-zip", zip: "sample/client/28-ucyield-verification-timeout/source.zip" },
  { id: "larger-5001", synthetic: true },
];
const results = [];
try {
  for (const spec of specs.filter(spec => !process.argv[3] || process.argv[3].split(",").includes(spec.id))) {
    const start = performance.now(), row = { id: spec.id, finish: "not_started", approved: 0, costs: null, sample: 1 };
    const id = randomUUID();
    let user, token, issue;
    const uploadDir = path.resolve("apps/web/.uploads", id);
    try {
      user = await prisma.user.create({ data: { walletAddress: randomUUID(), role: "ADMIN" } });
      token = await prisma.token.create({ data: { name: "Testgen evaluation", symbol: "EVAL", address: randomUUID(), chainId: 31337, decimals: 6 } });
      const expected = spec.id.startsWith("sympy") ? 'With x=Symbol("x"), y=Symbol("y"), bool(Mod(3*x,6.0*y).subs({x:Rational(21,10),y:Float("0.21")}) > 1) must be True. Return only this boolean. Do not test the separate Mod(5.0*k,2) condition as a failing example.' : spec.synthetic ? "late_fee(100) must return 2.5. Test src/billing/fee.ts." : `Use the reviewed ucyield-internal-v1 lifecycle profile for a saved internal record. At 59999ms verifying/null; at exactly 60000ms verifying/verifySlow and polling true; subsequent done response done/null; failure stopped/verifyFailed; retry verifying/null with exactly one retry; unmount causes zero extra requests; internal transactions exactly zero. Its exact expected return is ${hookExpected}`;
      issue = await prisma.issue.create({ data: { clientId: user.id, tokenId: token.id, title: `Fresh testgen ${spec.id}`, category: "BUG_FIX", description: expected, bountyAmount: 1 } });
      let attachmentId;
      if (!spec.repoUrl) {
        await mkdir(uploadDir, { recursive: true });
        const upload = path.join(uploadDir, "source.zip");
        if (spec.synthetic) {
          const made = await command(["python3", "-c", 'import sys,zipfile\nwith zipfile.ZipFile(sys.argv[1],"w",compression=zipfile.ZIP_DEFLATED) as z:\n z.writestr("package.json",\'{"type":"module","devDependencies":{"vitest":"2.1.9"}}\')\n for i in range(4999): z.writestr(f"src/m{i}.ts", f"export const marker_{i} = {i};\\n")\n z.writestr("src/billing/fee.ts", "\\n"*125000+"export const late_fee = (amount: number) => amount * 0.02;\\n")', upload], root);
          assert.equal(made.code, 0);
        } else await cp(spec.zip, upload);
        const bytes = new Uint8Array(await Bun.file(upload).arrayBuffer());
        row.archiveBytes = bytes.length;
        attachmentId = (await prisma.attachment.create({ data: { issueId: issue.id, uploaderId: user.id, fileName: "source.zip", fileMime: "application/zip", fileSize: bytes.length, fileUrl: `/api/uploads?key=${id}/source.zip`, purpose: "SOURCE", status: "ATTACHED", sha256: createHash("sha256").update(bytes).digest("hex") } })).id;
      }
      await prisma.sourceSnapshot.create({ data: { issueId: issue.id, ...(spec.repoUrl ? { repoUrl: spec.repoUrl, ref: spec.ref } : { attachmentId }) } });
      const ctx = { db: prisma, config: { testRunnerEnabled: true, snapshotDir: root }, now: () => new Date(), log: { warn() {}, info() {} } };
      await sourceSnapshotJob.run(ctx);
      const source = await prisma.sourceSnapshot.findUniqueOrThrow({ where: { issueId: issue.id } });
      row.ingestion = { status: source.status, errorCode: source.errorCode, sourceSha256: source.sha256, commitSha: source.commitSha, files: source.fileTree?.length, preparationMs: performance.now() - start, rssMiB: process.memoryUsage().rss / 1048576 };
      assert.equal(source.status, "READY", source.errorCode ?? "Ingestion failed");
      const analysisStart = performance.now();
      const previous = process.argv[4] ? (await Bun.file(process.argv[4]).json()).results.find(row => row.id === spec.id) : null;
      if (previous) assert.equal(previous.ingestion.commitSha, source.commitSha, "Reviewed replay source revision changed");
      const analysis = previous ? previous.analysis : JSON.parse((await query("mutation($i:String!,$e:String!){analyzeBugForTests(issueId:$i,expectedResult:$e,ignoreImages:true)}", user, { i: issue.id, e: expected })).analyzeBugForTests);
      row.analysisOrigin = previous ? "stored model scenario, manually reviewed, no new model call" : "fresh model call";
      row.analysis = analysis;
      row.analysisMs = performance.now() - analysisStart;
      if (!analysis.calls.length) { row.finish = analysis.reason ?? "no_probes"; continue; }
      const targets = analysis.calls.map(({ expected, quote, criterion, ...target }) => target);
      await query("mutation($i:String!,$c:String!){enqueueBugProbes(issueId:$i,calls:$c,fresh:true){id}}", user, { i: issue.id, c: JSON.stringify(targets) });
      const measurementStart = performance.now();
      for (const target of targets) await bugProbeJob.run(ctx);
      row.measurementMs = performance.now() - measurementStart;
      const probes = await prisma.bugProbe.findMany({ where: { issueId: issue.id }, orderBy: { createdAt: "asc" } });
      row.measurements = probes.map(p => ({ call: p.call, status: p.status, actual: p.actual, error: p.error }));
      const examples = probes.flatMap((probe, i) => {
        if (probe.status !== "DONE") return [];
        const call = probe.call;
        const isProfile = call.profile === ucyieldProfile.version;
        const isSynthetic = spec.synthetic && call.file === "src/billing/fee.ts" && call.export === "late_fee" && JSON.stringify(call.args) === '["100"]';
        const compact = text => text.replaceAll("'", '\"').replace(/[\s;]/g, "");
        const anchors = [
          'x=Symbol("x")\ny=Symbol("y")\nexpr=Mod(3*x,6.0*y).subs({x:Rational(21,10),y:Float("0.21")})\nreturn bool(expr>1)',
          'x=Symbol("x")\ny=Symbol("y")\nreturn bool(Mod(3*x,6.0*y).subs({x:Rational(21,10),y:Float("0.21")})>1)',
        ];
        anchors.push('x=Symbol("x")\ny=Symbol("y")\nexpr=Mod(3*x,6.0*y)\nsubbed=expr.subs({x:Rational(21,10),y:Float("0.21")})\nreturn bool(subbed>1)');
        anchors.push(anchors[0].replace("return bool(expr>1)", 'try:\n    return bool(expr > 1)\nexcept Exception as e:\n    return type(e).__name__'));
        const isAnchor = spec.id.startsWith("sympy") && typeof call.body === "string" && anchors.some(body => compact(body) === compact(call.body)) && call.imports?.every(item => ["sympy/__init__.py", "sympy/core/__init__.py", "sympy/core/mod.py", "sympy/core/numbers.py", "sympy/core/symbol.py"].includes(item.file));
        const value = isProfile ? hookExpected : isSynthetic ? "2.5" : isAnchor ? "True" : null;
        if (!value) return [];
        return [{ id: `EX-${i + 1}`, kind: sameValue(probe.actual, value, source.framework) ? "guard" : "bug", probeId: probe.id, expected: value, call, ...(isProfile ? { oracleConfirmation: { actual: probe.actual, expected: value, contract: "The internal saved record lifecycle has nullable notice: slow pending sets verifySlow, completion clears it to null; thresholds, retry and zero transactions follow the stated contract." } } : {}) }];
      });
      if (!examples.some(e => e.kind === "bug")) { row.finish = "oracle_review_required"; continue; }
      row.confirmation = await query("mutation($i:String!,$d:String!,$e:String!,$r:String!){confirmBugBriefV2(issueId:$i,description:$d,examples:$e,expectedResult:$r){errors briefHash}}", user, { i: issue.id, d: expected, r: expected, e: JSON.stringify(examples) });
      const started = await query("mutation($i:String!){startTestGeneration(issueId:$i,coverage:false){id}}", user, { i: issue.id });
      const generationStart = performance.now();
      await runTestGeneration(ctx);
      row.generationAndRerunMs = performance.now() - generationStart;
      const run = await prisma.testGenRun.findUniqueOrThrow({ where: { id: started.startTestGeneration.id } });
      row.run = { status: run.status, calls: run.calls, sandboxRuns: run.sandboxRuns, examples: run.examples, error: run.error };
      const tests = await prisma.testCase.findMany({ where: { issueId: issue.id } });
      row.verified = tests.length;
      row.evidence = tests.map(t => ({ testCode: t.testCode, validation: t.validation }));
      row.approval = (await query("query($i:String!){testCases(issueId:$i){id approvalEligible isApproved}}", user, { i: issue.id })).testCases;
      for (const check of row.approval.filter(check => check.approvalEligible)) {
        await query("mutation($id:ID!){updateTestCase(input:{id:$id,isApproved:true}){id isApproved}}", user, { id: check.id });
        row.approved++;
      }
      row.finish = run.status;
    } catch (error) { row.finish = "failed"; row.error = String(error); }
    finally {
      if (issue) row.audit = await prisma.aILog.findMany({ where: { issueId: issue.id }, select: { model: true, provider: true, promptTokens: true, cacheHitTokens: true, completionTokens: true, latencyMs: true, status: true, errorMessage: true } });
      row.elapsedMs = performance.now() - start;
      row.promptVersion = "testgen-v2-20261211";
      row.configuration = { analysisMaxTokens: 2500, initialAnalysisTimeoutMs: 45000, repairAnalysisTimeoutMs: 30000, jsonMode: true };
      row.promptSourceSha256 = createHash("sha256").update(new Uint8Array(await Bun.file("apps/web/src/graphql/modules/ai/ai.module.ts").arrayBuffer())).digest("hex");
      row.modelRouterSha256 = createHash("sha256").update(new Uint8Array(await Bun.file("packages/shared/src/ai/model-router.ts").arrayBuffer())).digest("hex");
      results.push(row);
      await Bun.write(output, JSON.stringify({ version: 2, samplePerSource: 1, results }, (_key, value) => typeof value === "string" ? scanAndMask(value).content : value, 2));
      console.log(JSON.stringify({ id: row.id, finish: row.finish, verified: row.verified ?? 0, files: row.ingestion?.files }));
      if (issue) await prisma.issue.delete({ where: { id: issue.id } });
      if (token) await prisma.token.delete({ where: { id: token.id } });
      if (user) { await prisma.attachment.deleteMany({ where: { uploaderId: user.id } }); await prisma.user.delete({ where: { id: user.id } }); }
      await rm(uploadDir, { recursive: true, force: true });
    }
  }
} finally { await prisma.$disconnect(); }

process.exit(0);
