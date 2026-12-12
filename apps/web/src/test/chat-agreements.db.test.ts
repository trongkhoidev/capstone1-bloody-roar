// @vitest-environment node
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { prisma, ensureWorkConversation, postSystemMessage } from "@bloody-roar/database";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { execute, loadSchema } from "./graphql-execute";

const address = () => `0x${randomBytes(20).toString("hex")}`;
const PROPOSE = `mutation($id: ID!) { proposeAgreement(messageId: $id) { id agreementProposedById agreementProposedAt agreementConfirmedById agreementConfirmedAt } }`;
const CONFIRM = `mutation($id: ID!) { confirmAgreement(messageId: $id) { id agreementConfirmedById agreementConfirmedAt } }`;
const WITHDRAW = `mutation($id: ID!) { withdrawAgreement(messageId: $id) { id agreementProposedById agreementProposedAt } }`;

describe.skipIf(!process.env.TEST_DATABASE_URL)("chat agreements (US-173)", () => {
  let client: Awaited<ReturnType<typeof prisma.user.create>>, developer: typeof client, outsider: typeof client, admin: typeof client, banned: typeof client;
  let issue: Awaited<ReturnType<typeof prisma.issue.create>>;
  let tokenId = "", conversationId = "";

  beforeAll(async () => {
    assertTestDatabase(process.env.TEST_DATABASE_URL);
    await loadSchema();
    client = await prisma.user.create({ data: { walletAddress: address(), role: "CLIENT" } });
    developer = await prisma.user.create({ data: { walletAddress: address(), role: "DEVELOPER" } });
    outsider = await prisma.user.create({ data: { walletAddress: address(), role: "DEVELOPER" } });
    admin = await prisma.user.create({ data: { walletAddress: address(), role: "ADMIN" } });
    banned = await prisma.user.create({ data: { walletAddress: address(), role: "DEVELOPER", isBanned: true } });
    tokenId = (await prisma.token.create({ data: { symbol: "CAG", name: "Agreement token", address: address(), decimals: 6, chainId: 31337 } })).id;
    issue = await prisma.issue.create({ data: { title: "Agreements", description: "Agreement test fixture", category: "BUG_FIX", clientId: client.id, developerId: developer.id, status: "IN_PROGRESS", tokenId, bountyAmount: "100" } });
    conversationId = (await prisma.$transaction((tx) => ensureWorkConversation(tx, issue))).id;
  }, 60_000);

  beforeEach(async () => { await prisma.issue.update({ where: { id: issue.id }, data: { status: "IN_PROGRESS", developerId: developer.id } }); });

  afterAll(async () => {
    const ids = [client?.id, developer?.id, outsider?.id, admin?.id, banned?.id].filter(Boolean);
    await prisma.notification.deleteMany({ where: { userId: { in: ids } } });
    if (issue) await prisma.issue.deleteMany({ where: { id: issue.id } });
    if (tokenId) await prisma.token.deleteMany({ where: { id: tokenId } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    await prisma.$disconnect();
  });

  const message = async (sender = developer, content = "Deadline moves to Friday") =>
    (await prisma.message.create({ data: { conversationId, issueId: issue.id, senderId: sender.id, content } })).id;
  const run = (query: string, user: typeof client, id: string) => execute(query, { user, db: prisma }, { id });
  const code = (result: Awaited<ReturnType<typeof run>>) => result.errors?.[0]?.extensions?.code;

  it("lets the client or the developer propose, and the other side confirm", async () => {
    for (const [proposer, confirmer] of [[client, developer], [developer, client]] as const) {
      const id = await message(proposer);
      const proposed = await run(PROPOSE, proposer, id);
      expect(proposed.errors).toBeUndefined();
      expect(proposed.data?.proposeAgreement).toMatchObject({ agreementProposedById: proposer.id, agreementConfirmedAt: null });
      const confirmed = await run(CONFIRM, confirmer, id);
      expect(confirmed.errors).toBeUndefined();
      expect(confirmed.data?.confirmAgreement).toMatchObject({ agreementConfirmedById: confirmer.id });
      expect((confirmed.data?.confirmAgreement as { agreementConfirmedAt: string }).agreementConfirmedAt).toBeTruthy();
    }
  });

  it("refuses outsiders, admins and banned users", async () => {
    const id = await message();
    for (const user of [outsider, admin, banned]) expect(code(await run(PROPOSE, user, id))).toMatch(/FORBIDDEN|UNAUTHORIZED/);
    await run(PROPOSE, developer, id);
    for (const user of [outsider, admin, banned]) expect(code(await run(CONFIRM, user, id))).toMatch(/FORBIDDEN|UNAUTHORIZED/);
    expect(await prisma.message.findUniqueOrThrow({ where: { id } })).toMatchObject({ agreementConfirmedAt: null });
  });

  it.each([
    ["OPEN", false],
    ["AWAITING_FUNDING", true],
    ["IN_PROGRESS", true],
    ["DISPUTED", false],
    ["COMPLETED", false],
  ] as const)("allows a proposal while the bounty is %s: %s", async (status, allowed) => {
    const id = await message();
    await prisma.issue.update({ where: { id: issue.id }, data: { status } });
    const result = await run(PROPOSE, developer, id);
    if (allowed) expect(result.errors).toBeUndefined();
    else expect(code(result)).toMatch(/FORBIDDEN|INVALID_STATE/);
  });

  it("does not let the proposer confirm their own agreement", async () => {
    const id = await message();
    await run(PROPOSE, developer, id);
    expect(code(await run(CONFIRM, developer, id))).toBe("FORBIDDEN");
    expect(await prisma.message.findUniqueOrThrow({ where: { id } })).toMatchObject({ agreementConfirmedAt: null });
  });

  it("refuses a confirmation once a dispute is open", async () => {
    const id = await message();
    await run(PROPOSE, developer, id);
    await prisma.issue.update({ where: { id: issue.id }, data: { status: "DISPUTED" } });
    expect(code(await run(CONFIRM, client, id))).toMatch(/FORBIDDEN|INVALID_STATE/);
  });

  it("refuses SYSTEM, deleted and already proposed messages", async () => {
    await prisma.$transaction((tx) => postSystemMessage(tx, issue, client.id, "Escrow funded", "agreement-funded:sys"));
    const system = (await prisma.message.findFirstOrThrow({ where: { conversationId, clientMessageId: "agreement-funded:sys" } })).id;
    expect(code(await run(PROPOSE, client, system))).toBe("FORBIDDEN");
    const deleted = await message();
    await prisma.message.update({ where: { id: deleted }, data: { isDeleted: true, content: "" } });
    expect(code(await run(PROPOSE, client, deleted))).toBe("NOT_FOUND");
    const twice = await message();
    await run(PROPOSE, developer, twice);
    expect(code(await run(PROPOSE, client, twice))).toBe("INVALID_STATE");
  });

  it("lets only the proposer withdraw, and only before confirmation", async () => {
    const id = await message();
    await run(PROPOSE, developer, id);
    expect(code(await run(WITHDRAW, client, id))).toBe("FORBIDDEN");
    const withdrawn = await run(WITHDRAW, developer, id);
    expect(withdrawn.data?.withdrawAgreement).toMatchObject({ agreementProposedById: null, agreementProposedAt: null });
    await run(PROPOSE, developer, id);
    await run(CONFIRM, client, id);
    expect(code(await run(WITHDRAW, developer, id))).toBe("INVALID_STATE");
  });

  it("locks a confirmed agreement against edit and delete", async () => {
    const id = await message();
    await run(PROPOSE, client, id);
    await run(CONFIRM, developer, id);
    const edit = await execute(`mutation($id: ID!) { editMessage(id: $id, content: "Deadline moves to Monday") { id } }`, { user: developer, db: prisma }, { id });
    const remove = await execute(`mutation($id: ID!) { deleteMessage(id: $id) }`, { user: developer, db: prisma }, { id });
    expect([code(edit), code(remove)]).toEqual(["INVALID_STATE", "INVALID_STATE"]);
    expect(await prisma.message.findUniqueOrThrow({ where: { id } })).toMatchObject({ content: "Deadline moves to Friday", isDeleted: false });
  });

  it("shows only confirmed agreements, with both sides, to the admin on the dispute", async () => {
    await prisma.message.updateMany({ where: { conversationId }, data: { agreementProposedById: null, agreementProposedAt: null, agreementConfirmedById: null, agreementConfirmedAt: null } });
    const confirmed = await message(developer, "Login page is out of scope");
    const pending = await message(client, "Ship by Monday");
    await run(PROPOSE, developer, confirmed);
    await run(CONFIRM, client, confirmed);
    await run(PROPOSE, client, pending);
    await prisma.issue.update({ where: { id: issue.id }, data: { status: "DISPUTED" } });
    await prisma.dispute.create({ data: { issueId: issue.id, raisedById: client.id, reason: "Scope fight" } });
    const result = await execute(`query { adminDisputes { issueId agreements { messageId content proposedBy confirmedBy confirmedAt } } }`, { user: admin, db: prisma });
    const dispute = (result.data?.adminDisputes as Array<{ issueId: string; agreements: unknown[] }>).find((d) => d.issueId === issue.id);
    expect(dispute?.agreements).toEqual([expect.objectContaining({ messageId: confirmed, content: "Login page is out of scope", proposedBy: "Developer", confirmedBy: "Client" })]);
    await prisma.dispute.deleteMany({ where: { issueId: issue.id } });
  });

  it("drops a pending proposal when the message is edited", async () => {
    const id = await message();
    await run(PROPOSE, client, id);
    await execute(`mutation($id: ID!) { editMessage(id: $id, content: "Deadline moves to Monday") { id } }`, { user: developer, db: prisma }, { id });
    expect(await prisma.message.findUniqueOrThrow({ where: { id } })).toMatchObject({ content: "Deadline moves to Monday", agreementProposedById: null, agreementProposedAt: null });
  });
});
