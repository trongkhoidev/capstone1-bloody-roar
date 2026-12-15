// @vitest-environment node
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { prisma, ensureWorkConversation, postSystemMessage } from "@bloody-roar/database";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { execute, loadSchema } from "./graphql-execute";

const address = () => `0x${randomBytes(20).toString("hex")}`;
const PIN = `mutation($id: ID!) { pinMessage(messageId: $id) { id pinnedById pinnedAt } }`;
const UNPIN = `mutation($id: ID!) { unpinMessage(messageId: $id) { id pinnedById pinnedAt } }`;

describe.skipIf(!process.env.TEST_DATABASE_URL)("pinned chat messages (US-173)", () => {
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
    tokenId = (await prisma.token.create({ data: { symbol: "CPN", name: "Pin token", address: address(), decimals: 6, chainId: 31337 } })).id;
    issue = await prisma.issue.create({ data: { title: "Pins", description: "Pinned message fixture", category: "BUG_FIX", clientId: client.id, developerId: developer.id, status: "IN_PROGRESS", tokenId, bountyAmount: "100" } });
    conversationId = (await prisma.$transaction((tx) => ensureWorkConversation(tx, issue))).id;
  }, 60_000);

  beforeEach(async () => { await prisma.issue.update({ where: { id: issue.id }, data: { status: "IN_PROGRESS" } }); });

  afterAll(async () => {
    const ids = [client?.id, developer?.id, outsider?.id, admin?.id, banned?.id].filter(Boolean);
    await prisma.notification.deleteMany({ where: { userId: { in: ids } } });
    if (issue) await prisma.issue.deleteMany({ where: { id: issue.id } });
    if (tokenId) await prisma.token.deleteMany({ where: { id: tokenId } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    await prisma.$disconnect();
  });

  const message = async (content = "Deadline moves to Friday") =>
    (await prisma.message.create({ data: { conversationId, issueId: issue.id, senderId: developer.id, content } })).id;
  const run = (query: string, user: typeof client, id: string) => execute(query, { user, db: prisma }, { id });
  const code = (result: Awaited<ReturnType<typeof run>>) => result.errors?.[0]?.extensions?.code;

  it("lets either side pin and unpin any message in the room", async () => {
    const id = await message();
    const pinned = await run(PIN, client, id);
    expect(pinned.errors).toBeUndefined();
    expect(pinned.data?.pinMessage).toMatchObject({ pinnedById: client.id });
    expect((pinned.data?.pinMessage as { pinnedAt: string }).pinnedAt).toBeTruthy();
    const unpinned = await run(UNPIN, developer, id);
    expect(unpinned.data?.unpinMessage).toMatchObject({ pinnedById: null, pinnedAt: null });
  });

  it("refuses outsiders, admins and banned users", async () => {
    const id = await message();
    for (const user of [outsider, admin, banned]) expect(code(await run(PIN, user, id))).toMatch(/FORBIDDEN|UNAUTHORIZED/);
    expect(await prisma.message.findUniqueOrThrow({ where: { id } })).toMatchObject({ pinnedAt: null });
  });

  it("refuses pins once the room is read-only", async () => {
    const id = await message();
    await prisma.issue.update({ where: { id: issue.id }, data: { status: "COMPLETED" } });
    expect(code(await run(PIN, client, id))).toBe("FORBIDDEN");
  });

  it("refuses SYSTEM and deleted messages", async () => {
    await prisma.$transaction((tx) => postSystemMessage(tx, issue, client.id, "Escrow funded", "pin-funded:sys"));
    const system = (await prisma.message.findFirstOrThrow({ where: { conversationId, clientMessageId: "pin-funded:sys" } })).id;
    expect(code(await run(PIN, client, system))).toBe("FORBIDDEN");
    const deleted = await message();
    await prisma.message.update({ where: { id: deleted }, data: { isDeleted: true, content: "" } });
    expect(code(await run(PIN, client, deleted))).toBe("NOT_FOUND");
  });

  it("unpins a message when its sender deletes it", async () => {
    const id = await message();
    await run(PIN, client, id);
    await execute(`mutation($id: ID!) { deleteMessage(id: $id) }`, { user: developer, db: prisma }, { id });
    expect(await prisma.message.findUniqueOrThrow({ where: { id } })).toMatchObject({ isDeleted: true, pinnedById: null, pinnedAt: null });
  });

  it("refuses pins while the task is disputed", async () => {
    const id = await message();
    await prisma.issue.update({ where: { id: issue.id }, data: { status: "DISPUTED" } });
    expect(code(await run(PIN, client, id))).toBe("FORBIDDEN");
    const CAN = `query($id: ID!) { canPinMessages(conversationId: $id) }`;
    expect((await execute(CAN, { user: client, db: prisma }, { id: conversationId })).data?.canPinMessages).toBe(false);
    await prisma.issue.update({ where: { id: issue.id }, data: { status: "IN_PROGRESS" } });
    expect((await execute(CAN, { user: client, db: prisma }, { id: conversationId })).data?.canPinMessages).toBe(true);
    expect(code(await execute(CAN, { user: admin, db: prisma }, { id: conversationId }))).toBe("FORBIDDEN");
  });

  it("never leaves a deleted message pinned when pin and delete race", async () => {
    for (let round = 0; round < 5; round++) {
      const id = await message();
      await Promise.all([run(PIN, client, id), execute(`mutation($id: ID!) { deleteMessage(id: $id) }`, { user: developer, db: prisma }, { id })]);
      const stored = await prisma.message.findUniqueOrThrow({ where: { id } });
      expect(stored.isDeleted && stored.pinnedById !== null).toBe(false);
    }
  });

  it("lists pins beyond the latest history page to room members only", async () => {
    const old = await message("Old agreement");
    await run(PIN, client, old);
    await prisma.message.createMany({ data: Array.from({ length: 51 }, (_, index) => ({ conversationId, issueId: issue.id, senderId: developer.id, content: `filler ${index}` })) });
    const PINS = `query($id: ID!) { pinnedMessages(conversationId: $id) { id } }`;
    const listed = await execute(PINS, { user: developer, db: prisma }, { id: conversationId });
    expect((listed.data?.pinnedMessages as Array<{ id: string }>).map((m) => m.id)).toContain(old);
    expect(code(await execute(PINS, { user: outsider, db: prisma }, { id: conversationId }))).toBe("FORBIDDEN");
  });

  it("clears the pin when the user who pinned is deleted", async () => {
    const id = await message();
    const pinner = await prisma.user.create({ data: { walletAddress: address(), role: "DEVELOPER" } });
    await prisma.message.update({ where: { id }, data: { pinnedById: pinner.id, pinnedAt: new Date() } });
    await prisma.user.delete({ where: { id: pinner.id } });
    expect(await prisma.message.findUniqueOrThrow({ where: { id } })).toMatchObject({ pinnedById: null });
  });
});
