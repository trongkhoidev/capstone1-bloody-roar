// @vitest-environment node
import { randomBytes } from "node:crypto";
import { prisma, type User } from "@bloody-roar/database";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execute, loadSchema } from "./graphql-execute";

const fields = "id kind title issuer status evidenceUrl";
const submit = `mutation($url: String) {
  submitCredential(kind: CERTIFICATION, title: "Cloud Developer", issuer: "Example Academy", evidenceUrl: $url) { credential { ${fields} } profileScore }
}`;
const update = `mutation($id: ID!, $title: String!, $url: String) {
  updateCredential(id: $id, kind: CERTIFICATION, title: $title, issuer: "Example Academy", evidenceUrl: $url) { ${fields} }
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

  it("protects private evidence and writes from other users, including admins", async () => {
    const owner = await createUser();
    const admin = await createUser({ role: "ADMIN" });
    const url = "https://example.com/diploma";
    const created = await as(owner, submit, { url });
    expect(created.errors).toBeUndefined();
    const { credential: { id } } = created.data?.submitCredential as { credential: { id: string } };
    for (const viewer of [null, admin]) {
      expect((await as(viewer, profile, { id: owner.id })).data?.user).toMatchObject({
        credentials: [{ id, evidenceUrl: null }],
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
    for (const invalid of ["http://example.com", "not-a-url", "https://", "https://user:pass@example.com"]) {
      expect((await as(owner, submit, { url: invalid })).errors?.[0]?.extensions?.code).toBe("BAD_USER_INPUT");
    }
    expect((await as(owner, submit.replace('issuer: "Example Academy"', 'issuer: " "'))).errors?.[0]?.extensions?.code).toBe("BAD_USER_INPUT");
    expect((await as(owner, submit.replace('title: "Cloud Developer"', 'title: " "'))).errors?.[0]?.extensions?.code).toBe("BAD_USER_INPUT");
    expect((await as(owner, submit.replace("kind: CERTIFICATION", "kind: CERTIFICATION, status: VERIFIED"))).errors?.[0]?.extensions?.code).toBe("GRAPHQL_VALIDATION_FAILED");
    expect((await as(owner, 'mutation { updateProfile(input: { profileScore: 1, reputationScore: 5 }) { id } }')).errors?.[0]?.extensions?.code).toBe("GRAPHQL_VALIDATION_FAILED");
    expect((await as(owner, 'query { adminCredentials { id } }')).errors?.[0]?.extensions?.code).toBe("FORBIDDEN");
    expect((await as(owner, `mutation { reviewCredential(id: "${id}", decision: VERIFIED) { id } }`)).errors?.[0]?.extensions?.code).toBe("FORBIDDEN");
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
    expect((await as(null, privateProfile, { id: owner.id })).data?.user).toMatchObject({
      profileScore: 0.2, credentials: [{ id: verified.id, status: "VERIFIED", evidenceUrl: null }],
    });
    expect((await as(owner, privateProfile, { id: owner.id })).data?.user).toHaveProperty("credentials.length", 3);
    const edit = (id: string, url: string) => as(owner, update, { id, title: data.title, url });
    expect((await edit(verified.id, "https://example.com/old")).data?.updateCredential).toMatchObject({ status: "VERIFIED" });
    expect((await edit(verified.id, "https://example.com/new")).data?.updateCredential).toMatchObject({ status: "SELF_REPORTED" });
    expect((await edit(rejected.id, "https://example.com/rejected")).data?.updateCredential).toMatchObject({ status: "REJECTED" });
    expect((await edit(revoked.id, "https://example.com/revoked")).data?.updateCredential).toMatchObject({ status: "REVOKED" });
    expect((await as(null, profile, { id: owner.id })).data?.user).toMatchObject({
      profileScore: 0.1, credentials: [{ id: verified.id, status: "SELF_REPORTED", evidenceUrl: null }],
    });
  });
});

describe.skipIf(!process.env.TEST_DATABASE_URL)("certificate files and admin review", () => {
  const users: User[] = [];
  const createUser = async (role: User["role"] = "DEVELOPER") => {
    const user = await prisma.user.create({ data: { walletAddress: wallet(), role } });
    users.push(user);
    return user;
  };
  const upload = (owner: User, overrides: Record<string, unknown> = {}) => prisma.attachment.create({ data: {
    uploaderId: owner.id, fileName: "cert.pdf", fileUrl: `http://localhost/api/uploads?key=${owner.id}%2F${wallet()}-cert.pdf`,
    fileSize: 1200, fileMime: "application/pdf", purpose: "CREDENTIAL", status: "ATTACHED", sha256: "a".repeat(64), ...overrides,
  } });
  const fileFields = "id status rejectReason fileName fileSha256 fileUrl";
  const submitFile = `mutation($fileId: ID) {
    submitCredential(kind: CERTIFICATE, title: "AWS Developer", issuer: "Amazon", fileId: $fileId) { credential { ${fileFields} } profileScore }
  }`;
  const updateFile = `mutation($id: ID!, $title: String!, $fileId: ID) {
    updateCredential(id: $id, kind: CERTIFICATE, title: $title, issuer: "Amazon", fileId: $fileId) { ${fileFields} }
  }`;
  const queue = `query { adminCredentials { id status title developerId developerAddress fileName fileSha256 fileUrl } }`;
  const review = `mutation($id: ID!, $decision: CredentialReviewDecision!, $reason: String) {
    reviewCredential(id: $id, decision: $decision, reason: $reason) { id status rejectReason }
  }`;
  const mine = `query($id: ID!) { user(id: $id) { profileScore credentials(includeUnverified: true) { ${fileFields} } } }`;
  const publicView = `query($id: ID!) { user(id: $id) { profileScore credentials { id status fileName } } }`;
  const submitWith = async (owner: User) => {
    const file = await upload(owner);
    const result = await as(owner, submitFile, { fileId: file.id });
    expect(result.errors).toBeUndefined();
    return { file, ...(result.data?.submitCredential as { credential: { id: string }; profileScore: number }) };
  };

  beforeAll(async () => {
    assertTestDatabase(process.env.TEST_DATABASE_URL);
    await loadSchema();
  }, 60_000);

  afterAll(async () => {
    const ids = users.map(({ id }) => id);
    await prisma.adminLog.deleteMany({ where: { adminId: { in: ids } } });
    await prisma.notification.deleteMany({ where: { userId: { in: ids } } });
    await prisma.credential.deleteMany({ where: { developerId: { in: ids } } });
    await prisma.attachment.deleteMany({ where: { uploaderId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    await prisma.$disconnect();
  });

  it("keeps an uploaded certificate pending and private, then scores 0.2 once an admin approves it", async () => {
    const owner = await createUser();
    const admin = await createUser("ADMIN");
    const { file, credential, profileScore } = await submitWith(owner);
    expect(profileScore).toBe(0);
    expect(credential).toMatchObject({ status: "PENDING", rejectReason: null, fileName: "cert.pdf", fileSha256: "a".repeat(64), fileUrl: file.fileUrl });
    expect((await as(null, publicView, { id: owner.id })).data?.user).toEqual({ profileScore: 0, credentials: [] });

    const listed = await as(admin, queue);
    expect(listed.errors).toBeUndefined();
    expect(listed.data?.adminCredentials).toContainEqual({
      id: credential.id, status: "PENDING", title: "AWS Developer", developerId: owner.id, developerAddress: owner.walletAddress,
      fileName: "cert.pdf", fileSha256: "a".repeat(64), fileUrl: file.fileUrl,
    });

    const approved = await as(admin, review, { id: credential.id, decision: "VERIFIED" });
    expect(approved.data?.reviewCredential).toEqual({ id: credential.id, status: "VERIFIED", rejectReason: null });
    expect((await as(null, publicView, { id: owner.id })).data?.user).toEqual({
      profileScore: 0.2, credentials: [{ id: credential.id, status: "VERIFIED", fileName: null }],
    });
    expect(await prisma.credential.findUniqueOrThrow({ where: { id: credential.id } })).toMatchObject({ reviewedById: admin.id });
    expect(await prisma.adminLog.findFirst({ where: { adminId: admin.id, targetId: credential.id } })).toMatchObject({
      action: "verify_credential", target: "credential",
    });
    expect(await prisma.notification.findMany({ where: { userId: owner.id }, select: { type: true, title: true, body: true, link: true, actorId: true } })).toEqual([{
      type: "CREDENTIAL_REVIEWED", title: "Credential verified: AWS Developer", actorId: admin.id, link: "/profile#credentials",
      body: "An admin checked your certificate. It now counts 0.2 toward your profile score.",
    }]);
    expect((await as(admin, queue)).data?.adminCredentials).not.toContainEqual(expect.objectContaining({ id: credential.id }));
    expect((await as(admin, review, { id: credential.id, decision: "REJECTED", reason: "Too late" })).errors?.[0]?.extensions?.code).toBe("CONFLICT");
  });

  it("shows the rejection reason to the owner only and sends a new file back to review", async () => {
    const owner = await createUser();
    const admin = await createUser("ADMIN");
    const { credential } = await submitWith(owner);
    expect((await as(admin, review, { id: credential.id, decision: "REJECTED" })).errors?.[0]?.extensions?.code).toBe("BAD_USER_INPUT");
    const rejected = await as(admin, review, { id: credential.id, decision: "REJECTED", reason: "The name on the certificate does not match." });
    expect(rejected.data?.reviewCredential).toEqual({ id: credential.id, status: "REJECTED", rejectReason: "The name on the certificate does not match." });
    expect((await as(owner, mine, { id: owner.id })).data?.user).toMatchObject({
      profileScore: 0, credentials: [{ id: credential.id, status: "REJECTED", rejectReason: "The name on the certificate does not match." }],
    });
    expect((await as(null, publicView, { id: owner.id })).data?.user).toEqual({ profileScore: 0, credentials: [] });
    expect(await prisma.notification.findFirst({ where: { userId: owner.id }, select: { title: true, body: true } })).toEqual({
      title: "Credential not verified: AWS Developer",
      body: "Reason: The name on the certificate does not match. Edit the credential and upload a new file to send it back to review.",
    });

    const next = await upload(owner, { fileName: "cert-v2.pdf" });
    const resubmitted = await as(owner, updateFile, { id: credential.id, title: "AWS Developer", fileId: next.id });
    expect(resubmitted.data?.updateCredential).toMatchObject({ status: "PENDING", rejectReason: null, fileName: "cert-v2.pdf" });
  });

  it("sends a verified certificate back to review when its details change", async () => {
    const owner = await createUser();
    const admin = await createUser("ADMIN");
    const { credential } = await submitWith(owner);
    await as(admin, review, { id: credential.id, decision: "VERIFIED" });
    const same = await as(owner, updateFile, { id: credential.id, title: "AWS Developer" });
    expect(same.data?.updateCredential).toMatchObject({ status: "VERIFIED", fileName: "cert.pdf" });
    const edited = await as(owner, updateFile, { id: credential.id, title: "AWS Solutions Architect" });
    expect(edited.data?.updateCredential).toMatchObject({ status: "PENDING", fileName: "cert.pdf" });
    expect((await as(null, publicView, { id: owner.id })).data?.user).toMatchObject({ profileScore: 0 });
  });

  it("accepts only the owner's finished certificate upload, once", async () => {
    const owner = await createUser();
    const other = await createUser();
    const refused = async (fileId: string) => (await as(owner, submitFile, { fileId })).errors?.[0]?.extensions?.code;
    expect(await refused((await upload(other)).id)).toBe("BAD_USER_INPUT");
    expect(await refused((await upload(owner, { purpose: "AVATAR" })).id)).toBe("BAD_USER_INPUT");
    expect(await refused((await upload(owner, { status: "PENDING", sha256: null })).id)).toBe("BAD_USER_INPUT");
    const { file } = await submitWith(owner);
    expect(await refused(file.id)).toBe("CONFLICT");
  });

  it("keeps the review queue and decisions to admins", async () => {
    const owner = await createUser();
    const { credential } = await submitWith(owner);
    expect((await as(null, queue)).errors?.[0]?.extensions?.code).toBe("UNAUTHORIZED");
    expect((await as(owner, queue)).errors?.[0]?.extensions?.code).toBe("FORBIDDEN");
    expect((await as(owner, review, { id: credential.id, decision: "VERIFIED" })).errors?.[0]?.extensions?.code).toBe("FORBIDDEN");
    expect((await as(owner, mine, { id: owner.id })).data?.user).toMatchObject({ credentials: [{ id: credential.id, status: "PENDING" }] });
  });
});
