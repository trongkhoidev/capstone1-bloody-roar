import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { fixture } from "./fixture";
import { walletOf } from "./funding";
import { gqlAs } from "./gql";
import { waitFor } from "./waitFor";
import { login } from "./wallet";

type Fixture = Awaited<ReturnType<typeof fixture>>;
export type Check = { name: string; failsOnBase: boolean; code: (id: string) => string };
export type SourceSpec = { files: Record<string, string>; testFilePath: (name: string) => string; checks: Check[]; loose: string; patch: string };

const BASE = "http://localhost:4012";

export async function upload(cookie: string, purpose: "SOURCE" | "DELIVERY", issueId: string, fileName: string, fileType: string, content: Uint8Array) {
  const start = await fetch(`${BASE}/api/uploads`, { method: "POST", headers: { "content-type": "application/json", cookie }, body: JSON.stringify({ fileName, fileType, fileSize: content.byteLength, purpose, issueId }) });
  if (start.status !== 200) throw new Error(`Upload start ${start.status}: ${await start.text()}`);
  const { attachmentId, uploadUrl } = await start.json() as { attachmentId: string; uploadUrl: string };
  const sent = await fetch(uploadUrl, { method: "PUT", headers: { "content-type": fileType, cookie }, body: content });
  if (sent.status !== 200) throw new Error(`Upload ${sent.status}`);
  const done = await fetch(`${BASE}/api/uploads/complete`, { method: "POST", headers: { "content-type": "application/json", cookie }, body: JSON.stringify({ attachmentId }) });
  if (done.status !== 200) throw new Error(`Upload complete ${done.status}: ${await done.text()}`);
  return attachmentId;
}

export async function zip(files: Record<string, string>) {
  const dir = await mkdtemp(path.join(tmpdir(), "br-source-"));
  const file = path.join(dir, "source.zip");
  const made = Bun.spawnSync(["python3", "-c", 'import json,zipfile,sys; z=zipfile.ZipFile(sys.argv[1],"w"); [z.writestr(k,v) for k,v in json.loads(sys.argv[2]).items()]; z.close()', file, JSON.stringify(files)]);
  if (made.exitCode !== 0) throw new Error(made.stderr.toString());
  const bytes = new Uint8Array(await Bun.file(file).arrayBuffer());
  await rm(dir, { recursive: true, force: true });
  return bytes;
}

export async function ok(user: Fixture["client"], query: string, variables: Record<string, unknown>) {
  const result = await gqlAs(user, query, variables);
  if (result.errors?.length) throw new Error(`${result.errors[0]!.extensions?.code}: ${result.errors[0]!.message}`);
  return result.data!;
}

export const idle = (f: Fixture) => waitFor(async () => !await f.prisma.testRun.findFirst({ where: { issueId: f.issueId, status: { in: ["QUEUED", "RUNNING"] } } }), 300_000);

export async function strictIssue(f: Fixture, spec: SourceSpec) {
  await ok(f.client, `mutation($id: ID!) { deleteTestCase(id: $id) }`, { id: f.criterionId });
  const cookie = (await login(walletOf(f, f.client))).cookie;
  const sourceId = await upload(cookie, "SOURCE", f.issueId, "source.zip", "application/zip", await zip(spec.files));
  await ok(f.client, `mutation($id: ID!, $file: ID!) { setIssueSource(issueId: $id, attachmentId: $file) { status } }`, { id: f.issueId, file: sourceId });
  const snapshot = await waitFor(async () => {
    const s = await f.prisma.sourceSnapshot.findUnique({ where: { issueId: f.issueId } });
    if (s?.status === "FAILED") throw new Error(`Source snapshot failed: ${s.error}`);
    return s?.status === "READY" && s;
  }, 180_000);
  const update = `mutation($input: UpdateTestCaseInput!) { updateTestCase(input: $input) { id } }`;
  const ids: string[] = [];
  for (const check of spec.checks) {
    await idle(f);
    const { createTestCase } = await ok(f.client, `mutation($input: CreateTestCaseInput!) { createTestCase(input: $input) { id } }`, { input: { issueId: f.issueId, title: `Check ${check.name}`, description: "Verify the fixed behaviour.", given: "the source", when: "the check runs", then: "the result is exact" } }) as { createTestCase: { id: string } };
    await ok(f.client, update, { input: { id: createTestCase.id, testCode: check.code(createTestCase.id), testFilePath: spec.testFilePath(check.name), expectBaseFail: check.failsOnBase } });
    ids.push(createTestCase.id);
  }
  await idle(f);
  const verified = await f.prisma.testCase.findMany({ where: { id: { in: ids } } });
  const approve = async () => { for (const id of ids) await ok(f.client, update, { input: { id, isApproved: true } }); };
  return { snapshot, ids, verified, approve, update };
}

const vitestCheck = (expression: string, expected: string) => (id: string) => `import { test } from "vitest";\nimport { brExpect } from "/br-reporters/br_expect.mjs";\nimport { sum } from "../sum";\ntest("[TC:${id}] sum", () => brExpect(${expression}, ${expected}));\n`;
export const vitestSum: SourceSpec = {
  files: { "package.json": JSON.stringify({ type: "module", devDependencies: { vitest: "2.1.9" } }), "sum.ts": "export const sum = (a: number, b: number) => a - b;\n" },
  testFilePath: (name: string) => `__bloodyroar__/${name}.test.ts`,
  checks: [{ name: "bug", failsOnBase: true, code: vitestCheck("sum(2, 3)", "5") }, { name: "zero", failsOnBase: false, code: vitestCheck("sum(0, 0)", "0") }],
  loose: `import { test, expect } from "vitest";\nimport { sum } from "../sum";\ntest("loose", () => expect(sum(2, 3)).toEqual(5));\n`,
  patch: "diff --git a/sum.ts b/sum.ts\n--- a/sum.ts\n+++ b/sum.ts\n@@ -1 +1 @@\n-export const sum = (a: number, b: number) => a - b;\n+export const sum = (a: number, b: number) => a + b;\n",
};
const pytestCheck = (expression: string, expected: string) => (id: string) => `import pytest\nfrom br_expect import br_expect\nfrom calc import total\n@pytest.mark.parametrize("case", [0], ids=["[TC:${id}]"])\ndef test_total(case):\n    br_expect(${expression}, ${expected})\n`;
export const pytestTotal: SourceSpec = {
  files: { "requirements.txt": "pytest==8.3.5\n", "calc.py": "def total(a, b):\n    return a - b\n" },
  testFilePath: (name: string) => `__bloodyroar__/test_${name}.py`,
  checks: [{ name: "bug", failsOnBase: true, code: pytestCheck("total(2, 3)", "5") }, { name: "zero", failsOnBase: false, code: pytestCheck("total(0, 0)", "0") }],
  loose: "from calc import total\ndef test_loose():\n    assert total(2, 3) == 5\n",
  patch: "diff --git a/calc.py b/calc.py\n--- a/calc.py\n+++ b/calc.py\n@@ -1,2 +1,2 @@\n def total(a, b):\n-    return a - b\n+    return a + b\n",
};
