import { describe } from "bun:test";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { prisma, PrismaClient } from "@bloody-roar/database";
import { reconcileProjections } from "../src/reconciler/projections";
import { loadCheckpoint, checkpointKey } from "../src/indexer/checkpoint";
import { cleanupChain, fakeRpc, newChain, testConfig } from "./helpers";

describe.skipIf(!process.env.TEST_DATABASE_URL)("database", () => {

const config = testConfig();
const contended = testConfig();
const other = new PrismaClient();
beforeAll(() => assertTestDatabase(process.env.TEST_DATABASE_URL));
afterAll(async () => {
  await cleanupChain(prisma, config);
  await cleanupChain(prisma, contended);
  await Promise.all([prisma.$disconnect(), other.$disconnect()]);
});

test("skips comparison while the indexer is behind the selected head", async () => {
  const chain = newChain();
  chain.safe = 100n;
  chain.blockHash.set(100n, "0xabc100");
  expect(await reconcileProjections({ db: prisma, rpc: fakeRpc(chain), config, now: () => new Date() })).toBeNull();
  expect(await prisma.reconciliationFinding.count({ where: { kind: { startsWith: `chain:${config.chainId}:${config.escrowAddress}:` } } })).toBe(0);
});

test("finishes when the indexer updates the checkpoint while reconciliation waits for its lock", async () => {
  const chain = newChain();
  chain.safe = 200n;
  chain.blockHash.set(200n, "0xabc200");
  await loadCheckpoint(prisma, contended);
  await prisma.projectionCheckpoint.update({ where: checkpointKey(contended), data: { lastScannedBlock: 200n, lastCanonicalBlockHash: "0xabc200" } });
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  let indexer: Promise<void> = Promise.resolve();
  const base = fakeRpc(chain);
  const rpc = { ...base, async call<T>(method: string, params: unknown[]): Promise<T> {
    if (method !== "eth_call") return base.call<T>(method, params);
    await new Promise<void>((locked) => {
      indexer = other.$transaction(async (tx) => {
        await tx.projectionCheckpoint.update({ where: checkpointKey(contended), data: { lastSafeBlock: 200n } });
        locked();
        await held;
      });
    });
    setTimeout(release, 500);
    return `0x${"1".padStart(64, "0")}` as T;
  } };
  expect(await reconcileProjections({ db: prisma, rpc, config: contended, now: () => new Date() })).toBe(0);
  await indexer;
});

});
