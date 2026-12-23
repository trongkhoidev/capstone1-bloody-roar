// @vitest-environment node
import { randomBytes } from "node:crypto";
import { prisma, type User } from "@bloody-roar/database";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execute, loadSchema } from "./graphql-execute";

const fields = "id kind title issuer status evidenceUrl evidenceFile { fileName fileUrl fileSize sha256 }";
const submit = `mutation($url: String, $file: ID) {
  submitCredential(kind: CERTIFICATION, title: "Cloud Developer", issuer: "Example Academy", evidenceUrl: $url, attachmentId: $file) { credential { ${fields} } profileScore }
}`;
const update = `mutation($id: ID!, $title: String!, $url: String, $file: ID) {
  updateCredential(id: $id, kind: CERTIFICATION, title: $title, issuer: "Example Academy", evidenceUrl: $url, attachmentId: $file) { ${fields} }
}`;
const remove = `mutation($id: ID!) { deleteCredential(id: $id) { id profileScore } }`;
const profile = `query($id: ID!) { user(id: $id) { profileScore reputationScore credentials { ${fields} } } }`;
const as = (user: User | null, query: string, vars: Record<string, unknown> = {}) => execute(query, { user, db: prisma }, vars);
const wallet = () => `0x${randomBytes(20).toString("hex")}`;

describe.skipIf(!process.env.TEST_DATABASE_URL)("self-reported credentials", () => {
  const users: User[] = [];
  const createUser = async (data: { name?: string; reputationScore?: number; role?: User["role"] } = {}) => {
    const user = await prisma.user.create({ data: { walletAddress: wallet(), ...data } });
    users.push(user);
    return user;
  };

  beforeAll(async () => {
    assertTestDatabase(process.env.TEST_DATABASE_URL);
    await loadSchema();
  }, 60_000);

  afterAll(async () => {
    await prisma.attachment.deleteMany({ where: { uploaderId: { in: users.map(({ id }) => id) } } });
    await prisma.user.deleteMany({ where: { id: { in: users.map(({ id }) => id) } } });
    await prisma.$disconnect();
  });

  it("publishes a credential without evidence and scores it immediately", async () => {
    const owner = await createUser();
    const created = await as(owner, submit);
    expect(created.errors).toBeUndefined();
    expect(created.data?.submitCredential).toMatchObject({
      credential: { status: "SELF_REPORTED", evidenceUrl: null }, profileScore: 0.1,
    });
    expect((await as(null, profile, { id: owner.id })).data?.user).toMatchObject({
      profileScore: 0.1, reputationScore: 0,
      credentials: [{ title: "Cloud Developer", status: "SELF_REPORTED", evidenceUrl: null }],
    });
  });

  it("counts live credentials up to ten and keeps search ordered by review score", async () => {
    const name = wallet();
    const owner = await createUser({ name, reputationScore: 4 });
    const higherRated = await createUser({ name, reputationScore: 4.5 });
    const ids: string[] = [];
    const scores: number[] = [];
    for (const result of await Promise.all(Array.from({ length: 11 }, () => as(owner, submit)))) {
      expect(result.errors).toBeUndefined();
      const payload = result.data?.submitCredential as { credential: { id: string }; profileScore: number };
      ids.push(payload.credential.id);
      scores.push(payload.profileScore);
    }
    expect(scores.sort((a, b) => a - b)).toEqual([0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1]);
    const read = () => as(null, profile, { id: owner.id });
    expect((await read()).data?.user).toMatchObject({ profileScore: 1 });
    expect((await read()).data?.user).toHaveProperty("credentials.length", 11);
    const search = await as(null, `query($name: String!) {
      searchUsers(query: $name) { id profileScore reputationScore }
    }`, { name });
    expect(search.errors).toBeUndefined();
    expect(search.data?.searchUsers).toEqual([
      { id: higherRated.id, profileScore: 0, reputationScore: 4.5 },
      { id: owner.id, profileScore: 1, reputationScore: 4 },
    ]);
    expect((await as(owner, remove, { id: ids[0] })).data).toEqual({ deleteCredential: { id: ids[0], profileScore: 1 } });
    expect((await read()).data?.user).toMatchObject({ profileScore: 1 });
    expect((await as(owner, remove, { id: ids[1] })).data).toEqual({ deleteCredential: { id: ids[1], profileScore: 0.9 } });
    expect((await read()).data?.user).toMatchObject({ profileScore: 0.9 });
  });

  it("shows evidence to everyone and protects writes from other users, including admins", async () => {
    const owner = await createUser();
    const admin = await createUser({ role: "ADMIN" });
    const url = "https://example.com/diploma";
    const created = await as(owner, submit, { url });
    expect(created.errors).toBeUndefined();
    const { credential: { id } } = created.data?.submitCredential as { credential: { id: string } };
    for (const viewer of [null, admin]) {
      expect((await as(viewer, profile, { id: owner.id })).data?.user).toMatchObject({
        credentials: [{ id, evidenceUrl: url }],
      });
    }
    expect((await as(admin, update, { id, title: "Someone else's edit" })).errors?.[0]?.extensions?.code).toBe("NOT_FOUND");
    expect((await as(admin, remove, { id })).errors?.[0]?.extensions?.code).toBe("NOT_FOUND");
    expect((await as(null, remove, { id })).errors?.[0]?.extensions?.code).toBe("UNAUTHORIZED");
    expect((await as(owner, profile, { id: owner.id })).data?.user).toMatchObject({
      credentials: [{ id, title: "Cloud Developer", evidenceUrl: url }],
    });
    expect((await as(owner, update, { id, title: "Owner edit" })).data?.updateCredential).toMatchObject({
      title: "Owner edit", evidenceUrl: null, status: "SELF_REPORTED",
    });
    for (const invalid of ["http://example.com", "not-a-url", "https://", "https://user:pass@example.com",
      "https://abc", "https://localhost/cert", "https://app.localhost/cert", "https://printer.local/cert", "https://db.internal/cert",
      "https://127.0.0.1/cert", "https://0x7f.1/cert", "https://169.254.169.254/latest", "https://[::1]/cert", "https://example.123"]) {
      expect((await as(owner, submit, { url: invalid })).errors?.[0]?.extensions?.code).toBe("BAD_USER_INPUT");
    }
    for (const valid of ["https://www.coursera.org/verify/ABC", "https://chứngchỉ.vn/abc", "https://example.com:8443/cert"]) {
      expect((await as(owner, submit, { url: valid })).errors).toBeUndefined();
    }
    expect((await as(owner, submit.replace('issuer: "Example Academy"', 'issuer: " "'))).errors?.[0]?.extensions?.code).toBe("BAD_USER_INPUT");
    expect((await as(owner, submit.replace('title: "Cloud Developer"', 'title: " "'))).errors?.[0]?.extensions?.code).toBe("BAD_USER_INPUT");
    expect((await as(owner, submit.replace("kind: CERTIFICATION", "kind: CERTIFICATION, status: VERIFIED"))).errors?.[0]?.extensions?.code).toBe("GRAPHQL_VALIDATION_FAILED");
    expect((await as(owner, 'mutation { updateProfile(input: { profileScore: 1, reputationScore: 5 }) { id } }')).errors?.[0]?.extensions?.code).toBe("GRAPHQL_VALIDATION_FAILED");
    expect((await as(owner, 'query { adminCredentials { id } }')).errors?.[0]?.extensions?.code).toBe("GRAPHQL_VALIDATION_FAILED");
    expect((await as(admin, 'mutation { reviewCredential(id: "any", decision: VERIFIED) { id } }')).errors?.[0]?.extensions?.code).toBe("GRAPHQL_VALIDATION_FAILED");
  });

  it("attaches the owner's own uploaded file as evidence and shows it to everyone", async () => {
    const owner = await createUser();
    const other = await createUser();
    const upload = (uploaderId: string, data: { purpose?: "CREDENTIAL" | "AVATAR"; status?: "ATTACHED" | "PENDING" } = {}) => prisma.attachment.create({ data: {
      uploaderId, fileName: "diploma.pdf", fileUrl: `http://localhost/api/uploads?key=${uploaderId}%2F${wallet()}-diploma.pdf`,
      fileSize: 2048, fileMime: "application/pdf", sha256: "a".repeat(64), purpose: "CREDENTIAL", status: "ATTACHED", ...data,
    } });
    const file = await upload(owner.id);
    const created = await as(owner, submit, { file: file.id });
    expect(created.errors).toBeUndefined();
    expect(created.data?.submitCredential).toMatchObject({
      credential: { status: "SELF_REPORTED", evidenceUrl: null, evidenceFile: { fileName: "diploma.pdf", fileUrl: file.fileUrl, fileSize: 2048, sha256: "a".repeat(64) } },
      profileScore: 0.1,
    });
    const { credential: { id } } = created.data?.submitCredential as { credential: { id: string } };
    expect((await as(null, profile, { id: owner.id })).data?.user).toMatchObject({
      credentials: [{ id, evidenceFile: { fileName: "diploma.pdf", sha256: "a".repeat(64) } }],
    });

    expect((await as(owner, submit, { file: file.id })).errors?.[0]?.extensions?.code).toBe("CONFLICT");
    for (const refused of [await upload(other.id), await upload(owner.id, { purpose: "AVATAR" }), await upload(owner.id, { status: "PENDING" })]) {
      expect((await as(owner, submit, { file: refused.id })).errors?.[0]?.extensions?.code).toBe("BAD_USER_INPUT");
    }
    expect((await as(owner, submit, { file: "missing" })).errors?.[0]?.extensions?.code).toBe("BAD_USER_INPUT");

    const replacement = await upload(owner.id);
    expect((await as(owner, update, { id, title: "Cloud Developer", file: replacement.id })).data?.updateCredential).toMatchObject({
      evidenceFile: { fileUrl: replacement.fileUrl },
    });
    expect((await as(owner, update, { id, title: "Cloud Developer" })).data?.updateCredential).toMatchObject({ evidenceFile: null });
  });

  it("keeps inactive legacy records private and removes verification when evidence changes", async () => {
    const owner = await createUser();
    const data = { developerId: owner.id, kind: "CERTIFICATION", title: "Cloud Developer", issuer: "Example Academy" } as const;
    const verified = await prisma.credential.create({ data: {
      ...data, status: "VERIFIED", evidenceUrl: "https://example.com/old", reviewedAt: new Date(), reviewedById: "legacy-reviewer",
    } });
    const rejected = await prisma.credential.create({ data: { ...data, status: "REJECTED" } });
    const revoked = await prisma.credential.create({ data: { ...data, status: "REVOKED" } });
    const privateProfile = profile.replace("credentials {", "credentials(includeUnverified: true) {");
    expect((await as(owner, privateProfile, { id: owner.id })).data?.user).toMatchObject({
      credentials: expect.arrayContaining([expect.objectContaining({ id: verified.id, evidenceUrl: "https://example.com/old" })]),
    });
    expect((await as(null, privateProfile, { id: owner.id })).data?.user).toMatchObject({
      profileScore: 0.1, credentials: [{ id: verified.id, status: "VERIFIED", evidenceUrl: null }],
    });
    expect((await as(owner, privateProfile, { id: owner.id })).data?.user).toHaveProperty("credentials.length", 3);
    const edit = (id: string, url: string) => as(owner, update, { id, title: data.title, url });
    expect((await edit(verified.id, "https://example.com/old")).data?.updateCredential).toMatchObject({ status: "VERIFIED" });
    await as(owner, update, { id: verified.id, title: "Cloud Developer II", url: "https://example.com/old" });
    expect((await as(null, profile, { id: owner.id })).data?.user).toMatchObject({ credentials: [{ id: verified.id, evidenceUrl: null }] });
    expect((await edit(verified.id, "https://example.com/new")).data?.updateCredential).toMatchObject({ status: "SELF_REPORTED" });
    expect((await edit(rejected.id, "https://example.com/rejected")).data?.updateCredential).toMatchObject({ status: "REJECTED" });
    expect((await edit(revoked.id, "https://example.com/revoked")).data?.updateCredential).toMatchObject({ status: "REVOKED" });
    expect((await as(null, profile, { id: owner.id })).data?.user).toMatchObject({
      profileScore: 0.1, credentials: [{ id: verified.id, status: "SELF_REPORTED", evidenceUrl: "https://example.com/new" }],
    });
  });
});
