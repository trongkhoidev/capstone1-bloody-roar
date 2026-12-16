import { beforeAll, expect, test } from "bun:test";
import { decodeFunctionResult, encodeFunctionData } from "@bloody-roar/shared";
import { ESCROW_ABI, type Hex } from "@bloody-roar/shared/escrow";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { rpc } from "./harness/chain";
import { fixture } from "./harness/fixture";
import { fund } from "./harness/funding";
import { claimFunds, feeUser, tokenBalance } from "./harness/payout";
import { waitFor } from "./harness/waitFor";
import { releaseFunds, submitWork } from "./harness/work";

beforeAll(() => assertTestDatabase(process.env.TEST_DATABASE_URL));

const escrow = () => process.env.ESCROW_ADDRESS as Hex;
async function onchainClaimable(wallet: string) {
  const data = encodeFunctionData({ abi: ESCROW_ABI, functionName: "claimable", args: [wallet as Hex] });
  return decodeFunctionResult({ abi: ESCROW_ABI, functionName: "claimable", data: await rpc<Hex>("eth_call", [{ to: escrow(), data }, "latest"]) }) as bigint;
}

test("E47: the money path from funding to release makes no AI call", async () => {
  const f = await fixture();
  const before = await f.prisma.aILog.count({ where: { issueId: f.issueId } });
  await fund(f);
  await submitWork(f, "Delivery without any AI dependency");
  await releaseFunds(f);
  await claimFunds(f, f.developer);
  expect((await f.prisma.issue.findUniqueOrThrow({ where: { id: f.issueId } })).status).toBe("COMPLETED");
  expect(await f.prisma.aILog.count({ where: { issueId: f.issueId } })).toBe(before);
}, 240_000);

test("E47: the developer withdraws straight from the contract without the web or worker", async () => {
  const f = await fixture();
  const fee = await feeUser(f);
  for (const user of [f.developer, fee]) if ((await onchainClaimable(user.walletAddress)) > 0n) await claimFunds(f, user);
  await fund(f);
  await submitWork(f, "Delivery claimed without the platform");
  await releaseFunds(f);
  expect(await onchainClaimable(f.developer.walletAddress)).toBe(100_000_000n);
  expect(await onchainClaimable(fee.walletAddress)).toBe(10_000_000n);

  const before = await tokenBalance(f, f.developer.walletAddress);
  const hash = await rpc<Hex>("eth_sendTransaction", [{ from: f.accounts[3], to: escrow(), data: encodeFunctionData({ abi: ESCROW_ABI, functionName: "claim", args: [f.developer.walletAddress as Hex] }), gas: "0x200000" }]);
  const receipt = await waitFor(() => rpc<{ status: string } | null>("eth_getTransactionReceipt", [hash]));
  expect(receipt.status).toBe("0x1");
  expect(await tokenBalance(f, f.developer.walletAddress) - before).toBe(100_000_000n);
  expect(await onchainClaimable(f.developer.walletAddress)).toBe(0n);
}, 240_000);
