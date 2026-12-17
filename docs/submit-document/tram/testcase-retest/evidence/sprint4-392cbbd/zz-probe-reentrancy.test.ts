import { expect } from "chai";
import { ethers } from "hardhat";
import { time } from "@nomicfoundation/hardhat-network-helpers";

const DAY = 86400;
const USDC = (v: number) => ethers.parseUnits(String(v), 6);
const hash = (v: string) => ethers.keccak256(ethers.toUtf8Bytes(v));
const out: Record<string, unknown> = {};

describe("PROBE Sprint-4 CSG retest", () => {
  it("runs the CSG probes", async () => {
    const [owner, arbiter, fee, client, developer, outsider] = await ethers.getSigners();
    const token: any = await (await ethers.getContractFactory("ProbeReentrantToken")).deploy();
    const escrow: any = await (await ethers.getContractFactory("BloodyRoarEscrow")).deploy(await token.getAddress(), owner.address, arbiter.address, fee.address);
    const ea = await escrow.getAddress();
    const reentrancySel = escrow.interface.getError("ReentrancyGuardReentrantCall")!.selector;
    await token.mint(client.address, USDC(10_000));
    await token.connect(client).approve(ea, ethers.MaxUint256);
    const deposit = async (id: string) => escrow.connect(client).deposit(id, developer.address, USDC(100), BigInt(await time.latest()) + BigInt(DAY), hash(`terms:${id}`));
    const transfers = (rcpt: any) => rcpt.logs.filter((l: any) => l.address === token.target && l.topics[0] === ethers.id("Transfer(address,address,uint256)")).length;

    await token.arm(ea, developer.address);
    await deposit("csg001");
    out.CSG001_depositReentry = { attempts: Number(await token.attempts()), innerRevertSelector: (await token.lastRevert()).slice(0, 10), expected: reentrancySel };
    await escrow.connect(developer).submitWork("csg001", hash("d1"));
    const rel = await (await escrow.connect(client).releaseFunds("csg001", hash("d1"))).wait();
    out.CSG001_releaseTransfers = transfers(rel);

    const before = await token.balanceOf(developer.address);
    const owed = await escrow.claimable(developer.address);
    await token.arm(ea, developer.address);
    await escrow.connect(developer).claim(developer.address);
    out.CSG002_claim = { attempts: Number(await token.attempts()), innerRevertSelector: (await token.lastRevert()).slice(0, 10), received: (await token.balanceOf(developer.address) - before).toString(), owed: owed.toString(), claimableAfter: (await escrow.claimable(developer.address)).toString() };

    await deposit("csg008");
    await escrow.connect(developer).submitWork("csg008", hash("d8"));
    await escrow.connect(client).proposeSettlement("csg008", 4000);
    const acc = await (await escrow.connect(developer).acceptSettlement("csg008")).wait();
    out.CSG008_acceptTransfers = transfers(acc);

    await escrow.connect(owner).pause();
    out.CSG003_pausedDeposit = await deposit("paused").then(() => "ok", (e: any) => e.message.includes("EnforcedPause") ? "EnforcedPause" : e.message.slice(0, 80));
    out.CSG009_outsiderUnpause = await escrow.connect(outsider).unpause().then(() => "ok", (e: any) => e.message.includes("OwnableUnauthorizedAccount") ? "OwnableUnauthorizedAccount" : e.message.slice(0, 80));
    await escrow.connect(owner).unpause();
    out.CSG009_ownerUnpauseThenDeposit = await deposit("unpaused").then(() => "ok", (e: any) => e.message.slice(0, 80));

    const F = await ethers.getContractFactory("BloodyRoarEscrow");
    const tryDeploy = (args: string[]) => F.deploy(...(args as [string, string, string, string])).then(() => "deployed", (e: any) => (e.message.match(/InvalidAddress|RoleCollision/) ?? [e.message.slice(0, 60)])[0]);
    out.CSG007 = { token0: await tryDeploy([ethers.ZeroAddress, owner.address, arbiter.address, fee.address]), owner0: await tryDeploy([await token.getAddress(), ethers.ZeroAddress, arbiter.address, fee.address]), fee0: await tryDeploy([await token.getAddress(), owner.address, arbiter.address, ethers.ZeroAddress]), collision: await tryDeploy([await token.getAddress(), owner.address, owner.address, fee.address]) };
    out.CSG007_depositZeroWorker = await escrow.connect(client).deposit("zero", ethers.ZeroAddress, USDC(1), BigInt(await time.latest()) + BigInt(DAY), hash("t")).then(() => "ok", (e: any) => (e.message.match(/InvalidAddress|\w+\(\)/) ?? [e.message.slice(0, 60)])[0]);

    console.log("PROBE_RESULT " + JSON.stringify(out));
    expect(true).to.equal(true);
  });
});
