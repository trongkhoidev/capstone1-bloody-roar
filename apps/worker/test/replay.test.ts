import { describe } from "bun:test";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { beforeAll } from "bun:test";
import { afterAll, expect, test } from "bun:test";
import { prisma, PrismaClient } from "@bloody-roar/database";
import { loadCheckpoint, checkpointKey } from "../src/indexer/checkpoint";
import { requestReplay } from "../src/indexer/replay";
import { cleanupChain, testConfig } from "./helpers";

describe.skipIf(!process.env.TEST_DATABASE_URL)("database", () => {

beforeAll(() => assertTestDatabase(process.env.TEST_DATABASE_URL));

const config = testConfig(); // escrowDeployBlock 100n
const fresh = Array.from({ length: 10 }, () => testConfig());
const clients = Array.from({ length: 4 }, () => new PrismaClient());

afterAll(async () => {
  await cleanupChain(prisma, config);
  for (const chain of fresh) await cleanupChain(prisma, chain);
  await Promise.all([prisma, ...clients].map((client) => client.$disconnect()));
});

test("replay moves the cursor to fromBlock - 1 and flags the request", async () => {
  await loadCheckpoint(prisma, config);
  await prisma.projectionCheckpoint.update({
    where: checkpointKey(config),
    data: { lastScannedBlock: 500n, lastCanonicalBlockHash: "0xh500" },
  });

  await requestReplay(prisma, config, 150n);

  expect(await loadCheckpoint(prisma, config)).toMatchObject({
    lastScannedBlock: 149n,
    lastCanonicalBlockHash: "",
    replayStatus: "REPLAY_REQUESTED",
  });
});

test("concurrent first loads create one checkpoint without a unique violation", async () => {
  for (const chain of fresh) {
    const loaded = await Promise.all(clients.flatMap((client) => [loadCheckpoint(client, chain), loadCheckpoint(client, chain)]));
    expect(new Set(loaded.map((row) => row.lastScannedBlock))).toEqual(new Set([99n]));
    expect(await prisma.projectionCheckpoint.count({ where: checkpointKey(chain).chainId_contractAddress })).toBe(1);
  }
});

test("replay before the escrow deploy block is refused", async () => {
  await expect(requestReplay(prisma, config, 99n)).rejects.toThrow(/before the escrow deploy block/);
});

});
