// @vitest-environment node
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";

const state = vi.hoisted(() => ({
  user: { id: "client-1", role: "CLIENT", isBanned: false } as { id: string; role: string; isBanned: boolean } | null,
  attachment: null as null | Record<string, unknown>,
  issue: { clientId: "client-1", developerId: "dev-1" } as { clientId: string; developerId: string } | null,
  stored: null as Uint8Array | null,
  db: {
    attachmentCreate: null as null | Mock,
    attachmentUpdate: null as null | Mock,
    userUpdate: null as null | Mock,
  },
}));

vi.mock("@/lib/auth", () => ({ clearAuthCache: vi.fn(), tokenFromRequest: () => (state.user ? "token" : null), verifyJWT: async () => state.user }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: () => ({ ok: true, retryAfterMs: 0 }), tooManyRequests: () => new Response(null, { status: 429 }) }));
vi.mock("@/lib/storage", () => ({
  getS3Storage: () => null,
  localUploadPath: (key: string) => ({ root: "/test", destination: `/test/${key}` }),
  readObject: vi.fn(async () => Buffer.from(state.stored ?? new Uint8Array())),
  objectDigest: async () => { const bytes = state.stored ?? new Uint8Array(); return { size: bytes.byteLength, sha256: createHash("sha256").update(bytes).digest("hex") }; },
}));
vi.mock("node:fs/promises", () => ({
  unlink: vi.fn().mockResolvedValue(undefined),
  mkdir: vi.fn(),
  writeFile: vi.fn(),
  readFile: async () => Buffer.from(state.stored ?? new Uint8Array()),
}));
vi.mock("@bloody-roar/database", async () => {
  const { vi } = await import("vitest");
  const attachmentCreate = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: "att-1", ...data }));
  const attachmentUpdate = vi.fn(async () => ({ count: 1 }));
  const userUpdate = vi.fn(async () => ({}));
  state.db = { attachmentCreate, attachmentUpdate, userUpdate } as never;
  const prisma = {
    issue: { findUnique: async () => state.issue },
    attachment: {
      create: attachmentCreate,
      findUnique: async () => state.attachment,
      findFirst: async () => state.attachment,
      update: attachmentUpdate,
      updateMany: attachmentUpdate,
    },
    user: { update: userUpdate },
    $transaction: async (operations: Promise<unknown>[] | ((tx: unknown) => Promise<unknown>)): Promise<unknown> => typeof operations === "function" ? operations(prisma) : Promise.all(operations),
  };
  return { prisma };
});

import { POST as startUpload, PUT as putUpload } from "../app/api/uploads/route";
import { POST as completeUpload } from "../app/api/uploads/complete/route";

const json = (body: unknown) => new Request("http://localhost/api/uploads", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const bytes = new TextEncoder().encode("hello delivery");
const sha256 = createHash("sha256").update(bytes).digest("hex");
const pending = (overrides: Record<string, unknown> = {}) => ({
  id: "att-1",
  uploaderId: "client-1",
  status: "PENDING",
  purpose: "ISSUE_IMAGE",
  fileName: "file.png",
  fileUrl: "http://localhost/api/uploads?key=client-1%2Fabc-file.png",
  fileSize: bytes.byteLength,
  fileMime: "image/png",
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  state.user = { id: "client-1", role: "CLIENT", isBanned: false };
  state.issue = { clientId: "client-1", developerId: "dev-1" };
  state.attachment = pending();
  state.stored = bytes;
  vi.unstubAllEnvs();
});
afterEach(() => vi.unstubAllEnvs());

describe("two-step upload", () => {
  it("creates a PENDING attachment and returns its id with the upload target", async () => {
    const response = await startUpload(json({ fileName: "file.png", fileType: "image/png", fileSize: 14, purpose: "ISSUE_IMAGE" }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.attachmentId).toBe("att-1");
    expect(state.db.attachmentCreate?.mock.calls[0]?.[0].data).toMatchObject({ purpose: "ISSUE_IMAGE", status: "PENDING", issueId: null, uploaderId: "client-1" });
  });

  it("builds the file URL from NEXT_PUBLIC_APP_URL, not the address the server is bound to", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://demo.example.test");
    const request = new Request("https://0.0.0.0:4000/api/uploads", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ fileName: "avatar.webp", fileType: "image/webp", fileSize: 5350, purpose: "AVATAR" }) });
    const body = await (await startUpload(request)).json();
    expect(body.fileUrl).toMatch(/^https:\/\/demo\.example\.test\/api\/uploads\?key=/);
    expect(state.db.attachmentCreate?.mock.calls[0]?.[0].data.fileUrl).toBe(body.fileUrl);
  });

  it("stores delivery attachments against the task and refuses outsiders with 403", async () => {
    const ok = await startUpload(json({ fileName: "out.zip", fileType: "application/zip", fileSize: 10, purpose: "DELIVERY", issueId: "issue-1" }));
    expect(ok.status).toBe(200);
    expect(state.db.attachmentCreate?.mock.calls[0]?.[0].data).toMatchObject({ issueId: "issue-1", purpose: "DELIVERY" });

    state.user = { id: "outsider-1", role: "DEVELOPER", isBanned: false };
    const refused = await startUpload(json({ fileName: "out.zip", fileType: "application/zip", fileSize: 10, purpose: "DELIVERY", issueId: "issue-1" }));
    expect(refused.status).toBe(403);
  });

  it("allows 100 MB delivery and evidence files but keeps patches and other uploads at 50 MB", async () => {
    const MB = 1024 * 1024;
    const start = (fileName: string, fileType: string, fileSize: number, purpose: string) => startUpload(json({ fileName, fileType, fileSize, purpose, issueId: "issue-1" }));
    expect((await start("demo.zip", "application/zip", 100 * MB, "DELIVERY")).status).toBe(200);
    expect((await start("logs.zip", "application/zip", 100 * MB, "EVIDENCE")).status).toBe(200);
    const tooBig = await start("demo.zip", "application/zip", 100 * MB + 1, "DELIVERY");
    expect(tooBig.status).toBe(400);
    expect((await tooBig.json()).error).toBe("File must be 100 MB or smaller");
    const bigPatch = await start("fix.patch", "text/x-patch", 50 * MB + 1, "DELIVERY");
    expect(bigPatch.status).toBe(400);
    expect((await bigPatch.json()).error).toBe("File must be 50 MB or smaller");
    expect((await startUpload(json({ fileName: "a.png", fileType: "image/png", fileSize: 50 * MB + 1, purpose: "ISSUE_IMAGE" }))).status).toBe(400);
  });

  it("hashes a delivery upload without loading the whole file into memory", async () => {
    state.attachment = { ...state.attachment!, purpose: "DELIVERY" };
    const { readObject } = await import("@/lib/storage");
    vi.mocked(readObject).mockClear();
    const response = await completeUpload(json({ attachmentId: "att-1" }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ attachmentId: "att-1", sha256 });
    expect(readObject).not.toHaveBeenCalled();
  });

  it("refuses chat purposes, which travel through the socket, and oversized avatars", async () => {
    expect((await startUpload(json({ fileName: "a.png", fileType: "image/png", fileSize: 10, purpose: "CHAT" }))).status).toBe(400);
    expect((await startUpload(json({ fileName: "a.png", fileType: "image/png", fileSize: 6 * 1024 * 1024, purpose: "AVATAR" }))).status).toBe(400);
  });

  it("accepts PDF, PNG and JPG credential evidence up to 5 MB without a task", async () => {
    for (const [fileName, fileType] of [["proof.pdf", "application/pdf"], ["proof.PNG", "image/png"], ["proof.jpg", "image/jpeg"], ["proof.jpeg", "image/jpeg"]]) {
      expect((await startUpload(json({ fileName, fileType, fileSize: 5 * 1024 * 1024, purpose: "CREDENTIAL" }))).status).toBe(200);
    }
    expect(state.db.attachmentCreate?.mock.calls[0]?.[0].data).toMatchObject({ purpose: "CREDENTIAL", issueId: null, uploaderId: "client-1" });
    expect((await startUpload(json({ fileName: "proof.zip", fileType: "application/zip", fileSize: 10, purpose: "CREDENTIAL" }))).status).toBe(400);
    expect((await startUpload(json({ fileName: "proof.pdf", fileType: "application/pdf", fileSize: 5 * 1024 * 1024 + 1, purpose: "CREDENTIAL" }))).status).toBe(400);
  });

  it.each([["virus.exe", "application/pdf"], ["proof.pdf.exe", "application/pdf"], ["proof.png", "application/pdf"], ["proof", "image/png"]])("refuses credential file name %s declared as %s", async (fileName, fileType) => {
    expect((await startUpload(json({ fileName, fileType, fileSize: 10, purpose: "CREDENTIAL" }))).status).toBe(400);
    expect(state.db.attachmentCreate).not.toHaveBeenCalled();
  });

  it.each([
    ["application/pdf", "MZ\x90\x00 program"],
    ["application/pdf", "<html><script>alert(1)</script></html>"],
    ["application/pdf", "\x89PNG\r\n\x1a\n"],
    ["image/png", "not an image"],
    ["image/jpeg", "%PDF-1.7"],
  ])("rejects credential evidence declared as %s with other content", async (fileMime, content) => {
    state.stored = Buffer.from(content, "latin1");
    state.attachment = pending({ purpose: "CREDENTIAL", fileMime, fileSize: state.stored.byteLength });
    const response = await completeUpload(json({ attachmentId: "att-1" }));
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ code: "FILE_CONTENT_MISMATCH" });
    expect(state.db.attachmentUpdate?.mock.calls.at(-1)?.[0].data).toEqual({ status: "REJECTED" });
  });

  it.each([
    ["application/pdf", "%PDF-1.7\n%%EOF"],
    ["image/png", "\x89PNG\r\n\x1a\n data"],
    ["image/jpeg", "\xff\xd8\xff\xe0 data"],
  ])("completes credential evidence whose content is really %s", async (fileMime, content) => {
    state.stored = Buffer.from(content, "latin1");
    state.attachment = pending({ purpose: "CREDENTIAL", fileMime, fileSize: state.stored.byteLength });
    expect((await completeUpload(json({ attachmentId: "att-1" }))).status).toBe(200);
  });

  it("completes an upload whose bytes match, records the SHA-256 and marks it ATTACHED", async () => {
    const response = await completeUpload(json({ attachmentId: "att-1" }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ attachmentId: "att-1", sha256 });
    expect(state.db.attachmentUpdate?.mock.calls[0]?.[0]).toMatchObject({ where: { id: "att-1" }, data: { sha256, status: "ATTACHED" } });
  });

  it("keeps the attachment PENDING when the stored size does not match", async () => {
    state.stored = new TextEncoder().encode("short");
    const response = await completeUpload(json({ attachmentId: "att-1" }));
    expect(response.status).toBe(400);
    expect(state.db.attachmentUpdate).not.toHaveBeenCalled();
  });

  it("refuses to complete someone else's upload with 403", async () => {
    state.user = { id: "dev-1", role: "DEVELOPER", isBanned: false };
    const response = await completeUpload(json({ attachmentId: "att-1" }));
    expect(response.status).toBe(403);
    expect(state.db.attachmentUpdate).not.toHaveBeenCalled();
  });

  it("sets the avatar on the user when an avatar upload completes", async () => {
    state.attachment = pending({ purpose: "AVATAR", fileMime: "image/png" });
    const response = await completeUpload(json({ attachmentId: "att-1" }));
    expect(response.status).toBe(200);
    expect(state.db.userUpdate?.mock.calls[0]?.[0]).toMatchObject({ where: { id: "client-1" }, data: { avatar: "http://localhost/api/uploads?key=client-1%2Fabc-file.png" } });
  });

  it("returns 503 in production when S3 is not configured", async () => {
    vi.stubEnv("NODE_ENV", "production");
    expect((await startUpload(json({ fileName: "a.png", fileType: "image/png", fileSize: 10, purpose: "ISSUE_IMAGE" }))).status).toBe(503);
    expect((await completeUpload(json({ attachmentId: "att-1" }))).status).toBe(503);
  });
});

it.each(["", "application/octet-stream"])("accepts UTF-8 source with generic MIME %j without loosening other purposes", async fileType => {
  Object.assign(state.issue!, { status: "OPEN" });
  const request = { fileName: "main.ts", fileType, fileSize: bytes.length, purpose: "SOURCE", issueId: "issue-1" };
  expect((await startUpload(json(request))).status).toBe(200);
  expect(state.db.attachmentCreate?.mock.calls.at(-1)?.[0].data.fileMime).toBe("text/plain");
  expect((await startUpload(json({ ...request, purpose: "DELIVERY" }))).status).toBe(400);
  state.attachment = pending({ purpose: "SOURCE", fileName: "main.ts", fileMime: "text/plain" });
  expect((await completeUpload(json({ attachmentId: "att-1" }))).status).toBe(200);
});
it("rejects forged source archive content without exposing bytes", async () => {
  state.attachment = pending({ purpose: "SOURCE", fileName: "payload.zip", fileMime: "application/zip" });
  const response = await completeUpload(json({ attachmentId: "att-1" }));
  expect(response.status).toBe(422);
  expect(state.db.attachmentUpdate?.mock.calls.at(-1)?.[0].data).toEqual({ status: "REJECTED" });
  expect(await response.text()).not.toContain("hello delivery");
});

it("bounds streamed local source uploads by the announced size", async () => {
  state.attachment = pending({ purpose: "SOURCE", fileName: "main.ts", fileMime: "text/plain", fileSize: 3 });
  const request = new Request("http://localhost/api/uploads?key=client-1%2Ffile-main.ts", { method: "PUT", headers: { "content-type": "application/octet-stream" }, body: "four" });
  expect((await putUpload(request)).status).toBe(413);
});
