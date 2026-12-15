// @vitest-environment node
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@bloody-roar/database";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { execute, loadSchema } from "./graphql-execute";

const hex = (n: number) => `0x${randomBytes(n).toString("hex")}`;
const history = `query($id: ID!, $tab: ProfileHistoryTab!, $first: Int, $after: String) {
  profileHistory(userId: $id, tab: $tab, first: $first, after: $after) { nextCursor rows { id date applicationStatus issue { id title status } } }
}`;
const profile = `query($id: ID!) { user(id: $id) { createdAt reviewCount attestationCount viewerConversationId bountyCounts { posted delivered applied completedAsClient } } }`;
type Row = { id: string; date: string | null; applicationStatus: string | null; issue: { id: string; title: string; status: string } };

describe.skipIf(!process.env.TEST_DATABASE_URL)("public profile history on test database", () => {
  let client: Awaited<ReturnType<typeof prisma.user.create>>, developer: typeof client, stranger: typeof client;
  let tokenId = "";
  const issueIds: string[] = [];
  const as = (user: unknown, query: string, variables: Record<string, unknown>) => execute(query, { user, db: prisma }, variables);
  const rows = async (id: string, tab: string, first?: number, after?: string) => {
    const result = await as(null, history, { id, tab, first, after });
    expect(result.errors).toBeUndefined();
    return result.data?.profileHistory as { nextCursor: string | null; rows: Row[] };
  };
  const makeIssue = async (title: string, data: Record<string, unknown> = {}) => {
    const issue = await prisma.issue.create({
      data: { title, description: "Profile test", category: "BUG_FIX", status: "OPEN", clientId: client.id, tokenId, bountyAmount: "100", ...data },
    });
    issueIds.push(issue.id);
    return issue;
  };

  beforeAll(async () => {
    assertTestDatabase(process.env.TEST_DATABASE_URL);
    await loadSchema();
    client = await prisma.user.create({ data: { walletAddress: hex(20), role: "CLIENT", name: "Carol" } });
    developer = await prisma.user.create({ data: { walletAddress: hex(20), role: "DEVELOPER" } });
    stranger = await prisma.user.create({ data: { walletAddress: hex(20), role: "DEVELOPER" } });
    tokenId = (await prisma.token.create({ data: { name: "Profile", symbol: "PRO", address: hex(20), decimals: 6, chainId: 31337 } })).id;
  }, 60_000);

  afterAll(async () => {
    await prisma.conversation.deleteMany({ where: { issueId: { in: issueIds } } });
    await prisma.review.deleteMany({ where: { issueId: { in: issueIds } } });
    await prisma.application.deleteMany({ where: { issueId: { in: issueIds } } });
    await prisma.issue.deleteMany({ where: { id: { in: issueIds } } });
    if (tokenId) await prisma.token.deleteMany({ where: { id: tokenId } });
    await prisma.user.deleteMany({ where: { id: { in: [client?.id, developer?.id, stranger?.id].filter(Boolean) } } });
    await prisma.$disconnect();
  }, 60_000);

  it("lists posted bounties newest first without drafts, hidden or cancelled ones, and pages by cursor", async () => {
    const older = await makeIssue("Posted older", { createdAt: new Date("2026-01-01") });
    const newer = await makeIssue("Posted newer", { status: "IN_PROGRESS", developerId: developer.id, createdAt: new Date("2026-02-01") });
    await makeIssue("Draft", { isDraft: true });
    await makeIssue("Hidden", { hiddenAt: new Date() });
    await makeIssue("Cancelled", { status: "CANCELLED" });

    const first = await rows(client.id, "POSTED", 1);
    expect(first.rows.map((row) => row.issue.id)).toEqual([newer.id]);
    expect(first.nextCursor).toBeTruthy();
    const second = await rows(client.id, "POSTED", 1, first.nextCursor!);
    expect(second.rows.map((row) => row.issue.id)).toEqual([older.id]);
    expect(second.nextCursor).toBeNull();
  });

  it("lists delivered bounties by completion date and skips missed-delivery refunds", async () => {
    const done = await makeIssue("Delivered", { status: "COMPLETED", outcome: "RELEASE", developerId: developer.id, completedAt: new Date("2026-03-04T00:00:00Z") });
    await makeIssue("Refunded", { status: "COMPLETED", outcome: "MISSED_DELIVERY_REFUND", developerId: developer.id, completedAt: new Date() });
    const delivered = await rows(developer.id, "DELIVERED");
    expect(delivered.rows.map((row) => [row.issue.id, row.date])).toEqual([[done.id, "2026-03-04T00:00:00.000Z"]]);
  });

  it("lists applications with their status but not withdrawn ones, drafts or the cover letter", async () => {
    const pending = await makeIssue("Applied pending");
    const rejected = await makeIssue("Applied rejected");
    const withdrawn = await makeIssue("Applied withdrawn");
    const draft = await makeIssue("Applied draft", { isDraft: true });
    await prisma.application.create({ data: { issueId: pending.id, developerId: developer.id, message: "secret pitch", createdAt: new Date("2026-04-02") } });
    await prisma.application.create({ data: { issueId: rejected.id, developerId: developer.id, status: "REJECTED", createdAt: new Date("2026-04-01") } });
    await prisma.application.create({ data: { issueId: withdrawn.id, developerId: developer.id, status: "WITHDRAWN" } });
    await prisma.application.create({ data: { issueId: draft.id, developerId: developer.id } });

    const applied = await rows(developer.id, "APPLIED");
    expect(applied.rows.map((row) => [row.issue.id, row.applicationStatus])).toEqual([[pending.id, "PENDING"], [rejected.id, "REJECTED"]]);
    const leak = await as(null, `query($id: ID!) { profileHistory(userId: $id, tab: APPLIED) { rows { message } } }`, { id: developer.id });
    expect(leak.errors?.[0]?.message).toMatch(/message/);
  });

  it("counts each tab with the same filters as the lists and counts reviews", async () => {
    const done = await prisma.issue.findFirstOrThrow({ where: { id: { in: issueIds }, title: "Delivered" } });
    await prisma.review.create({ data: { issueId: done.id, clientId: client.id, developerId: developer.id, rating: 5, comment: "Great" } });

    const dev = (await as(null, profile, { id: developer.id })).data?.user as { reviewCount: number; createdAt: string; attestationCount: number; bountyCounts: Record<string, number> };
    expect(dev.bountyCounts).toEqual({ posted: 0, delivered: 1, applied: 2, completedAsClient: 0 });
    expect(dev.reviewCount).toBe(1);
    expect(dev.attestationCount).toBe(0);
    expect(new Date(dev.createdAt).getTime()).toBe(developer.createdAt.getTime());
    expect(((await as(null, profile, { id: client.id })).data?.user as { bountyCounts: Record<string, number> }).bountyCounts).toEqual({ posted: 7, delivered: 0, applied: 0, completedAsClient: 1 });

    const reviews = await as(null, `query($id: ID!) { reviews(userId: $id) { client { id name } issue { id title } } }`, { id: developer.id });
    expect(reviews.data?.reviews).toEqual([{ client: { id: client.id, name: "Carol" }, issue: { id: done.id, title: "Delivered" } }]);
  });

  it("returns the shared conversation only to a participant of it", async () => {
    const issue = await prisma.issue.findFirstOrThrow({ where: { id: { in: issueIds }, title: "Applied pending" } });
    const application = await prisma.application.findFirstOrThrow({ where: { issueId: issue.id, developerId: developer.id } });
    const room = await prisma.conversation.create({ data: { kind: "APPLICATION", issueId: issue.id, applicationId: application.id, participants: { create: [{ userId: client.id, role: "CLIENT" }, { userId: developer.id, role: "APPLICANT" }] } } });

    const seen = async (viewer: unknown) => ((await as(viewer, profile, { id: developer.id })).data?.user as { viewerConversationId: string | null }).viewerConversationId;
    expect(await seen(client)).toBe(room.id);
    expect(await seen(stranger)).toBeNull();
    expect(await seen(null)).toBeNull();
    expect(await seen(developer)).toBeNull();
  });
});
