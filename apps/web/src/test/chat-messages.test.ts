import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { schema } from "../graphql/schema";

const sender = { id: "client-1", role: "CLIENT", walletAddress: "0xclient" };
const outsider = { id: "other-1", role: "DEVELOPER", walletAddress: "0xother" };
const openIssue = { clientId: "client-1", developerId: "dev-1", status: "IN_PROGRESS" };

// Calls a root field resolver directly; the GraphQL engine instance differs between test and schema modules.
function callField(kind: "Query" | "Mutation", name: string, args: Record<string, unknown>, user: unknown, db: unknown) {
  const root = kind === "Query" ? schema.getQueryType() : schema.getMutationType();
  const field = root?.getFields()[name];
  if (!field?.resolve) throw new Error(`no resolver for ${name}`);
  return field.resolve({} as never, args, { db, user } as never, {} as never);
}

function fakeDb({ issue = openIssue, text = "hello" }: { issue?: Record<string, unknown>; text?: string } = {}) {
  const message = {
    id: "m-1",
    conversationId: "conv-1",
    issueId: "issue-1",
    senderId: "client-1",
    content: text,
    type: "TEXT",
    wasModified: false,
    originalHash: null,
    isDeleted: false,
    createdAt: new Date(),
    sender: { id: "client-1", name: "Client", avatar: null },
    attachments: [],
    issue,
  };
  const db = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    conversation: { findFirst: vi.fn().mockResolvedValue({ id: "conv-1" }), findUnique: vi.fn().mockResolvedValue({ id: "conv-1", issueId: "issue-1", kind: "ISSUE_WORK", issue, application: null, participants: [{ userId: "client-1", role: "CLIENT" }, { userId: "dev-1", role: "DEVELOPER" }] }) },
    message: {
      findUnique: vi.fn((_args: unknown) => Promise.resolve(message)),
      update: vi.fn((args: { where: { id: string }; data: Record<string, unknown> }) =>
        Promise.resolve({ ...message, ...args.data, id: args.where.id }),
      ),
      count: vi.fn((_args: unknown) => Promise.resolve(3)),
    },
    issue: { findUnique: vi.fn((_args: unknown) => Promise.resolve(issue)) },
    notification: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
  };
  return { ...db, $transaction: vi.fn(async (fn) => fn(db)) };
}

beforeEach(() => {
  vi.stubEnv("AI_EXTERNAL_GUARD", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("editMessage (BE-59c)", () => {
  it("rechecks write access after the guard before saving an edit", async () => {
    const db = fakeDb();
    const room = { id: "conv-1", issueId: "issue-1", kind: "ISSUE_WORK", issue: openIssue, application: null, participants: [{ userId: "client-1", role: "CLIENT" }, { userId: "dev-1", role: "DEVELOPER" }] };
    db.conversation.findUnique.mockResolvedValue({ ...room, issue: { ...openIssue, status: "COMPLETED" } }).mockResolvedValueOnce(room);
    await expect(callField("Mutation", "editMessage", { id: "m-1", content: "too late" }, sender, db)).rejects.toThrow("You cannot access this conversation");
    expect(db.message.update).not.toHaveBeenCalled();
  });
  it("lets the sender edit a message and marks it edited", async () => {
    const db = fakeDb();

    const result = await callField("Mutation", "editMessage", { id: "m-1", content: "hello again" }, sender, db);

    expect(result).toMatchObject({ content: "hello again", wasModified: false });
    expect(db.message.update.mock.calls[0]?.[0].data).toMatchObject({ content: "hello again", originalHash: null });
    expect(db.message.update.mock.calls[0]?.[0].data.editedAt).toBeInstanceOf(Date);
  });

  it("masks an email in the edited text and keeps a hash of the original", async () => {
    const db = fakeDb();

    await callField("Mutation", "editMessage", { id: "m-1", content: "mail dev@example.com" }, sender, db);

    const data = db.message.update.mock.calls[0]?.[0].data;
    expect(data).toMatchObject({ content: "mail [REDACTED]", wasModified: true });
    expect(data?.originalHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it("refuses edits from anyone but the sender", async () => {
    const db = fakeDb();

    await expect(callField("Mutation", "editMessage", { id: "m-1", content: "hello again" }, outsider, db)).rejects.toThrow(
      "Only the sender can change this message",
    );
    expect(db.message.update).not.toHaveBeenCalled();
  });

  it("locks edits once a dispute is open", async () => {
    const db = fakeDb({ issue: { ...openIssue, status: "DISPUTED" } });

    await expect(callField("Mutation", "editMessage", { id: "m-1", content: "hello again" }, sender, db)).rejects.toThrow(
      "Messages are locked during a dispute",
    );
    expect(db.message.update).not.toHaveBeenCalled();
  });
});

describe("deleteMessage (BE-59c)", () => {
  it("soft-deletes the sender's message and keeps its text for dispute review", async () => {
    const db = fakeDb();

    await expect(callField("Mutation", "deleteMessage", { id: "m-1" }, sender, db)).resolves.toBe(true);

    expect(db.message.update.mock.calls[0]?.[0].data).toMatchObject({ isDeleted: true });
    expect(db.message.update.mock.calls[0]?.[0].data).not.toHaveProperty("content");
    expect(db.message.update.mock.calls[0]?.[0].data.deletedAt).toBeInstanceOf(Date);
  });
});

describe("unreadMessageCount (BE-59d)", () => {
  it("counts unread messages from the other party in the room", async () => {
    const db = fakeDb();

    await expect(callField("Query", "unreadMessageCount", { issueId: "issue-1" }, sender, db)).resolves.toBe(3);
    expect(db.message.count.mock.calls[0]?.[0]).toMatchObject({
      where: { conversationId: "conv-1", isDeleted: false, senderId: { not: "client-1" } },
    });
  });

  it("refuses the count to someone outside the task", async () => {
    const db = fakeDb();

    await expect(callField("Query", "unreadMessageCount", { issueId: "issue-1" }, outsider, db)).rejects.toMatchObject({ extensions: { code: "FORBIDDEN" } });
    expect(db.message.count).not.toHaveBeenCalled();
  });
});

describe("MessageInputSchema length (US-192)", () => {
  const base = { conversationId: "conv", issueId: "issue" };
  it("measures a text message after trimming, a secret as typed", async () => {
    const { MessageInputSchema } = await import("../lib/chat-messages");
    expect(MessageInputSchema.safeParse({ ...base, content: ` ${"a".repeat(4000)}` }).success).toBe(true);
    expect(MessageInputSchema.safeParse({ ...base, content: "a".repeat(4001) }).success).toBe(false);
    expect(MessageInputSchema.safeParse({ ...base, type: "SECRET", content: ` ${"a".repeat(4000)}` }).success).toBe(false);
  });
});
