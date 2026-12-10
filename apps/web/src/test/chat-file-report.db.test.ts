// @vitest-environment node
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma, type User } from "@bloody-roar/database";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { execute, loadSchema } from "./graphql-execute";
import { toMessagePayload } from "../socket/handlers";

const address = () => `0x${randomBytes(20).toString("hex")}`;
const report = `mutation($id: ID!, $reason: ReportReason!) { reportAttachment(attachmentId: $id, reason: $reason) }`;
const list = `query { adminReports(first: 100) { id reason status createdAt reporterName reporterAddress fileName fileMime fileSize issueId issueTitle } }`;
const as = (user: User, query: string, vars: Record<string, unknown> = {}) => execute(query, { user, db: prisma }, vars);

describe.skipIf(!process.env.TEST_DATABASE_URL)("reporting chat files (real database)", () => {
  let client: User, developer: User, outsider: User, admin: User;
  let issueId = "", tokenId = "", conversationId = "";

  const shareFile = async (uploader: User, fileName: string, opts: { status?: "PENDING" | "ATTACHED"; deleted?: boolean } = {}) => {
    const message = await prisma.message.create({ data: { conversationId, issueId, senderId: uploader.id, type: "FILE", content: fileName, isDeleted: opts.deleted ?? false } });
    return prisma.attachment.create({ data: { issueId, conversationId, messageId: message.id, uploaderId: uploader.id, fileName, fileUrl: `http://localhost/api/uploads?key=${randomBytes(8).toString("hex")}`, fileSize: 1234, fileMime: "application/zip", purpose: "CHAT", status: opts.status ?? "ATTACHED" } });
  };

  beforeAll(async () => {
    assertTestDatabase(process.env.TEST_DATABASE_URL);
    await loadSchema();
    client = await prisma.user.create({ data: { walletAddress: address(), role: "CLIENT", name: "Reporting Client" } });
    developer = await prisma.user.create({ data: { walletAddress: address(), role: "DEVELOPER", name: "Uploading Dev" } });
    outsider = await prisma.user.create({ data: { walletAddress: address(), role: "DEVELOPER" } });
    admin = await prisma.user.create({ data: { walletAddress: address(), role: "ADMIN" } });
    tokenId = (await prisma.token.create({ data: { symbol: "CFR", name: "Chat file report", address: address(), decimals: 6, chainId: 31337 } })).id;
    issueId = (await prisma.issue.create({ data: { title: "Chat file report", description: "Chat file report fixture", category: "BUG_FIX", clientId: client.id, developerId: developer.id, status: "IN_PROGRESS", tokenId, bountyAmount: "100" } })).id;
    conversationId = (await prisma.conversation.create({ data: { issueId, kind: "ISSUE_WORK", participants: { create: [{ userId: client.id, role: "CLIENT" }, { userId: developer.id, role: "DEVELOPER" }] } } })).id;
  }, 60_000);

  afterAll(async () => {
    const ids = [client?.id, developer?.id, outsider?.id, admin?.id].filter(Boolean);
    await prisma.attachment.deleteMany({ where: { uploaderId: { in: ids } } });
    await prisma.issue.deleteMany({ where: { id: issueId } });
    if (tokenId) await prisma.token.deleteMany({ where: { id: tokenId } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    await prisma.$disconnect();
  });

  it("lets a room member report a file and shows it to admins", async () => {
    const file = await shareFile(developer, "payload.zip");

    const result = await as(client, report, { id: file.id, reason: "MALWARE" });
    expect(result.errors).toBeUndefined();
    expect(result.data?.reportAttachment).toBe(true);

    const listed = await as(admin, list);
    expect(listed.errors).toBeUndefined();
    expect(listed.data?.adminReports).toContainEqual(expect.objectContaining({
      reason: "MALWARE", status: "OPEN", reporterName: "Reporting Client", reporterAddress: client.walletAddress,
      fileName: "payload.zip", fileMime: "application/zip", fileSize: 1234, issueId, issueTitle: "Chat file report",
    }));
  });

  it("refuses a user outside the room", async () => {
    const file = await shareFile(developer, "private.zip");

    const result = await as(outsider, report, { id: file.id, reason: "SPAM" });
    expect(result.errors?.[0]?.extensions?.code).toBe("FORBIDDEN");
  });

  it("refuses a second report of the same file by the same user", async () => {
    const file = await shareFile(developer, "twice.zip");

    expect((await as(client, report, { id: file.id, reason: "SPAM" })).errors).toBeUndefined();
    const again = await as(client, report, { id: file.id, reason: "OTHER" });
    expect(again.errors?.[0]?.extensions?.code).toBe("CONFLICT");
  });

  it("refuses a report of your own upload", async () => {
    const file = await shareFile(client, "mine.zip");

    const result = await as(client, report, { id: file.id, reason: "NSFW" });
    expect(result.errors?.[0]?.extensions?.code).toBe("INVALID_STATE");
  });

  it("refuses files that are not visible in the room", async () => {
    const pending = await shareFile(developer, "unfinished.zip", { status: "PENDING" });
    const deleted = await shareFile(developer, "deleted.zip", { deleted: true });

    expect((await as(client, report, { id: pending.id, reason: "SPAM" })).errors?.[0]?.extensions?.code).toBe("NOT_FOUND");
    expect((await as(client, report, { id: deleted.id, reason: "SPAM" })).errors?.[0]?.extensions?.code).toBe("NOT_FOUND");
  });

  it("rejects an oversized attachment id as bad input", async () => {
    const result = await as(client, report, { id: "x".repeat(300), reason: "SPAM" });
    expect(result.errors?.[0]?.extensions?.code).toBe("BAD_USER_INPUT");
  });

  it("exposes report status as the ReportStatus enum", async () => {
    const result = await as(admin, `query { __type(name: "AdminReport") { fields { name type { kind name } } } }`);
    const status = (result.data?.__type as { fields: Array<{ name: string; type: { kind: string; name: string } }> }).fields.find((field) => field.name === "status");
    expect(status?.type).toEqual({ kind: "ENUM", name: "ReportStatus" });
  });

  it("pages admin reports with the after cursor", async () => {
    await shareFile(developer, "page-a.zip").then((file) => as(client, report, { id: file.id, reason: "SPAM" }));
    await shareFile(developer, "page-b.zip").then((file) => as(client, report, { id: file.id, reason: "SPAM" }));
    const page = `query($after: ID) { adminReports(first: 1, after: $after) { id fileName } }`;
    const first = (await as(admin, page)).data?.adminReports as Array<{ id: string; fileName: string }>;
    const second = (await as(admin, page, { after: first[0]!.id })).data?.adminReports as Array<{ id: string; fileName: string }>;
    expect(first[0]!.fileName).toBe("page-b.zip");
    expect(second[0]!.fileName).toBe("page-a.zip");
  });

  it("includes the attachment id in live chat payloads", async () => {
    const file = await shareFile(developer, "live.zip");
    const message = await prisma.message.findUniqueOrThrow({ where: { id: file.messageId! }, include: { attachments: true } });
    expect(toMessagePayload(message, developer)).toMatchObject({ fileName: "live.zip", attachmentId: file.id });
  });

  it("hides the report list from non-admins", async () => {
    const result = await as(client, list);
    expect(result.errors?.[0]?.extensions?.code).toBe("FORBIDDEN");
    expect(result.data?.adminReports ?? null).toBeNull();
  });
});
