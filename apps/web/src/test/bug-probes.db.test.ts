// @vitest-environment node
import { randomUUID } from "node:crypto";
import { prisma } from "@bloody-roar/database";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { beforeAll, expect, it } from "vitest";
import { execute, loadSchema } from "./graphql-execute";
import { releasedSourceSecurity } from "./helpers/source-security";

beforeAll(loadSchema, 60_000);
it.skipIf(!process.env.TEST_DATABASE_URL)("deduplicates calls, reads actual from the owner’s probe and rejects a stale measurement", async () => {
  assertTestDatabase(process.env.TEST_DATABASE_URL);
  const owner = await prisma.user.create({ data: { walletAddress: randomUUID() } });
  const token = await prisma.token.create({ data: { name: "probe", symbol: "P", address: randomUUID(), decimals: 6, chainId: 31337 } });
  const issue = await prisma.issue.create({ data: { title: "Fee", description: "wrong fee", category: "BUG_FIX", clientId: owner.id, bountyAmount: 1, tokenId: token.id } });
  const ctx = { user: owner, db: prisma };
  const call = { file: "fee.ts", export: "fee", args: ["100"] };
  try {
    await prisma.sourceSnapshot.create({ data: { ...releasedSourceSecurity, issueId: issue.id, framework: "VITEST", status: "READY", sha256: "a".repeat(64), storagePath: "fixture.zip", fileTree: [{ path: "fee.ts", size: 20 }], skeleton: { "fee.ts": "export function fee(x)" } } });
    const enqueue = () => execute("mutation($i:String!,$c:String!){enqueueBugProbes(issueId:$i,calls:$c){id status}}", ctx, { i: issue.id, c: JSON.stringify([call]) });
    const [one, two] = await Promise.all([enqueue(), enqueue()]);
    expect(one.errors).toBeUndefined();
    expect(two.data).toEqual(one.data);
    const probeId = (one.data!.enqueueBugProbes as {id:string}[])[0]!.id;
    const ex = { id: "EX-1", call, probeId, expected: "3", kind: "bug" };
    const confirm = (example = ex, user = owner) => execute("mutation($i:String!,$e:String!){confirmBugBriefV2(issueId:$i,description:\"Wrong fee on checkout\",examples:$e){errors briefHash}}", { user, db: prisma }, { i: issue.id, e: JSON.stringify([example]) });
    expect((await confirm()).errors).toBeDefined();
    await prisma.bugProbe.update({ where: { id: probeId }, data: { status: "DONE", actual: "2" } });
    expect((await confirm({ ...ex, ...{ actual: "999" } })).errors).toBeDefined();
    expect((await confirm(ex, { ...owner, id: randomUUID() })).errors?.[0]?.extensions?.code).toBe("FORBIDDEN");
    expect((await confirm()).errors).toBeUndefined();
    expect((await prisma.issue.findUniqueOrThrow({ where: { id: issue.id } })).brief).toMatchObject({ version: 2, examples: [{ actual: "2", actualSource: "probe" }] });
    await prisma.sourceSnapshot.update({ where: { issueId: issue.id }, data: { attempt: { increment: 1 } } });
    expect((await confirm()).errors).toBeDefined();
  } finally {
    await prisma.issue.delete({ where: { id: issue.id } });
    await prisma.user.delete({ where: { id: owner.id } });
    await prisma.token.delete({ where: { id: token.id } });
  }
});

it.skipIf(!process.env.TEST_DATABASE_URL)("polls probes without loading the file tree, the skeleton or the symbol index", async () => {
  assertTestDatabase(process.env.TEST_DATABASE_URL);
  const owner = await prisma.user.create({ data: { walletAddress: randomUUID() } });
  const token = await prisma.token.create({ data: { name: "poll", symbol: "Q", address: randomUUID(), decimals: 6, chainId: 31337 } });
  const issue = await prisma.issue.create({ data: { title: "Fee", description: "wrong fee", category: "BUG_FIX", clientId: owner.id, bountyAmount: 1, tokenId: token.id } });
  const loaded: string[][] = [];
  const db = prisma.$extends({ query: { issue: { async findUniqueOrThrow({ args, query }) {
    const row = await query(args) as { sourceSnapshot?: Record<string, unknown> | null };
    loaded.push(Object.keys(row.sourceSnapshot ?? {}));
    return row as never;
  } } } });
  try {
    await prisma.sourceSnapshot.create({ data: { ...releasedSourceSecurity, issueId: issue.id, framework: "VITEST", status: "READY", sha256: "a".repeat(64), storagePath: "fixture.zip", fileTree: [{ path: "fee.ts", size: 20 }], skeleton: { "fee.ts": "export function fee(x)" }, symbols: { fee: ["fee.ts"] }, context: "ctx" } });
    const call = { file: "fee.ts", export: "fee", args: ["100"] };
    const queued = await execute("mutation($i:String!,$c:String!){enqueueBugProbes(issueId:$i,calls:$c){id}}", { user: owner, db }, { i: issue.id, c: JSON.stringify([call]) });
    expect(queued.errors).toBeUndefined();
    const id = (queued.data!.enqueueBugProbes as { id: string }[])[0]!.id;
    loaded.length = 0;
    const polled = await execute("query($i:String!,$ids:[String!]!){bugProbes(issueId:$i,ids:$ids){id status}}", { user: owner, db }, { i: issue.id, ids: [id] });
    expect(polled.errors).toBeUndefined();
    expect(polled.data).toEqual({ bugProbes: [{ id, status: "QUEUED" }] });
    expect(loaded).toHaveLength(1);
    for (const column of ["fileTree", "skeleton", "symbols", "context"]) expect(loaded[0]).not.toContain(column);
    const eight = await execute("mutation($i:String!,$c:String!){enqueueBugProbes(issueId:$i,calls:$c){id}}", { user: owner, db }, { i: issue.id, c: JSON.stringify(Array.from({ length: 8 }, (_, n) => ({ ...call, args: [String(n)] }))) });
    expect(eight.errors).toBeUndefined();
    const ids = (eight.data!.enqueueBugProbes as { id: string }[]).map((p) => p.id);
    const all = await execute("query($i:String!,$ids:[String!]!){bugProbes(issueId:$i,ids:$ids){id}}", { user: owner, db }, { i: issue.id, ids });
    expect(all.errors).toBeUndefined();
    expect(all.data).toEqual({ bugProbes: ids.map((id) => ({ id })) });
  } finally {
    await prisma.issue.delete({ where: { id: issue.id } });
    await prisma.user.delete({ where: { id: owner.id } });
    await prisma.token.delete({ where: { id: token.id } });
  }
});

it.skipIf(!process.env.TEST_DATABASE_URL)("polls every probe that one analysis may enqueue", async () => {
  assertTestDatabase(process.env.TEST_DATABASE_URL);
  const owner = await prisma.user.create({ data: { walletAddress: randomUUID() } });
  const token = await prisma.token.create({ data: { name: "many", symbol: "M", address: randomUUID(), decimals: 6, chainId: 31337 } });
  const issue = await prisma.issue.create({ data: { title: "Fee", description: "wrong fee", category: "BUG_FIX", clientId: owner.id, bountyAmount: 1, tokenId: token.id } });
  const ctx = { user: owner, db: prisma };
  try {
    await prisma.sourceSnapshot.create({ data: { ...releasedSourceSecurity, issueId: issue.id, framework: "VITEST", status: "READY", sha256: "a".repeat(64), storagePath: "fixture.zip", fileTree: [{ path: "fee.ts", size: 20 }], skeleton: { "fee.ts": "export function fee(x)" } } });
    const calls = Array.from({ length: 8 }, (_, i) => ({ file: "fee.ts", export: "fee", args: [String(i)] }));
    const queued = await execute("mutation($i:String!,$c:String!){enqueueBugProbes(issueId:$i,calls:$c){id}}", ctx, { i: issue.id, c: JSON.stringify(calls) });
    expect(queued.errors).toBeUndefined();
    const ids = (queued.data!.enqueueBugProbes as { id: string }[]).map((probe) => probe.id);
    expect(ids).toHaveLength(8);
    const polled = await execute("query($i:String!,$ids:[String!]!){bugProbes(issueId:$i,ids:$ids){id}}", ctx, { i: issue.id, ids });
    expect(polled.errors).toBeUndefined();
    expect((polled.data!.bugProbes as { id: string }[]).map((probe) => probe.id)).toEqual(ids);
  } finally {
    await prisma.issue.delete({ where: { id: issue.id } });
    await prisma.user.delete({ where: { id: owner.id } });
    await prisma.token.delete({ where: { id: token.id } });
  }
});
