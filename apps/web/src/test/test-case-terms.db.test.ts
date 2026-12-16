// @vitest-environment node
import { randomBytes, createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { prisma } from "@bloody-roar/database";
import { computeTermsHash, keccakUtf8, REUSE_LICENCE_TERMS, type Hex } from "@bloody-roar/shared/escrow";
import { BugBrief, briefHash, usesStrictHelper } from "@bloody-roar/shared/testgen";
import { execute, loadSchema } from "./graphql-execute";
import { releasedSourceSecurity } from "./helpers/source-security";
const mock = vi.hoisted(() => ({ token: "" }));
vi.mock("../lib/escrow/token", () => ({ readEscrowToken: async () => mock.token }));
const address = () => `0x${randomBytes(20).toString("hex")}`;
const UPDATE = `mutation($input: UpdateTestCaseInput!) { updateTestCase(input: $input) { id isApproved given } }`;
const STRICT_CODE = 'import { brExpect } from "/br-reporters/br_expect.mjs";\nbrExpect(fee(100), 2.5)';
const DELETE = `mutation($id: ID!) { deleteTestCase(id: $id) }`;
const UPDATE_ISSUE = `mutation($input: UpdateIssueInput!) { updateIssue(input: $input) { id termsVersion } }`;
const SELECT = `mutation($issue: ID!, $application: ID!, $deadline: String!) { selectDeveloper(issueId: $issue, applicationId: $application, deliveryDeadline: $deadline) { id termsVersion termsHash } }`;
describe.skipIf(!process.env.TEST_DATABASE_URL)("acceptance criteria terms on the test database", () => {
  let client: Awaited<ReturnType<typeof prisma.user.create>>, developer: typeof client, issueId = "", tokenId = "", applicationId = "";
  beforeAll(async () => {
    assertTestDatabase(process.env.TEST_DATABASE_URL);
    vi.stubEnv("CHAIN_ID", "31337"); vi.stubEnv("ESCROW_ADDRESS", address()); await loadSchema();
    client = await prisma.user.create({ data: { walletAddress: address(), role: "CLIENT" } });
    developer = await prisma.user.create({ data: { walletAddress: address(), role: "DEVELOPER" } });
    const token = await prisma.token.create({ data: { name: "Terms test", symbol: "TRM", address: address(), decimals: 6, chainId: 31337 } }); tokenId = token.id; mock.token = token.address;
    const issue = await prisma.issue.create({ data: { title: "Test terms", description: "Verify acceptance criteria terms", category: "BUG_FIX", clientId: client.id, tokenId, bountyAmount: "100", requiredSkills: [] } }); issueId = issue.id;
    applicationId = (await prisma.application.create({ data: { issueId, developerId: developer.id, status: "PENDING" } })).id;
  }, 60_000);
  afterAll(async () => {
    if (issueId) {
      await prisma.notification.deleteMany({ where: { userId: { in: [client.id, developer.id] } } });
      await prisma.fundingReservation.deleteMany({ where: { issueId } });
      await prisma.issue.deleteMany({ where: { id: issueId } });
    }
    if (tokenId) await prisma.token.deleteMany({ where: { id: tokenId } });
    await prisma.user.deleteMany({ where: { id: { in: [client.id, developer.id] } } });
    await prisma.$disconnect();
  }, 60_000);
  it("versions approved changes, rejects active reservations and prevents stale selected terms", async () => {
    const data = { issueId, title: "Valid test", description: "A meaningful test case", given: "given input", when: "when action", then: "then result" };
    const criterion = await prisma.testCase.create({ data });
    const run = (query: string, vars: Record<string, unknown>) => execute(query, { user: client, db: prisma }, vars);
    expect((await run(UPDATE, { input: { id: criterion.id, given: "unapproved draft change" } })).errors).toBeUndefined();
    expect((await prisma.issue.findUniqueOrThrow({ where: { id: issueId } })).termsVersion).toBe(1);
    expect((await run(UPDATE, { input: { id: criterion.id, isApproved: true } })).errors).toBeUndefined();
    expect((await prisma.issue.findUniqueOrThrow({ where: { id: issueId } })).termsVersion).toBe(2);
    expect((await run(UPDATE, { input: { id: criterion.id, clientNotes: "note only" } })).errors).toBeUndefined();
    expect((await prisma.issue.findUniqueOrThrow({ where: { id: issueId } })).termsVersion).toBe(2);
    expect((await run(UPDATE, { input: { id: criterion.id, given: "given revised input", isApproved: true } })).errors).toBeUndefined();
    expect((await prisma.issue.findUniqueOrThrow({ where: { id: issueId } })).termsVersion).toBe(3);
    expect((await run(DELETE, { id: criterion.id })).errors).toBeUndefined();
    expect((await prisma.issue.findUniqueOrThrow({ where: { id: issueId } })).termsVersion).toBe(4);
    const replacement = await prisma.testCase.create({ data: { ...data, isApproved: true } });
    const deadline = new Date(Date.now() + 30 * 86400_000);
    const key = `reservation-${issueId}`;
    const active = await prisma.fundingReservation.create({ data: { issueId, applicationId, clientId: client.id, developerId: developer.id, escrowKey: key,
      escrowIdHash: keccakUtf8(key), chainId: 31337, contractAddress: process.env.ESCROW_ADDRESS!, tokenAddress: mock.token, amountRaw: "100000000", deliveryDeadline: deadline,
      termsHash: `0x${"ab".repeat(32)}`, termsVersion: 4, expiresAt: new Date(Date.now() + 3600_000), status: "AWAITING_FUNDING" } });
    expect((await run(UPDATE, { input: { id: replacement.id, given: "blocked change", isApproved: true } })).errors?.[0]?.extensions?.code).toBe("ISSUE_NOT_EDITABLE");
    expect((await run(DELETE, { id: replacement.id })).errors?.[0]?.extensions?.code).toBe("ISSUE_NOT_EDITABLE");
    expect((await run(`mutation($input: CreateTestCaseInput!) { createTestCase(input: $input) { id } }`, { input: data })).errors?.[0]?.extensions?.code).toBe("ISSUE_NOT_EDITABLE");
    await prisma.fundingReservation.delete({ where: { id: active.id } });
    const [updated, selected] = await Promise.all([
      run(UPDATE, { input: { id: replacement.id, given: "concurrent updated input", isApproved: true } }),
      run(SELECT, { issue: issueId, application: applicationId, deadline: deadline.toISOString() }),
    ]);
    expect(!updated.errors || !selected.errors).toBe(true);
    const reservation = await prisma.fundingReservation.findFirst({ where: { issueId, status: "AWAITING_FUNDING" } });
    if (reservation) {
      const issue = await prisma.issue.findUniqueOrThrow({ where: { id: issueId } });
      const current = await prisma.testCase.findUniqueOrThrow({ where: { id: replacement.id } });
      expect(reservation.termsVersion).toBe(issue.termsVersion);
      expect(reservation.termsHash).toBe(computeTermsHash({ issueId, termsVersion: issue.termsVersion, title: issue.title,
        descriptionSha256: createHash("sha256").update(issue.description).digest("hex"), category: issue.category,
        acceptanceCriteria: [{ id: current.id, text: `Given ${current.given}, when ${current.when}, then ${current.then}`, approved: current.isApproved }],
        token: mock.token as Hex, amountRaw: "100000000", deliveryDeadline: String(Math.floor(deadline.getTime() / 1000)), githubRepo: "", licence: REUSE_LICENCE_TERMS }));
    }
  }, 60_000);

  it("unapproves every criterion and increments terms once when the category changes", async () => {
    const issue = await prisma.issue.create({ data: { title: "Category change", description: "Verify category invalidates approved criteria", category: "BUG_FIX", clientId: client.id, tokenId, bountyAmount: "100", requiredSkills: [] } });
    try {
      const criterion = await prisma.testCase.create({ data: { issueId: issue.id, title: "Approved criterion", description: "A meaningful test case", given: "given input", when: "when action", then: "then result", isApproved: true } });
      const result = await execute(UPDATE_ISSUE, { user: client, db: prisma }, { input: { id: issue.id, category: "FEATURE" } });
      expect(result.errors).toBeUndefined();
      expect((await prisma.issue.findUniqueOrThrow({ where: { id: issue.id } })).termsVersion).toBe(issue.termsVersion + 1);
      expect((await prisma.testCase.findUniqueOrThrow({ where: { id: criterion.id } })).isApproved).toBe(false);
    } finally {
      await prisma.issue.delete({ where: { id: issue.id } });
    }
  });
  it.each([true, false])("rejects a stale category edit after a concurrent change, versioned: %s", async (versioned) => {
    const issue = await prisma.issue.create({ data: { title: "Concurrent categories", description: "Keep the terms from the newer edit", category: "FEATURE", clientId: client.id, tokenId, bountyAmount: "100" } });
    try {
      const criterion = await prisma.testCase.create({ data: { issueId: issue.id, title: "Approved criterion", description: "A meaningful test case", given: "given input", when: "when action", then: "then result", isApproved: true } });
      let changed = false;
      const db = prisma.$extends({ query: { issue: { async findUnique({ args, query }) {
        const stale = await query(args);
        if (!changed && args.where.id === issue.id) {
          changed = true;
          await prisma.$transaction(async tx => {
            await tx.issue.update({ where: { id: issue.id }, data: { category: "BUG_FIX", updatedAt: new Date(issue.updatedAt.getTime() + 1000), ...(versioned ? { termsVersion: { increment: 1 } } : {}) } });
            await tx.testCase.updateMany({ where: { issueId: issue.id }, data: { isApproved: false } });
          });
        }
        return stale;
      } } } });
      const result = await execute(UPDATE_ISSUE, { user: client, db }, { input: { id: issue.id, category: "FEATURE" } });
      expect(result.errors?.[0]?.extensions?.code).toBe("CONFLICT");
      expect(await prisma.issue.findUniqueOrThrow({ where: { id: issue.id } })).toMatchObject({ category: "BUG_FIX", termsVersion: issue.termsVersion + Number(versioned) });
      expect((await prisma.testCase.findUniqueOrThrow({ where: { id: criterion.id } })).isApproved).toBe(false);
    } finally {
      await prisma.issue.delete({ where: { id: issue.id } });
    }
  });
});

describe.skipIf(!process.env.TEST_DATABASE_URL)("select requires an approved executable test when the issue has source", () => {
  let client: Awaited<ReturnType<typeof prisma.user.create>>, developer: typeof client, issueId = "", tokenId = "", applicationId = "";
  beforeAll(async () => {
    assertTestDatabase(process.env.TEST_DATABASE_URL);
    vi.stubEnv("CHAIN_ID", "31337"); vi.stubEnv("ESCROW_ADDRESS", address()); await loadSchema();
    client = await prisma.user.create({ data: { walletAddress: address(), role: "CLIENT" } });
    developer = await prisma.user.create({ data: { walletAddress: address(), role: "DEVELOPER" } });
    const token = await prisma.token.create({ data: { name: "Gate test", symbol: "GTE", address: address(), decimals: 6, chainId: 31337 } }); tokenId = token.id; mock.token = token.address;
    issueId = (await prisma.issue.create({ data: { title: "Gate", description: "Source-backed bounty", category: "BUG_FIX", clientId: client.id, tokenId, bountyAmount: "100", requiredSkills: [] } })).id;
    await prisma.sourceSnapshot.create({ data: { ...releasedSourceSecurity, issueId, status: "READY", framework: "VITEST", sha256: "d".repeat(64), storagePath: "fixture.zip", fileTree: [{ path: "src/fee.ts", size: 42 }], skeleton: {} } });
    await prisma.testCase.create({ data: { issueId, title: "Text only", description: "Manual check", given: "a fee", when: "computed", then: "it is right", isApproved: true } });
    applicationId = (await prisma.application.create({ data: { issueId, developerId: developer.id, status: "PENDING" } })).id;
  }, 60_000);
  afterAll(async () => {
    if (issueId) {
      await prisma.fundingReservation.deleteMany({ where: { issueId } });
      await prisma.issue.deleteMany({ where: { id: issueId } });
    }
    if (tokenId) await prisma.token.deleteMany({ where: { id: tokenId } });
    await prisma.user.deleteMany({ where: { id: { in: [client.id, developer.id] } } });
  }, 60_000);
  it("rejects a source-backed issue whose approved criteria have no test code", async () => {
    const deadline = new Date(Date.now() + 30 * 86400_000).toISOString();
    const result = await execute(SELECT, { user: client, db: prisma }, { issue: issueId, application: applicationId, deadline });
    expect(result.errors?.[0]?.extensions?.code).toBe("NO_EXECUTABLE_TESTS");
    expect(await prisma.fundingReservation.count({ where: { issueId } })).toBe(0);
  }, 60_000);
  const LOOSE_CODE = 'import { expect, it } from "vitest";\nit("[TC:{{ID}}]", () => { expect(fee(100)).toBe(__BR_EXPECT__); });';
  it("selects the same issue after its approved criterion switches to a strict comparison", async () => {
    expect(usesStrictHelper(STRICT_CODE, "__bloodyroar__/fee.test.ts")).toBe(true);
    const criterion = await prisma.testCase.create({ data: { issueId, title: "Executable", description: "Runs", given: "a fee", when: "computed", then: "it is right", source: "AI", testCode: LOOSE_CODE, testFilePath: "__bloodyroar__/fee.test.ts", isApproved: true, baseStatus: "failed", baseFailureKind: "ASSERTION", expectBaseFail: true } });
    const deadline = new Date(Date.now() + 30 * 86400_000).toISOString();
    const rejected = await execute(SELECT, { user: client, db: prisma }, { issue: issueId, application: applicationId, deadline });
    expect(rejected.errors?.[0]?.extensions?.code).toBe("TEST_NEEDS_STRICT_HELPER");
    expect(await prisma.fundingReservation.count({ where: { issueId } })).toBe(0);
    await prisma.testCase.update({ where: { id: criterion.id }, data: { testCode: STRICT_CODE } });
    const result = await execute(SELECT, { user: client, db: prisma }, { issue: issueId, application: applicationId, deadline });
    expect(result.errors).toBeUndefined();
    expect(await prisma.fundingReservation.findMany({ where: { issueId }, select: { status: true } })).toEqual([{ status: "AWAITING_FUNDING" }]);
    expect((await prisma.issue.findUniqueOrThrow({ where: { id: issueId } })).status).toBe("AWAITING_FUNDING");
  }, 60_000);
  const selectWith = async (criteria: { title: string; testCode?: string }[]) => {
    const plain = await prisma.issue.create({ data: { title: "Strict gate", description: "Strict gate", category: "BUG_FIX", clientId: client.id, tokenId, bountyAmount: "100", requiredSkills: [] } });
    for (const criterion of criteria) await prisma.testCase.create({ data: { issueId: plain.id, description: "Runs", given: "a fee", when: "computed", then: "it is right", isApproved: true, ...criterion, ...(criterion.testCode ? { source: "AI", testFilePath: "__bloodyroar__/fee.test.ts", baseStatus: "failed", baseFailureKind: "ASSERTION", expectBaseFail: true } : {}) } });
    const application = await prisma.application.create({ data: { issueId: plain.id, developerId: developer.id, status: "PENDING" } });
    const deadline = new Date(Date.now() + 30 * 86400_000).toISOString();
    const result = await execute(SELECT, { user: client, db: prisma }, { issue: plain.id, application: application.id, deadline });
    const reservations = await prisma.fundingReservation.count({ where: { issueId: plain.id } });
    await prisma.notification.deleteMany({ where: { userId: { in: [client.id, developer.id] } } });
    await prisma.fundingReservation.deleteMany({ where: { issueId: plain.id } });
    await prisma.issue.delete({ where: { id: plain.id } });
    return { result, reservations };
  };
  it("refuses selection while an approved criterion uses a loose comparison", async () => {
    const { result, reservations } = await selectWith([{ title: "Loose fee", testCode: LOOSE_CODE }]);
    expect(result.errors?.[0]?.extensions?.code).toBe("TEST_NEEDS_STRICT_HELPER");
    expect(result.errors?.[0]?.message).toContain("Loose fee");
    expect(reservations).toBe(0);
  }, 60_000);
  it("refuses selection when one approved criterion is strict and another is loose", async () => {
    const { result } = await selectWith([{ title: "Strict fee", testCode: STRICT_CODE }, { title: "Loose fee", testCode: LOOSE_CODE }]);
    expect(result.errors?.[0]?.extensions?.code).toBe("TEST_NEEDS_STRICT_HELPER");
    expect(result.errors?.[0]?.message).toContain("Loose fee");
    expect(result.errors?.[0]?.message).not.toContain("Strict fee");
  }, 60_000);
  it("names three loose criteria and counts the rest", async () => {
    const { result } = await selectWith([1, 2, 3, 4, 5].map((n) => ({ title: `Loose ${n}`, testCode: LOOSE_CODE })));
    const message = result.errors?.[0]?.message ?? "";
    expect(result.errors?.[0]?.extensions?.code).toBe("TEST_NEEDS_STRICT_HELPER");
    expect(message).toContain("Loose 1");
    expect(message).toContain("Loose 3");
    expect(message).not.toContain("Loose 4");
    expect(message).toContain("+2 more");
  }, 60_000);
  it("does not refuse strict or text-only criteria for a loose comparison", async () => {
    const strict = await selectWith([{ title: "Strict fee", testCode: STRICT_CODE }]);
    expect(strict.result.errors).toBeUndefined();
    expect(strict.reservations).toBe(1);
    const text = await selectWith([{ title: "Text only" }]);
    expect(text.result.errors).toBeUndefined();
  }, 60_000);
  it("selects an issue without source on a text-only approved criterion", async () => {
    const plain = await prisma.issue.create({ data: { title: "Plain", description: "No source", category: "BUG_FIX", clientId: client.id, tokenId, bountyAmount: "100", requiredSkills: [] } });
    await prisma.testCase.create({ data: { issueId: plain.id, title: "Text only", description: "Manual check", given: "a fee", when: "computed", then: "it is right", isApproved: true } });
    const application = await prisma.application.create({ data: { issueId: plain.id, developerId: developer.id, status: "PENDING" } });
    const deadline = new Date(Date.now() + 30 * 86400_000).toISOString();
    const result = await execute(SELECT, { user: client, db: prisma }, { issue: plain.id, application: application.id, deadline });
    expect(result.errors).toBeUndefined();
    await prisma.notification.deleteMany({ where: { userId: { in: [client.id, developer.id] } } });
    await prisma.fundingReservation.deleteMany({ where: { issueId: plain.id } });
    await prisma.issue.delete({ where: { id: plain.id } });
  }, 60_000);
  it("selects an issue whose ready source has no supported test framework on a text-only approved criterion", async () => {
    const plain = await prisma.issue.create({ data: { title: "No framework", description: "Source without a runner", category: "BUG_FIX", clientId: client.id, tokenId, bountyAmount: "100", requiredSkills: [] } });
    await prisma.sourceSnapshot.create({ data: { ...releasedSourceSecurity, issueId: plain.id, status: "READY", framework: null, sha256: "f".repeat(64), storagePath: "fixture.zip", fileTree: [{ path: "main.go", size: 42 }], skeleton: {} } });
    await prisma.testCase.create({ data: { issueId: plain.id, title: "Text only", description: "Manual check", given: "a fee", when: "computed", then: "it is right", isApproved: true } });
    const application = await prisma.application.create({ data: { issueId: plain.id, developerId: developer.id, status: "PENDING" } });
    const deadline = new Date(Date.now() + 30 * 86400_000).toISOString();
    const result = await execute(SELECT, { user: client, db: prisma }, { issue: plain.id, application: application.id, deadline });
    expect(result.errors).toBeUndefined();
    await prisma.notification.deleteMany({ where: { userId: { in: [client.id, developer.id] } } });
    await prisma.fundingReservation.deleteMany({ where: { issueId: plain.id } });
    await prisma.issue.delete({ where: { id: plain.id } });
  }, 60_000);
  it("selects an issue whose source failed to load on a text-only approved criterion", async () => {
    const failed = await prisma.issue.create({ data: { title: "Failed source", description: "Source did not load", category: "BUG_FIX", clientId: client.id, tokenId, bountyAmount: "100", requiredSkills: [] } });
    await prisma.sourceSnapshot.create({ data: { issueId: failed.id, status: "FAILED", sha256: "e".repeat(64), storagePath: "fixture.zip", fileTree: [], skeleton: {} } });
    await prisma.testCase.create({ data: { issueId: failed.id, title: "Text only", description: "Manual check", given: "a fee", when: "computed", then: "it is right", isApproved: true } });
    const application = await prisma.application.create({ data: { issueId: failed.id, developerId: developer.id, status: "PENDING" } });
    const deadline = new Date(Date.now() + 30 * 86400_000).toISOString();
    const result = await execute(SELECT, { user: client, db: prisma }, { issue: failed.id, application: application.id, deadline });
    expect(result.errors).toBeUndefined();
    await prisma.notification.deleteMany({ where: { userId: { in: [client.id, developer.id] } } });
    await prisma.fundingReservation.deleteMany({ where: { issueId: failed.id } });
    await prisma.issue.delete({ where: { id: failed.id } });
  }, 60_000);
});

const SAVE =`mutation($id: String!, $brief: String!) {
  saveIssueBrief(issueId: $id, brief: $brief) { errors warnings briefHash }
}`;
const READ = `query($id: String!) { issueBrief(issueId: $id) }`;

describe.skipIf(!process.env.TEST_DATABASE_URL)("save issue brief on PostgreSQL", () => {
  let issueId = "", tokenId = "";
  let owner: Awaited<ReturnType<typeof prisma.user.create>>, other: typeof owner;
  beforeAll(async () => {
    await loadSchema();
    owner = await prisma.user.create({ data: { walletAddress: randomUUID() } });
    other = await prisma.user.create({ data: { walletAddress: randomUUID() } });
    tokenId = (await prisma.token.create({ data: { name: "Brief", symbol: "BRF", address: randomUUID(), chainId: 31337, decimals: 6 } })).id;
    issueId = (await prisma.issue.create({ data: { title: "Fee calculation", description: "Fee is too low", category: "FEATURE", clientId: owner.id, tokenId, bountyAmount: 10 } })).id;
    await prisma.sourceSnapshot.create({ data: { ...releasedSourceSecurity, issueId, status: "READY", framework: "VITEST", fileTree: [{ path: "src/cart.ts", size: 42 }], skeleton: {} } });
  }, 60_000);
  afterAll(async () => {
    if (issueId) await prisma.issue.deleteMany({ where: { id: issueId } });
    if (tokenId) await prisma.token.deleteMany({ where: { id: tokenId } });
    await prisma.user.deleteMany({ where: { id: { in: [owner?.id, other?.id].filter(Boolean) } } });
    await prisma.$disconnect();
  });
  it("requires an owner and a BUG_FIX with valid focus files and persists a normalized brief", async () => {
    const brief = {
      kind: "BUG", actual: "The current fee is too low.", expected: "The expected fee is two and a half.",
      steps: ["Call fee(100)"], focusFiles: ["src/missing.ts"], logs: "Email dev@example.com",
      examples: [{ id: "EX-1", input: "fee(100)", expected: "2.5", actual: "2" }],
    };
    const save = (value: typeof brief, user = owner) => execute(SAVE, { user, db: prisma }, { id: issueId, brief: JSON.stringify(value) });
    expect((await save(brief, other)).errors?.[0]?.extensions?.code).toBe("FORBIDDEN");
    expect((await save(brief)).errors?.[0]?.extensions?.code).toBe("BAD_USER_INPUT");
    await prisma.issue.update({ where: { id: issueId }, data: { category: "BUG_FIX" } });
    expect((await save(brief)).data?.saveIssueBrief).toMatchObject({ errors: [expect.stringContaining("src/missing.ts")], briefHash: null });
    expect((await prisma.issue.findUniqueOrThrow({ where: { id: issueId } })).brief).toBeNull();
    await prisma.testCase.create({ data: { issueId, title: "Approved", description: "Approved acceptance criterion", given: "inputs", when: "fee is calculated", then: "it succeeds", isApproved: true } });
    const worded = { ...brief, focusFiles: ["src/cart.ts"], examples: [{ id: "EX-1", input: "fee(100)", expected: "fee returns two and a half", actual: "2" }] };
    expect((await save(worded)).data?.saveIssueBrief).toMatchObject({ errors: ["EX-1: Correct result must be a code value such as 32, null or \"some text\". Put text in quotes."], briefHash: null });
    expect((await prisma.issue.findUniqueOrThrow({ where: { id: issueId } })).brief).toBeNull();
    const valid = { ...brief, focusFiles: ["src/cart.ts"] };
    const expected = BugBrief.parse({ ...valid, logs: "Email [REDACTED]" });
    const saved = await save(valid);
    expect(saved.data?.saveIssueBrief).toMatchObject({ errors: [], warnings: [expect.stringContaining("fee")], briefHash: briefHash(expected) });
    expect(await prisma.issue.findUniqueOrThrow({ where: { id: issueId } })).toMatchObject({ brief: expected, briefHash: briefHash(expected), termsVersion: 2 });
    expect((await execute(READ, { user: other, db: prisma }, { id: issueId })).errors?.[0]?.extensions?.code).toBe("FORBIDDEN");
    const reload = await execute(READ, { user: owner, db: prisma }, { id: issueId });
    expect(JSON.parse(String(reload.data?.issueBrief))).toEqual(expected);
  }, 30_000);

  it("unapproves tests generated for an earlier brief, approved ones included, and bumps the terms", async () => {
    const issue = await prisma.issue.create({ data: { title: "Brief change", description: "Fee is too low", category: "BUG_FIX", clientId: owner.id, tokenId, bountyAmount: 10 } });
    try {
      await prisma.sourceSnapshot.create({ data: { ...releasedSourceSecurity, issueId: issue.id, status: "READY", framework: "VITEST", fileTree: [{ path: "src/cart.ts", size: 42 }], skeleton: {} } });
      const brief = (expected: string) => ({ kind: "BUG", actual: "The current fee is too low.", expected: "The expected fee is two and a half.", steps: ["Call fee(100)"], focusFiles: ["src/cart.ts"], examples: [{ id: "EX-1", input: "fee(100)", expected, actual: "2" }] });
      const save = (value: object) => execute(SAVE, { user: owner, db: prisma }, { id: issue.id, brief: JSON.stringify(value) });
      expect((await save(brief("2.5"))).data?.saveIssueBrief).toMatchObject({ errors: [] });
      const first = await prisma.issue.findUniqueOrThrow({ where: { id: issue.id } });
      const run = await prisma.testGenRun.create({ data: { issueId: issue.id, createdById: owner.id, status: "DONE", briefHash: first.briefHash!, sourceSha256: "hash" } });
      const base = { issueId: issue.id, description: "Criterion", given: "inputs", when: "fee is calculated", then: "it returns 2.5", isApproved: true };
      const generated = await prisma.testCase.create({ data: { ...base, title: "Generated", source: "AI", generationRunId: run.id, testCode: STRICT_CODE, testFilePath: "__bloodyroar__/fee.test.ts", expectBaseFail: true, baseStatus: "failed", baseFailureKind: "ASSERTION", criterionRef: "EX-1" } });
      const manual = await prisma.testCase.create({ data: { ...base, title: "Manual", source: "MANUAL" } });

      await prisma.testCase.update({ where: { id: generated.id }, data: { isApproved: false, validation: { rerun: "budget" } } });
      const budgetApproval = await execute(UPDATE, { user: owner, db: prisma }, { input: { id: generated.id, isApproved: true } });
      expect(budgetApproval.errors?.[0]?.extensions?.code).toBe("TEST_NOT_VERIFIED");
      await prisma.testCase.update({ where: { id: generated.id }, data: { isApproved: true } });

      expect((await save(brief("3"))).data?.saveIssueBrief).toMatchObject({ errors: [] });

      expect(await prisma.testCase.findUniqueOrThrow({ where: { id: generated.id } })).toMatchObject({ isApproved: false, baseStatus: null, criterionRef: null });
      expect(await prisma.testCase.findUniqueOrThrow({ where: { id: manual.id } })).toMatchObject({ isApproved: true });
      expect((await prisma.issue.findUniqueOrThrow({ where: { id: issue.id } })).termsVersion).toBe(first.termsVersion + 1);

      const user = { user: owner, db: prisma };
      const finishBaseCheck = async () => {
        await prisma.testRun.updateMany({ where: { issueId: issue.id, status: "QUEUED" }, data: { status: "FAILED", finishedAt: new Date() } });
        await prisma.testCase.update({ where: { id: generated.id }, data: { baseStatus: "failed", baseFailureKind: "ASSERTION" } });
      };
      expect((await execute('mutation($id: ID!) { rerunBaseCheck(issueId: $id) { id } }', user, { id: issue.id })).errors).toBeUndefined();
      await finishBaseCheck();
      expect((await execute(UPDATE, user, { input: { id: generated.id, isApproved: true } })).errors?.[0]?.extensions?.code).toBe("TEST_NOT_VERIFIED");
      expect((await prisma.testCase.findUniqueOrThrow({ where: { id: generated.id } })).isApproved).toBe(false);

      expect((await execute(UPDATE, user, { input: { id: generated.id, testCode: generated.testCode, testFilePath: "__bloodyroar__/renamed.test.ts", expectBaseFail: true } })).errors).toBeUndefined();
      await finishBaseCheck();
      expect((await execute(UPDATE, user, { input: { id: generated.id, isApproved: true } })).errors?.[0]?.extensions?.code).toBe("TEST_NOT_VERIFIED");

      expect((await execute(UPDATE, user, { input: { id: generated.id, testCode: STRICT_CODE.replace("2.5", "3") } })).errors).toBeUndefined();
      await finishBaseCheck();
      expect((await execute(UPDATE, user, { input: { id: generated.id, isApproved: true } })).errors?.[0]?.extensions?.code).toBe("TEST_NOT_VERIFIED");
    } finally {
      await prisma.issue.deleteMany({ where: { id: issue.id } });
    }
  }, 30_000);

  it("rejects approving or editing a case without the strict helper and flags old approved cases as loose", async () => {
    const issue = await prisma.issue.create({ data: { title: "Strict helper", description: "Fee is too low", category: "BUG_FIX", clientId: owner.id, tokenId, bountyAmount: 10 } });
    const user = { user: owner, db: prisma };
    try {
      await prisma.sourceSnapshot.create({ data: { ...releasedSourceSecurity, issueId: issue.id, status: "READY", framework: "VITEST", fileTree: [{ path: "src/cart.ts", size: 42 }], skeleton: {} } });
      const loose = await prisma.testCase.create({ data: { issueId: issue.id, title: "Legacy", description: "Criterion", given: "inputs", when: "fee is calculated", then: "it returns 2.5", source: "MANUAL", isApproved: true, testCode: "expect(fee(100)).toBe(2.5)", testFilePath: "__bloodyroar__/fee.test.ts", expectBaseFail: true, baseStatus: "failed", baseFailureKind: "ASSERTION" } });
      const flags = async () => (await execute('query($id: String!) { testCases(issueId: $id) { id isApproved looseComparison } }', user, { id: issue.id })).data?.testCases;
      expect(await flags()).toMatchObject([{ id: loose.id, isApproved: true, looseComparison: true }]);
      const moved = await execute('mutation($input: UpdateTestCaseInput!) { updateTestCase(input: $input) { id } }', user, { input: { id: loose.id, testFilePath: "__bloodyroar__/moved.test.ts" } });
      expect(moved.errors?.[0]?.extensions?.code).toBe("TEST_NEEDS_STRICT_HELPER");
      expect((await execute(UPDATE, user, { input: { id: loose.id, isApproved: false } })).errors).toBeUndefined();
      const code = (input: object) => execute(UPDATE, user, { input: { id: loose.id, ...input } });
      expect((await code({ isApproved: true })).errors?.[0]?.extensions?.code).toBe("TEST_NEEDS_STRICT_HELPER");
      expect((await code({ testCode: "expect(fee(100)).toEqual(2.5)" })).errors?.[0]?.extensions?.code).toBe("TEST_NEEDS_STRICT_HELPER");
      expect((await code({ testCode: STRICT_CODE })).errors).toBeUndefined();
      expect(await flags()).toMatchObject([{ looseComparison: false }]);
      await prisma.testCase.update({ where: { id: loose.id }, data: { baseStatus: "failed", baseFailureKind: "ASSERTION" } });
      expect((await code({ isApproved: true })).errors).toBeUndefined();
    } finally {
      await prisma.issue.deleteMany({ where: { id: issue.id } });
    }
  }, 30_000);

  it("locks ownership, requires a brief and caps concurrent and daily runs", async () => {
    const issue = await prisma.issue.create({ data: { title: "Rate limit", description: "Verified tests", category: "BUG_FIX", clientId: owner.id, tokenId, bountyAmount: 10 } });
    const call = (user = owner) => execute('mutation($id: String!) { startTestGeneration(issueId: $id) { id status } }', { user, db: prisma }, { id: issue.id });
    try {
      expect((await call(other)).errors?.[0]?.extensions?.code).toBe("FORBIDDEN");
      expect((await call()).errors?.[0]?.extensions?.code).toBe("BAD_USER_INPUT");
      const brief = BugBrief.parse({
        kind: "BUG", actual: "The fee returned is too low.", expected: "The fee should be two and a half.",
        steps: ["Call fee(100)"], examples: [{ id: "EX-1", input: "fee(100)", expected: "2.5", actual: "2" }], focusFiles: ["src/fee.ts"],
      });
      await prisma.issue.update({ where: { id: issue.id }, data: { brief, briefHash: briefHash(brief) } });
      await prisma.sourceSnapshot.create({ data: { ...releasedSourceSecurity,
        issueId: issue.id, status: "READY", framework: "VITEST", storagePath: "/tmp/pinned.tar.gz", sha256: "hash",
        fileTree: [{ path: "src/fee.ts", size: 42 }],
      } });
      const results = await Promise.all([call(), call()]);
      expect(results.filter((result) => !result.errors)).toHaveLength(1);
      expect(results.find((result) => result.errors)?.errors?.[0]?.extensions?.code).toBe("TEST_RUN_ACTIVE");
      const cancel = 'mutation($id: String!) { cancelTestGeneration(issueId: $id) }';
      expect((await execute(cancel, { user: other, db: prisma }, { id: issue.id })).errors?.[0]?.extensions?.code).toBe("FORBIDDEN");
      expect((await execute(cancel, { user: owner, db: prisma }, { id: issue.id })).data?.cancelTestGeneration).toBe(true);
      for (let i = 0; i < 4; i++) {
        await prisma.testGenRun.create({ data: { issueId: issue.id, createdById: owner.id, briefHash: briefHash(brief), sourceSha256: "hash", status: "FAILED" } });
      }
      expect((await call()).errors?.[0]?.extensions?.code).toBe("RATE_LIMITED");
    } finally {
      await prisma.issue.delete({ where: { id: issue.id } });
    }
  }, 30_000);

});
