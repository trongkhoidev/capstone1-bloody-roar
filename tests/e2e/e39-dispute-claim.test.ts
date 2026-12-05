import { beforeAll, expect, test } from "bun:test";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { advanceTime, restoreChain, snapshotChain } from "./harness/chain";
import { arbiterPost, createEvidence, draftRuling, raiseDispute, submitCounterpartyEvidence, waitForPhase } from "./harness/dispute";
import { fixture } from "./harness/fixture";
import { fund, prepareAndSend } from "./harness/funding";
import { claimable, claimFunds, tokenBalance } from "./harness/payout";
import { submitWork } from "./harness/work";
import { waitFor } from "./harness/waitFor";

beforeAll(() => assertTestDatabase(process.env.TEST_DATABASE_URL));

test("E39: after a 30/70 ruling both parties withdraw exactly their share to their wallets", async () => {
  const f = await fixture();
  const snapshot = await snapshotChain();
  try {
    await fund(f);
    await submitWork(f, "Delivered work the client disputes");
    const evidence = await createEvidence(f, f.client, "Two of the three acceptance criteria fail.");
    await raiseDispute(f, f.client, evidence.id);
    await waitFor(async () => (await f.prisma.notification.count({ where: { type: "DISPUTE_RAISED", userId: f.developer.id, data: { path: ["issueId"], equals: f.issueId } } })) === 1);
    const counter = await createEvidence(f, f.developer, "All criteria pass on the delivered commit.");
    await submitCounterpartyEvidence(f, f.developer, counter.id);
    await waitFor(async () => (await f.prisma.notification.count({ where: { userId: f.client.id, type: "EVIDENCE_SUBMITTED", data: { path: ["issueId"], equals: f.issueId } } })) === 1);
    await advanceTime(72 * 3600);
    const draft = await draftRuling(f, "INITIAL", 3000);
    await arbiterPost(f, draft.safeTransactionJson);
    await waitForPhase(f, "INITIAL_RULING");
    await advanceTime(7 * 86400);

    const owed = { client: await claimable(f.prisma, f.client.walletAddress), developer: await claimable(f.prisma, f.developer.walletAddress), fee: await claimable(f.prisma, f.feeRecipient) };
    await prepareAndSend(f, f.outsider, "prepareFinalizeRuling");
    await waitFor(async () => (await f.prisma.dispute.findUniqueOrThrow({ where: { issueId: f.issueId } })).status === "RESOLVED");
    const clientShare = await claimable(f.prisma, f.client.walletAddress), developerShare = await claimable(f.prisma, f.developer.walletAddress);
    expect(clientShare - owed.client).toBe(33_000_000n);
    expect(developerShare - owed.developer).toBe(70_000_000n);
    expect((await claimable(f.prisma, f.feeRecipient)) - owed.fee).toBe(7_000_000n);

    const wallets = { client: await tokenBalance(f, f.client.walletAddress), developer: await tokenBalance(f, f.developer.walletAddress) };
    await claimFunds(f, f.client);
    await claimFunds(f, f.developer);
    expect((await tokenBalance(f, f.client.walletAddress)) - wallets.client).toBe(clientShare);
    expect((await tokenBalance(f, f.developer.walletAddress)) - wallets.developer).toBe(developerShare);
    expect(await claimable(f.prisma, f.client.walletAddress)).toBe(0n);
    expect(await claimable(f.prisma, f.developer.walletAddress)).toBe(0n);
    expect((await f.prisma.issue.findUniqueOrThrow({ where: { id: f.issueId } })).status).toBe("COMPLETED");
  } finally {
    await restoreChain(snapshot, f);
  }
}, 300_000);
