// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  user: null as null | { id: string; role: string; isBanned: boolean },
  attachment: null as unknown,
  s3: false,
}));

vi.mock("@/lib/auth", () => ({ tokenFromRequest: () => "token", verifyJWT: async () => state.user }));
vi.mock("@bloody-roar/database", () => ({ prisma: { attachment: { findFirst: async () => state.attachment } } }));
vi.mock("@/lib/storage", async () => {
  const { S3Client } = await import("@aws-sdk/client-s3");
  return {
    getS3Storage: () =>
      state.s3
        ? { bucket: "bucket", client: new S3Client({ region: "us-east-1", credentials: { accessKeyId: "a", secretAccessKey: "b" } }) }
        : null,
    localUploadPath: () => ({ destination: "/test/file" }),
  };
});
vi.mock("node:fs/promises", () => ({ mkdir: vi.fn(), writeFile: vi.fn(), readFile: async () => Buffer.from("bytes") }));
import { GET } from "../app/api/uploads/route";

const member = { id: "dev-1", role: "DEVELOPER", isBanned: false };
const outsider = { id: "outsider-1", role: "DEVELOPER", isBanned: false };
const room = {
  kind: "ISSUE_WORK",
  issue: { id: "issue-1", clientId: "client-1", developerId: "dev-1", status: "IN_PROGRESS" },
  application: null,
  participants: [{ userId: "client-1", role: "CLIENT" }, { userId: "dev-1", role: "DEVELOPER" }],
};
const chatFile = (fileMime: string, over: Record<string, unknown> = {}) => ({
  id: "att-1",
  purpose: "CHAT",
  status: "ATTACHED",
  uploaderId: "client-1",
  fileName: "my file.bin",
  fileMime,
  sha256: "a".repeat(64),
  fileUrl: "http://localhost/api/uploads?key=client-1%2Ffile.bin",
  issueId: "issue-1",
  messageId: "msg-1",
  issue: null,
  conversation: null,
  message: { issue: room.issue, conversation: room },
  ...over,
});
const get = () => GET(new Request("http://localhost/api/uploads?key=client-1%2Ffile.bin"));

beforeEach(() => {
  state.user = member;
  state.s3 = false;
});

describe("chat file download", () => {
  it("refuses a user outside the room", async () => {
    state.user = outsider;
    state.attachment = chatFile("application/pdf");
    expect((await get()).status).toBe(403);
  });

  it("hides a recalled message's file from the room but keeps it for admins", async () => {
    state.attachment = chatFile("application/pdf", { message: { isDeleted: true, issue: room.issue, conversation: room } });
    for (const user of [member, { ...member, id: "client-1", role: "CLIENT" }]) {
      state.user = user;
      expect((await get()).status).toBe(404);
    }
    const disputed = { ...room, issue: { ...room.issue, status: "DISPUTED" } };
    state.attachment = chatFile("application/pdf", { message: { isDeleted: true, issue: disputed.issue, conversation: disputed } });
    state.user = { id: "admin-1", role: "ADMIN", isBanned: false };
    expect((await get()).status).toBe(200);
  });

  it("sends a chat PDF as an attachment", async () => {
    state.attachment = chatFile("application/pdf");
    const response = await get();
    expect(response.headers.get("Content-Type")).toBe("application/octet-stream");
    expect(response.headers.get("Content-Disposition")).toBe('attachment; filename="my_file.bin"');
  });

  it.each(["image/png", "image/jpeg", "image/gif", "image/webp"])("shows a verified chat %s inline with nosniff", async (mime) => {
    state.attachment = chatFile(mime);
    const response = await get();
    expect(response.headers.get("Content-Type")).toBe(mime);
    expect(response.headers.get("Content-Disposition")).toBe('inline; filename="my_file.bin"');
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });

  it("keeps SVG, non-chat images, unscanned and legacy chat images as attachments", async () => {
    for (const file of [
      chatFile("image/svg+xml"),
      chatFile("image/png", { purpose: "DELIVERY", issue: room.issue, message: null, conversation: null }),
      chatFile("image/png", { sha256: null }),
      chatFile("image/png", { status: "PENDING" }),
    ]) {
      state.attachment = file;
      state.user = { ...member, id: "client-1", role: "CLIENT" };
      const response = await get();
      expect(response.headers.get("Content-Type")).toBe("application/octet-stream");
      expect(response.headers.get("Content-Disposition")).toMatch(/^attachment;/);
    }
  });

  it("signs the S3 URL for 60 seconds with the type and disposition pinned", async () => {
    state.s3 = true;
    for (const [mime, type, disposition] of [
      ["image/png", "image/png", 'inline; filename="my_file.bin"'],
      ["application/pdf", "application/octet-stream", 'attachment; filename="my_file.bin"'],
    ] as const) {
      state.attachment = chatFile(mime);
      const location = new URL((await get()).headers.get("Location")!);
      expect(location.searchParams.get("X-Amz-Expires")).toBe("60");
      expect(location.searchParams.get("response-content-type")).toBe(type);
      expect(location.searchParams.get("response-content-disposition")).toBe(disposition);
    }
  });
});
