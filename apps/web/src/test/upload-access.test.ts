// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  user: null as null | { id: string; role: string; isBanned: boolean },
  attachment: null as unknown,
  dispute: null as unknown,
  official: [] as Array<{ key: string; sha256: string }>,
  log: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ tokenFromRequest: () => (state.user ? "token" : null), verifyJWT: async () => state.user }));
vi.mock("@bloody-roar/database", () => ({
  prisma: {
    attachment: { findFirst: async () => state.attachment },
    dispute: { findUnique: async () => state.dispute },
    adminLog: { create: state.log },
  },
}));
vi.mock("@bloody-roar/shared/dispute/evidence", () => ({ officialEvidence: async () => [{ manifest: { files: state.official } }] }));
vi.mock("@/lib/storage", () => ({ getS3Storage: () => null, localUploadPath: () => ({ destination: "/test/file" }) }));
vi.mock("node:fs/promises", () => ({ mkdir: vi.fn(), writeFile: vi.fn(), readFile: async () => Buffer.from("bytes") }));
import { GET } from "../app/api/uploads/route";

const people = {
  guest: null,
  outsider: { id: "outsider-1", role: "DEVELOPER", isBanned: false },
  client: { id: "client-1", role: "CLIENT", isBanned: false },
  developer: { id: "dev-1", role: "DEVELOPER", isBanned: false },
  admin: { id: "admin-1", role: "ADMIN", isBanned: false },
};
type Who = keyof typeof people;

const issue = (hiddenAt: Date | null = null) => ({ id: "issue-1", clientId: "client-1", developerId: "dev-1", status: "IN_PROGRESS", hiddenAt });
const attachment = (purpose: string | null, linked: { issue?: unknown; message?: unknown; issueId?: string | null; messageId?: string | null }) => ({
  id: "att-1",
  purpose,
  uploaderId: "client-1",
  fileName: "file.png",
  fileMime: "image/png",
  fileUrl: "http://localhost/api/uploads?key=client-1%2Ffile.png",
  sha256: "a".repeat(64),
  issueId: linked.issueId ?? null,
  messageId: linked.messageId ?? null,
  issue: linked.issue ?? null,
  message: linked.message ?? null,
});

async function download(who: Who) {
  state.user = people[who];
  const response = await GET(new Request("http://localhost/api/uploads?key=client-1%2Ffile.png"));
  return response.status;
}

beforeEach(() => {
  state.log.mockReset();
  state.log.mockResolvedValue({});
  state.dispute = null;
  state.official = [];
});

describe("attachment download rules by purpose", () => {
  it("lets everyone, guests included, download avatars", async () => {
    state.attachment = attachment("AVATAR", {});
    for (const who of Object.keys(people) as Who[]) expect(await download(who)).toBe(200);
  });

  it("lets everyone download evidence of a public credential, and only the uploader and admins otherwise", async () => {
    state.attachment = { ...attachment("CREDENTIAL", {}), credential: { evidencePublic: true, status: "SELF_REPORTED" } };
    for (const who of Object.keys(people) as Who[]) expect(await download(who)).toBe(200);

    for (const credential of [null, { evidencePublic: false, status: "SELF_REPORTED" }, { evidencePublic: true, status: "REJECTED" }, { evidencePublic: true, status: "REVOKED" }]) {
      state.attachment = { ...attachment("CREDENTIAL", {}), credential };
      expect(await download("guest")).toBe(401);
      expect(await download("outsider")).toBe(403);
      expect(await download("client")).toBe(200);
      expect(await download("admin")).toBe(200);
    }
  });

  it("shows issue images to everyone while the task is visible, and to participants and admins once hidden", async () => {
    state.attachment = attachment("ISSUE_IMAGE", { issueId: "issue-1", issue: issue() });
    for (const who of Object.keys(people) as Who[]) expect(await download(who)).toBe(200);

    state.attachment = attachment("ISSUE_IMAGE", { issueId: "issue-1", issue: issue(new Date()) });
    expect(await download("guest")).toBe(401);
    expect(await download("outsider")).toBe(403);
    expect(await download("client")).toBe(200);
    expect(await download("developer")).toBe(200);
    expect(await download("admin")).toBe(200);
  });

  it("keeps delivery files to the client and developer of the task", async () => {
    state.attachment = attachment("DELIVERY", { issueId: "issue-1", issue: issue() });
    expect(await download("guest")).toBe(401);
    expect(await download("outsider")).toBe(403);
    expect(await download("client")).toBe(200);
    expect(await download("developer")).toBe(200);
    expect(await download("admin")).toBe(403);
    state.dispute = { id: "dispute-1" };
    expect(await download("admin")).toBe(403);
    state.attachment = attachment("DELIVERY", { issueId: "issue-1", issue: { ...issue(), status: "DISPUTED" } });
    expect(await download("admin")).toBe(200);
    expect(state.log).toHaveBeenCalledWith({ data: { adminId: "admin-1", action: "view_delivery", target: "issue", targetId: "issue-1", details: { attachmentId: "att-1" } } });
  });

  it("opens evidence to its uploader, and to the other party and admins only once it is in the official record, and audits the admin view", async () => {
    state.attachment = attachment("EVIDENCE", { issueId: "issue-1", issue: issue() });
    expect(await download("guest")).toBe(401);
    expect(await download("outsider")).toBe(403);
    expect(await download("client")).toBe(200);
    expect(await download("developer")).toBe(403);
    expect(await download("admin")).toBe(403);

    state.dispute = { id: "dispute-1" };
    expect(await download("developer")).toBe(403);
    expect(await download("admin")).toBe(403);

    const { fileUrl, sha256 } = attachment("EVIDENCE", {});
    state.official = [{ key: fileUrl, sha256: "b".repeat(64) }];
    expect(await download("developer")).toBe(403);
    expect(await download("admin")).toBe(403);

    state.official = [{ key: fileUrl, sha256 }];
    expect(await download("developer")).toBe(200);
    expect(await download("outsider")).toBe(403);
    expect(await download("admin")).toBe(200);
    expect(state.log).toHaveBeenCalledWith({
      data: { adminId: "admin-1", action: "view_evidence", target: "issue", targetId: "issue-1", details: { attachmentId: "att-1" } },
    });
  });

  it("applies the chat rules to chat attachments: participants read while the task is open, admins only during a dispute", async () => {
    const chatIssue = issue();
    state.attachment = attachment(null, { messageId: "msg-1", message: { issue: chatIssue } });
    expect(await download("guest")).toBe(401);
    expect(await download("outsider")).toBe(403);
    expect(await download("client")).toBe(200);
    expect(await download("developer")).toBe(200);
    expect(await download("admin")).toBe(403);

    state.attachment = attachment(null, { messageId: "msg-1", message: { issue: { ...chatIssue, status: "DISPUTED" } } });
    expect(await download("admin")).toBe(200);
  });

  it("hides a pending avatar upload from guests and other users", async () => {
    state.attachment = { ...attachment("AVATAR", {}), status: "PENDING" };
    expect(await download("guest")).toBe(404);
    expect(await download("outsider")).toBe(404);
  });

  it("lets the uploader see their own pending upload", async () => {
    state.attachment = { ...attachment("AVATAR", {}), status: "PENDING" };
    expect(await download("client")).toBe(200);
  });
});

it("never serves raw SOURCE attachments, including to owner or developer", async () => {
  state.attachment = attachment("SOURCE", { issueId: "issue-1", issue: issue() });
  for (const who of ["client", "developer", "admin", "outsider"] as Who[]) expect(await download(who)).toBe(403);
});
