import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { Prisma } from "@bloody-roar/database";
import { computeDeliveryHash } from "@bloody-roar/shared/escrow";
import { execute, loadSchema } from "./graphql-execute";

const chainClock = vi.hoisted(() => ({ readChainTime: vi.fn(async (_chainId: number) => new Date()) }));
vi.mock("../lib/escrow/chain-time", () => chainClock);
const storage = vi.hoisted(() => ({ deleteObject: vi.fn(async (_key: string) => undefined) }));
vi.mock("../lib/storage", async (original) => ({ ...await original<object>(), deleteObject: storage.deleteObject }));
beforeAll(loadSchema, 60_000);
const contract = "0x2222222222222222222222222222222222222222";
const actor = { id: "developer", walletAddress: "0x1111111111111111111111111111111111111111", role: "DEVELOPER", isBanned: false };
const mutation = `mutation($issue: ID!, $id: ID, $text: String, $files: [ID!]) { createSubmissionDraft(issueId: $issue, submissionId: $id, description: $text, attachmentIds: $files) { id status } }`;
let issue: { id: string; developerId: string; status: string; githubRepo: string | null };
let projection: { id: string; chainId: number; contractAddress: string; phase: string; developer: string; deliveryDeadline: Date };
let existing: null | { id: string; issueId: string; developerId: string; status: string };
let files: Array<{ id: string; fileName: string; fileUrl: string; sha256: string; fileMime: string; fileSize: number }>;
function db() {
  const tx = { $queryRaw: vi.fn().mockResolvedValue([]), issue: { findUnique: vi.fn(async () => issue) },
    escrowProjection: { findUnique: vi.fn(async () => projection) },
    submission: { updateMany: vi.fn(async (_args: unknown) => ({ count: 1 })), findUnique: vi.fn(async () => existing), create: vi.fn(async ({ data }) => data), update: vi.fn(async ({ data, where }) => ({ ...data, id: where.id })) },
    transactionIntent: { findFirst: vi.fn().mockResolvedValue(null) },
    attachment: { findMany: vi.fn(async () => files) } };
  return { ...tx, tx, $transaction: vi.fn(async (fn: (value: typeof tx) => unknown) => fn(tx)) };
}
async function run(database = db(), variables: Record<string, unknown> = {}) {
  return execute(mutation, { user: actor, db: database }, { issue: "issue", text: "finished", ...variables });
}
beforeEach(() => {
  issue = { id: "issue", developerId: actor.id, status: "IN_PROGRESS", githubRepo: null };
  vi.stubEnv("CHAIN_ID", "31337"); vi.stubEnv("ESCROW_ADDRESS", contract); chainClock.readChainTime.mockImplementation(async () => new Date());
  projection = { id: "projection", chainId: 31337, contractAddress: contract, phase: "FUNDED", developer: actor.walletAddress, deliveryDeadline: new Date(Date.now() + 60_000) };
  existing = null;
  files = [];
});
describe("createSubmissionDraft", () => {
  it("creates a draft with the canonical delivery manifest", async () => {
    const database = db(); const result = await run(database);
    expect(result.errors).toBeUndefined();
    const data = database.tx.submission.create.mock.calls[0]![0].data;
    expect(data.status).toBe("DRAFT");
    expect(data.manifest).toEqual({ issueId: "issue", submissionId: data.id, descriptionSha256: createHash("sha256").update("finished").digest("hex"), prUrl: "", commitSha: "", attachments: [] });
    expect(data.deliveryHash).toBe(computeDeliveryHash(data.manifest));
  });
  it("allows editing a draft and changes its hash", async () => {
    existing = { id: "draft", issueId: "issue", developerId: actor.id, status: "DRAFT" };
    const database = db(); const result = await run(database, { id: "draft", text: "revised" });
    expect(result.errors).toBeUndefined();
    expect(database.tx.submission.update.mock.calls[0]![0].data.manifest.submissionId).toBe("draft");
  });
  it("does not alter a draft after a transaction was prepared", async () => {
    existing = { id: "draft", issueId: "issue", developerId: actor.id, status: "DRAFT", deliveryHash: "0xhash" } as typeof existing;
    const database = db(); database.tx.transactionIntent.findFirst.mockResolvedValue({ id: "intent" });
    const result = await run(database, { id: "draft" });
    expect(result.errors).toBeUndefined();
    expect(database.tx.submission.update).not.toHaveBeenCalled();
    expect(database.tx.submission.updateMany).toHaveBeenCalledWith({
      where: { issueId: "issue", developerId: actor.id, status: "DRAFT" },
      data: { status: "SUPERSEDED", supersededAt: expect.any(Date) },
    });
    expect(database.tx.submission.create.mock.calls[0]![0].data.id).not.toBe("draft");
  });
  it("retires earlier drafts even when submissionId is omitted", async () => {
    const database = db();
    expect((await run(database)).errors).toBeUndefined();
    expect(database.tx.submission.updateMany).toHaveBeenCalledWith({
      where: { issueId: "issue", developerId: actor.id, status: "DRAFT" },
      data: { status: "SUPERSEDED", supersededAt: expect.any(Date) },
    });
    expect(database.tx.submission.updateMany.mock.invocationCallOrder[0])
      .toBeLessThan(database.tx.submission.create.mock.invocationCallOrder[0]!);
  });
  it("rejects a different developer, invalid phase, and expired deadline", async () => {
    issue.developerId = "other"; expect((await run()).errors?.[0]?.extensions?.code).toBe("FORBIDDEN");
    issue.developerId = actor.id; projection.phase = "DISPUTED"; expect((await run()).errors?.[0]?.extensions?.code).toBe("INVALID_PHASE");
    projection.phase = "FUNDED"; projection.deliveryDeadline = new Date(Date.now() - 1000); expect((await run()).errors?.[0]?.extensions?.code).toBe("DEADLINE_PASSED");
  });
  it("rejects when chain time has advanced past the deadline", async () => {
    chainClock.readChainTime.mockResolvedValue(new Date(Date.now() + 120_000));
    expect((await run()).errors?.[0]?.extensions?.code).toBe("DEADLINE_PASSED");
  });
  it("rejects editing a submitted version and unattached files", async () => {
    existing = { id: "old", issueId: "issue", developerId: actor.id, status: "SUBMITTED" };
    expect((await run(db(), { id: "old" })).errors?.[0]?.extensions?.code).toBe("SUBMISSION_NOT_DRAFT");
    expect((await run(db(), { files: ["missing"] })).errors?.[0]?.extensions?.code).toBe("INVALID_ATTACHMENT");
  });
  it("rejects a second patch and the same file uploaded twice", async () => {
    const file = (id: string, fileName: string, sha: string) => ({ id, fileName, fileUrl: `key-${id}`, sha256: sha.repeat(64), fileMime: "text/x-patch", fileSize: 10 });
    files = [file("a", "wrong.patch", "a"), file("b", "correct.diff", "b")];
    const twoPatches = await run(db(), { files: ["a", "b"] });
    expect(twoPatches.errors?.[0]?.extensions?.code).toBe("INVALID_ATTACHMENT");
    expect(twoPatches.errors?.[0]?.message).toBe("Attach only one .patch or .diff file");
    files = [file("a", "notes.txt", "c"), file("b", "notes-copy.txt", "c")];
    const sameBytes = await run(db(), { files: ["a", "b"] });
    expect(sameBytes.errors?.[0]?.message).toBe("The same file is attached twice");
    files = [file("a", "correct.patch", "a"), file("b", "notes.txt", "b")];
    expect((await run(db(), { files: ["a", "b"] })).errors).toBeUndefined();
  });
});

describe("prepareSubmitWork", () => {
  const query = `mutation($id: ID!) { prepareSubmitWork(submissionId: $id) { method data args { name value } } }`;
  const hash = `0x${"ab".repeat(32)}`;
  function prepareDb() {
    const draft = { id: "draft", issueId: "issue", developerId: actor.id, status: "DRAFT", deliveryHash: hash, manifest: {} };
    const chain = { ...projection, escrowKey: "escrow-1", chainId: 31337, contractAddress: contract };
    const tx = { $queryRaw: vi.fn().mockResolvedValue([]), submission: { findUnique: vi.fn(async () => draft) },
      issue: { findUnique: vi.fn(async () => issue) }, escrowProjection: { findUnique: vi.fn(async () => chain) },
      testCase: { findMany: vi.fn().mockResolvedValue([]) },
      testRun: { findFirst: vi.fn().mockResolvedValue(null) },
      attachment: { findMany: vi.fn().mockResolvedValue([]) },
      transactionIntent: { create: vi.fn(async () => ({ id: "intent" })) } };
    return { ...tx, draft, chain, tx, $transaction: vi.fn(async (fn: (value: typeof tx) => unknown) => fn(tx)) };
  }
  beforeEach(() => { vi.stubEnv("CHAIN_ID", "31337"); vi.stubEnv("ESCROW_ADDRESS", contract); });
  it("prepares the hash for the configured escrow", async () => {
    const database = prepareDb(); const result = await execute(query, { user: actor, db: database }, { id: "draft" });
    expect(result.errors).toBeUndefined();
    expect(result.data?.prepareSubmitWork).toMatchObject({ method: "submitWork", args: [{ name: "escrowId", value: "escrow-1" }, { name: "deliveryHash", value: hash }] });
    expect(database.tx.transactionIntent.create).toHaveBeenCalledOnce();
  });
  it("rejects preparation when chain time is past the deadline", async () => {
    const database = prepareDb(); chainClock.readChainTime.mockResolvedValue(new Date(Date.now() + 120_000));
    expect((await execute(query, { user: actor, db: database }, { id: "draft" })).errors?.[0]?.extensions?.code).toBe("DEADLINE_PASSED");
    expect(database.tx.transactionIntent.create).not.toHaveBeenCalled();
  });
  it("rejects an expired deadline and a wrong contract", async () => {
    const database = prepareDb(); database.chain.deliveryDeadline = new Date(Date.now() - 1000);
    expect((await execute(query, { user: actor, db: database }, { id: "draft" })).errors?.[0]?.extensions?.code).toBe("DEADLINE_PASSED");
    database.chain.deliveryDeadline = new Date(Date.now() + 60_000); database.chain.contractAddress = actor.walletAddress;
    expect((await execute(query, { user: actor, db: database }, { id: "draft" })).errors?.[0]?.extensions?.code).toBe("ESCROW_CHAIN_MISMATCH");
    expect(database.tx.transactionIntent.create).not.toHaveBeenCalled();
  });
});

describe("requestChanges", () => {
  const query = `mutation($id: ID!, $notes: String!) { requestChanges(submissionId: $id, notes: $notes) { id status } }`;
  const client = { ...actor, id: "client", walletAddress: "0x2222222222222222222222222222222222222222" };
  function reviewDb() {
    const submission = { id: "draft", issueId: "issue", developerId: actor.id, status: "SUBMITTED", deliveryHash: "0xaaa", issue: { id: "issue", clientId: client.id, developerId: actor.id } };
    const chain = { phase: "FUNDED", client: client.walletAddress, deliveryHash: "0xaaa", chainId: 31337, reviewDeadline: new Date(Date.now() + 86_400_000) };
    const tx = { $queryRaw: vi.fn().mockResolvedValue([]), $executeRaw: vi.fn().mockResolvedValue(1),
      submission: { findUnique: vi.fn(async () => submission), update: vi.fn(async (_args: { data: Record<string, unknown> }) => submission) },
      escrowProjection: { findUnique: vi.fn(async () => chain) },
      notification: { createMany: vi.fn(async (_args: { data: Array<Record<string, unknown>> }) => ({ count: 1 })), findUniqueOrThrow: vi.fn(async () => ({ id: "notification" })) },
      conversation: { findFirst: async () => ({ id: "conversation", participants: [], _count: { messages: 0 } }), update: async () => ({}) },
      conversationParticipant: { deleteMany: async () => ({ count: 0 }), upsert: async () => ({}) },
      message: { createMany: vi.fn(async (_args: { data: Record<string, unknown> }) => ({ count: 1 })), findFirstOrThrow: vi.fn(async () => ({ id: "message", type: "SYSTEM", content: "Changes requested", createdAt: new Date(), attachments: [], sender: { id: client.id, name: null, avatar: null } })) } };
    const emit = vi.fn();
    (global as Record<string, unknown>).__socketIO = { to: () => ({ emit }) };
    return { chain, tx, emit, submission: tx.submission, escrowProjection: tx.escrowProjection, $transaction: vi.fn(async (fn: (value: typeof tx) => unknown) => fn(tx)) };
  }
  it("records notes and notifies the developer", async () => {
    const database = reviewDb();
    const result = await execute(query, { user: client, db: database }, { id: "draft", notes: "please revise" });
    expect(result.errors).toBeUndefined();
    expect(database.tx.submission.update.mock.calls[0]![0].data).toMatchObject({ changesRequested: true, reviewNotes: "please revise" });
    expect(database.tx.notification.createMany.mock.calls[0]![0].data[0]).toMatchObject({ userId: actor.id, type: "CHANGES_REQUESTED" });
    expect(database.tx.message.createMany.mock.calls[0]![0].data).toMatchObject({ type: "SYSTEM", content: "Changes requested", senderId: client.id, clientMessageId: "changes:draft:251fa28498e3c16a6c9aa0526518734f436b6ac1d94ab613e8f082e359fd9b90:sys" });
    expect(database.tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(database.emit).toHaveBeenCalledWith("message:new", expect.objectContaining({ type: "SYSTEM", content: "Changes requested" }));
  });
  it("retries a serialization conflict before notifying the developer", async () => {
    const database = reviewDb();
    database.$transaction.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("conflict", { code: "P2034", clientVersion: "test" }));
    const result = await execute(query, { user: client, db: database }, { id: "draft", notes: "please revise" });
    expect(result.errors).toBeUndefined();
    expect(database.$transaction).toHaveBeenCalledTimes(2);
    expect(database.tx.notification.createMany).toHaveBeenCalledTimes(1);
  });
  it("rejects a non-client or a superseded delivery", async () => {
    const database = reviewDb();
    expect((await execute(query, { user: actor, db: database }, { id: "draft", notes: "revise" })).errors?.[0]?.extensions?.code).toBe("FORBIDDEN");
    database.chain.deliveryHash = "0xbb";
    expect((await execute(query, { user: client, db: database }, { id: "draft", notes: "revise" })).errors?.[0]?.extensions?.code).toBe("SUBMISSION_NOT_REVIEWABLE");
    expect(database.tx.notification.createMany).not.toHaveBeenCalled();
  });
  it("requests changes in an HTTP-only deployment without a socket server", async () => {
    const database = reviewDb();
    const io = (global as Record<string, unknown>).__socketIO;
    delete (global as Record<string, unknown>).__socketIO;
    const result = await execute(query, { user: client, db: database }, { id: "draft", notes: "please revise" });
    (global as Record<string, unknown>).__socketIO = io;
    expect(result.errors).toBeUndefined();
    expect(database.emit).not.toHaveBeenCalled();
  });
});

describe("deleteDeliveryAttachment", () => {
  const remove = `mutation($id: ID!) { deleteDeliveryAttachment(attachmentId: $id) }`;
  const file = { id: "att", issueId: "issue", uploaderId: actor.id, purpose: "DELIVERY", fileUrl: "/api/uploads?key=issue%2Fa.zip" };
  let submissions: Array<{ status: string; deliveryHash: string | null; manifest: unknown }>;
  let intent: null | { id: string };
  function deleteDb(attachment: Record<string, unknown> | null = file) {
    const tx = { $queryRaw: vi.fn().mockResolvedValue([]),
      attachment: { findUnique: vi.fn(async () => attachment), delete: vi.fn(async () => attachment) },
      submission: { findMany: vi.fn(async () => submissions) },
      transactionIntent: { findFirst: vi.fn(async () => intent) } };
    return { ...tx, tx, $transaction: vi.fn(async (fn: (value: typeof tx) => unknown) => fn(tx)) };
  }
  beforeEach(() => { submissions = []; intent = null; storage.deleteObject.mockClear(); });
  const used = (status: string) => ({ status, deliveryHash: "0xhash", manifest: { attachments: [{ key: file.fileUrl }] } });

  it("deletes the row and the stored bytes of an unsent file", async () => {
    submissions = [used("DRAFT"), { status: "SUBMITTED", deliveryHash: "0xother", manifest: { attachments: [{ key: "other" }] } }];
    const database = deleteDb();
    const result = await execute(remove, { user: actor, db: database }, { id: "att" });
    expect(result.errors).toBeUndefined();
    expect(database.tx.attachment.delete).toHaveBeenCalledWith({ where: { id: "att" } });
    expect(storage.deleteObject).toHaveBeenCalledWith("issue/a.zip");
  });

  it("keeps a file that a sent or signing delivery uses", async () => {
    submissions = [used("SUBMITTED")];
    let database = deleteDb();
    expect((await execute(remove, { user: actor, db: database }, { id: "att" })).errors?.[0]?.extensions?.code).toBe("ATTACHMENT_IN_USE");
    submissions = [used("DRAFT")]; intent = { id: "intent" };
    database = deleteDb();
    expect((await execute(remove, { user: actor, db: database }, { id: "att" })).errors?.[0]?.extensions?.code).toBe("ATTACHMENT_IN_USE");
    expect(database.tx.attachment.delete).not.toHaveBeenCalled();
    expect(storage.deleteObject).not.toHaveBeenCalled();
  });

  it("refuses another user's file and non-delivery files", async () => {
    expect((await execute(remove, { user: actor, db: deleteDb({ ...file, uploaderId: "someone" }) }, { id: "att" })).errors?.[0]?.extensions?.code).toBe("NOT_FOUND");
    expect((await execute(remove, { user: actor, db: deleteDb({ ...file, purpose: "SOURCE" }) }, { id: "att" })).errors?.[0]?.extensions?.code).toBe("NOT_FOUND");
  });
});
