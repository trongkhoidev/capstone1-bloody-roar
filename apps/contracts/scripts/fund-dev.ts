import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ethers, network } from "hardhat";

async function main() {
  const to = process.env.DEV_ADDRESS;
  if (!to || !ethers.isAddress(to)) throw new Error("DEV_ADDRESS must be a valid address");
  if (network.config.chainId !== 31337) throw new Error("fund-dev only runs against the local Hardhat chain");

  const { token } = JSON.parse(await readFile(join(__dirname, "../deployments/localhost.json"), "utf8")) as { token: string };
  if ((await ethers.provider.getCode(token)) === "0x") throw new Error("MockUSDC is not on this chain; redeploy first (the chain was probably restarted)");

  const [funder] = await ethers.getSigners();
  await (await funder!.sendTransaction({ to, value: ethers.parseEther("10") })).wait();
  const usdc = await ethers.getContractAt("MockUSDC", token);
  await (await usdc.mint(to, 10_000n * 10n ** 6n)).wait();
  console.log(`Funded ${to}: 10 ETH and 10,000 MockUSDC`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
