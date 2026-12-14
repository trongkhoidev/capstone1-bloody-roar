// @vitest-environment node
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@bloody-roar/database";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { execute, loadSchema } from "./graphql-execute";

describe.skipIf(!process.env.TEST_DATABASE_URL)("Source inventory on the test database", () => {
  let owner: Awaited<ReturnType<typeof prisma.user.create>>;
  let issueId = "", tokenId = "";
  const tree = [{ path: "src/sum.ts", size: 42 }];
  const query = `query($id: ID!) { issueSource(issueId: $id) { status fileTree { path size } } }`;

  beforeAll(async () => {
    assertTestDatabase(process.env.TEST_DATABASE_URL);
    await loadSchema();
    owner = await prisma.user.create({ data: { walletAddress: `0x${randomBytes(20).toString("hex")}`, role: "CLIENT" } });
    tokenId = (await prisma.token.create({ data: { name: "Source test", symbol: "SRC", address: `0x${randomBytes(20).toString("hex")}`, decimals: 6, chainId: 31337 } })).id;
    issueId = (await prisma.issue.create({ data: { title: "Source inventory", description: "Check snapshot metadata", category: "BUG_FIX", status: "OPEN", clientId: owner.id, tokenId, bountyAmount: "100", requiredSkills: [] } })).id;
    await prisma.sourceSnapshot.create({ data: { issueId, status: "READY", securityStatus: "PASSED", contentHash: "b".repeat(64), securityReport: { complete: true, version: "a".repeat(64), contentHash: "b".repeat(64), findings: [], engines: { gitleaks: "fixture", clamav: "fixture" }, issues: [], scanMs: 1 } } });
  }, 60_000);

  afterAll(async () => {
    if (issueId) await prisma.issue.deleteMany({ where: { id: issueId } });
    if (tokenId) await prisma.token.deleteMany({ where: { id: tokenId } });
    if (owner) await prisma.user.deleteMany({ where: { id: owner.id } });
    await prisma.$disconnect();
  });

  it("defaults to SQL NULL and distinguishes it from an empty JSON inventory", async () => {
    expect(await prisma.$queryRaw`SELECT "fileTree" IS NULL AS empty FROM source_snapshots WHERE "issueId" = ${issueId}`).toEqual([{ empty: true }]);
    await prisma.sourceSnapshot.update({ where: { issueId }, data: { fileTree: [] } });
    const result = await execute(query, { user: owner, db: prisma }, { id: issueId });
    expect(result.errors).toBeUndefined();
    expect(result.data?.issueSource).toEqual({ status: "READY", fileTree: [] });
  });

  it("persists metadata and returns it only to the owner through GraphQL", async () => {
    await prisma.sourceSnapshot.update({ where: { issueId }, data: { fileTree: tree } });
    for (const user of [owner, null, { id: "other-client", role: "CLIENT" }, { id: "dev", role: "DEVELOPER" }, { id: "admin", role: "ADMIN" }]) {
      const result = await execute(query, { user, db: prisma }, { id: issueId });
      expect(result.errors).toBeUndefined();
      expect(result.data?.issueSource).toEqual({ status: "READY", fileTree: user === owner ? tree : null });
    }
  });

  it("clears the previous inventory and invalidates the running worker when replacing the source", async () => {
    await prisma.sourceSnapshot.update({ where: { issueId }, data: { status: "PROCESSING", processingToken: "old-job" } });
    const result = await execute(`mutation($id: ID!) { setIssueSource(issueId: $id, repoUrl: "https://github.com/example/project") { status fileTree { path size } } }`, { user: owner, db: prisma }, { id: issueId });
    expect(result.errors).toBeUndefined();
    expect(result.data?.setIssueSource).toEqual({ status: "PENDING", fileTree: null });
    expect(await prisma.$queryRaw`SELECT "fileTree" IS NULL AS empty FROM source_snapshots WHERE "issueId" = ${issueId}`).toEqual([{ empty: true }]);
    expect(await prisma.sourceSnapshot.findUnique({ where: { issueId } })).toMatchObject({ processingToken: null });
  });

  it("returns the saved ZIP filename only to the owner", async () => {
    const attachment = await prisma.attachment.create({ data: {
      issueId, uploaderId: owner.id, fileName: "source.zip", fileUrl: "test/source.zip", fileSize: 42,
      fileMime: "application/zip", purpose: "SOURCE", status: "ATTACHED", sha256: "c".repeat(64),
    } });
    const mutation = `mutation($id: ID!, $file: ID!) { setIssueSource(issueId: $id, attachmentId: $file) { status archiveName } }`;
    const saved = await execute(mutation, { user: owner, db: prisma }, { id: issueId, file: attachment.id });
    expect(saved.errors).toBeUndefined();
    expect(saved.data?.setIssueSource).toEqual({ status: "PENDING", archiveName: "source.zip" });

    await prisma.sourceSnapshot.update({ where: { issueId }, data: { status: "READY", securityStatus: "PASSED", contentHash: "b".repeat(64), securityReport: { complete: true, version: "a".repeat(64), contentHash: "b".repeat(64), findings: [], engines: { gitleaks: "fixture", clamav: "fixture" }, issues: [], scanMs: 1 } } });
    const query = `query($id: ID!) { issueSource(issueId: $id) { archiveName } }`;
    for (const user of [owner, null]) {
      const result = await execute(query, { user, db: prisma }, { id: issueId });
      expect(result.errors).toBeUndefined();
      expect(result.data?.issueSource).toEqual({ archiveName: user ? "source.zip" : null });
    }
  });

  it("deduplicates submissions and retries under the issue lock, rejects stale replacement and preserves terms on reads and retry", async () => {
    const version = async () => (await prisma.issue.findUniqueOrThrow({ where: { id: issueId } })).termsVersion;
    const before = await version();
    const set = `mutation($id: ID!, $expected: Int) { setIssueSource(issueId:$id, repoUrl:"https://github.com/example/project",ref:"feature/cart",expectedAttempt:$expected) { id status attempt } }`;
    const ctx = { user: owner, db: prisma };
    const submissions = await Promise.all([1, 2].map(() => execute(set, ctx, { id: issueId })));
    for (const submission of submissions) expect(submission.errors).toBeUndefined();
    expect(submissions[0]!.data).toEqual(submissions[1]!.data);
    expect(await version()).toBe(before + 1);
    const snap = await prisma.sourceSnapshot.findUniqueOrThrow({ where: { issueId } });
    await prisma.sourceSnapshot.update({ where: { issueId }, data: { status: "FAILED", errorCode: "TIMEOUT" } });
    const retry = `mutation($issueId:String!,$id:String!,$attempt:Int!){ retryIssueSource(issueId:$issueId,id:$id,attempt:$attempt){ status attempt } }`;
    const args = { issueId, id: snap.id, attempt: snap.attempt };
    expect((await execute(retry, { user: { ...owner, id: "other" }, db: prisma }, args)).errors).toBeDefined();
    const status = await execute(`query($id:ID!){ issueSource(issueId:$id){ id attempt requestedAt updatedAt affectedTestCount affectedRunCount canRetry errorCode status framework repoUrl ref commitSha error downloadUrl archiveName fileTree { path } } }`, ctx, { id: issueId });
    expect(status.errors).toBeUndefined();
    expect(status.data?.issueSource).toMatchObject({ id: snap.id, attempt: snap.attempt, errorCode: "TIMEOUT", status: "FAILED", canRetry: true, affectedTestCount: 0, affectedRunCount: 0 });
    const retries = await Promise.all([1, 2].map(() => execute(retry, ctx, args)));
    for (const result of retries) {
      expect(result.errors).toBeUndefined();
      expect(result.data?.retryIssueSource).toEqual({ status: "PENDING", attempt: snap.attempt + 1 });
    }
    expect((await execute(query, ctx, { id: issueId })).errors).toBeUndefined();
    expect(await version()).toBe(before + 1);
    await prisma.sourceSnapshot.update({ where: { issueId }, data: { status: "READY", securityStatus: "PASSED", contentHash: "b".repeat(64), securityReport: { complete: true, version: "a".repeat(64), contentHash: "b".repeat(64), findings: [], engines: { gitleaks: "fixture", clamav: "fixture" }, issues: [], scanMs: 1 } } });
    expect((await execute(set, ctx, { id: issueId, expected: snap.attempt })).errors).toBeDefined();
    expect(await version()).toBe(before + 1);
    expect((await execute(set, ctx, { id: issueId, expected: snap.attempt + 1 })).errors).toBeUndefined();
    expect(await version()).toBe(before + 2);
  });
  it("lets only one of two first-time source requests win and rejects the stale one after tests exist", async () => {
    const fresh = (await prisma.issue.create({ data: { title: "Two tabs", description: "Both tabs prepare a source", category: "BUG_FIX", status: "OPEN", clientId: owner.id, tokenId, bountyAmount: "100", requiredSkills: [] } })).id;
    try {
      const set = `mutation($id: ID!, $repo: String!) { setIssueSource(issueId: $id, repoUrl: $repo, expectNone: true) { id status } }`;
      const ctx = { user: owner, db: prisma };
      const results = await Promise.all(["https://github.com/example/alpha", "https://github.com/example/beta"].map((repo) => execute(set, ctx, { id: fresh, repo })));
      expect(results.filter((result) => !result.errors)).toHaveLength(1);
      expect(results.flatMap((result) => result.errors ?? []).map((error) => error.extensions?.code)).toEqual(["CONFLICT"]);
      await prisma.sourceSnapshot.update({ where: { issueId: fresh }, data: { status: "READY", securityStatus: "PASSED", contentHash: "b".repeat(64), securityReport: { complete: true, version: "a".repeat(64), contentHash: "b".repeat(64), findings: [], engines: { gitleaks: "fixture", clamav: "fixture" }, issues: [], scanMs: 1 } } });
      await prisma.testCase.create({ data: { issueId: fresh, title: "Draft test", description: "A draft with code", given: "g", when: "w", then: "t", testCode: "draft code", testFilePath: "__bloodyroar__/draft.test.ts" } });
      const stale = await execute(set, ctx, { id: fresh, repo: "https://github.com/example/gamma" });
      expect(stale.errors?.[0]?.extensions?.code).toBe("CONFLICT");
      expect(await prisma.testCase.findFirstOrThrow({ where: { issueId: fresh } })).toMatchObject({ testCode: "draft code" });
      const impact = await execute(`query($id: ID!) { issueSource(issueId: $id) { affectedTestCount affectedDraftCount } }`, ctx, { id: fresh });
      expect(impact.data?.issueSource).toEqual({ affectedTestCount: 0, affectedDraftCount: 1 });
    } finally {
      await prisma.issue.deleteMany({ where: { id: fresh } });
    }
  });
  it.each(["COMPLETED", "CANCELLED"] as const)("rejects pinned source retries for %s bounties", async (status) => {
    const issue = await prisma.issue.create({ data: { title: "Closed source", description: "Pinned recovery", category: "BUG_FIX", status, clientId: owner.id, tokenId, bountyAmount: 1 } });
    const source = await prisma.sourceSnapshot.create({ data: { issueId: issue.id, status: "FAILED", securityStatus: "INCOMPLETE", errorCode: "SECURITY_INCOMPLETE", storagePath: "/tmp/pinned.tar.gz", sha256: "c".repeat(64) } });
    const retry = `mutation($issueId:String!,$id:String!,$attempt:Int!){ retryIssueSource(issueId:$issueId,id:$id,attempt:$attempt){ status } }`;
    const result = await execute(retry, { user: owner, db: prisma }, { issueId: issue.id, id: source.id, attempt: source.attempt });
    const saved = await prisma.sourceSnapshot.findUniqueOrThrow({ where: { id: source.id } });
    await prisma.issue.delete({ where: { id: issue.id } });
    expect(result.errors?.[0]?.extensions?.code).toBe("ISSUE_NOT_EDITABLE");
    expect(saved).toEqual(source);
  });
  it("lets only the owner retry and acknowledge pinned source after assignment while replacements stay locked", async () => {
    const issue = await prisma.issue.create({ data: { title: "Assigned source", description: "Pinned recovery", category: "BUG_FIX", status: "IN_PROGRESS", clientId: owner.id, tokenId, bountyAmount: 1 } });
    const report = { complete: true, version: "a".repeat(64), contentHash: "b".repeat(64), findings: [], engines: {}, issues: [], scanMs: 1 };
    const source = await prisma.sourceSnapshot.create({ data: { issueId: issue.id, status: "FAILED", securityStatus: "INCOMPLETE", errorCode: "SECURITY_INCOMPLETE", attempts: 0, storagePath: "/tmp/pinned.tar.gz", sha256: "c".repeat(64) } });
    const retry = `mutation($issueId:String!,$id:String!,$attempt:Int!){ retryIssueSource(issueId:$issueId,id:$id,attempt:$attempt){ status } }`;
    const ack = `mutation($issueId:ID!,$attempt:Int!,$version:String!){ acknowledgeSourceWarnings(issueId:$issueId,attempt:$attempt,version:$version){ status } }`;
    const replace = `mutation($issueId:ID!){ setIssueSource(issueId:$issueId,repoUrl:"https://github.com/example/replacement"){ status } }`;
    const ctx = { user: owner, db: prisma }, outsider = { user: { ...owner, id: "outsider" }, db: prisma };
    try {
      const args = { issueId: issue.id, id: source.id, attempt: source.attempt };
      expect((await execute(retry, outsider, args)).errors?.[0]?.extensions?.code).toBe("FORBIDDEN");
      const retried = await execute(retry, ctx, args);
      expect(retried.errors).toBeUndefined();
      expect(retried.data?.retryIssueSource).toEqual({ status: "PENDING" });
      expect((await execute(replace, ctx, args)).errors?.[0]?.extensions?.code).toBe("ISSUE_NOT_EDITABLE");
      await prisma.sourceSnapshot.update({ where: { id: source.id }, data: { status: "FAILED", securityStatus: "WARNING", securityReport: report, contentHash: report.contentHash } });
      const warningArgs = { issueId: issue.id, attempt: source.attempt + 1, version: report.version };
      expect((await execute(ack, outsider, warningArgs)).errors?.[0]?.extensions?.code).toBe("FORBIDDEN");
      const acknowledged = await execute(ack, ctx, warningArgs);
      expect(acknowledged.errors).toBeUndefined();
      expect(acknowledged.data?.acknowledgeSourceWarnings).toEqual({ status: "PENDING" });
      expect((await execute(replace, ctx, args)).errors?.[0]?.extensions?.code).toBe("ISSUE_NOT_EDITABLE");
      expect(await prisma.issue.findUniqueOrThrow({ where: { id: issue.id } })).toMatchObject({ termsVersion: issue.termsVersion });
      await prisma.sourceSnapshot.update({ where: { id: source.id }, data: { status: "FAILED", sha256: null } });
      expect((await execute(retry, ctx, { ...args, attempt: warningArgs.attempt })).errors?.[0]?.extensions?.code).toBe("ISSUE_NOT_EDITABLE");
      expect((await execute(ack, ctx, warningArgs)).errors?.[0]?.extensions?.code).toBe("ISSUE_NOT_EDITABLE");
    } finally {
      await prisma.issue.delete({ where: { id: issue.id } });
    }
  });
});
