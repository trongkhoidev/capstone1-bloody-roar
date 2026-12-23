// @vitest-environment node
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@bloody-roar/database";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { execute, loadSchema } from "./graphql-execute";

const hex = (n: number) => `0x${randomBytes(n).toString("hex")}`;
const query = "query($id: ID!) { submissionReview(submissionId: $id) { criteria } }";

describe.skipIf(!process.env.TEST_DATABASE_URL)("submissionReview criteria on test database", () => {
  let developer: Awaited<ReturnType<typeof prisma.user.create>>;
  let client: typeof developer;
  let tokenId = "";
  const issueIds: string[] = [];

  beforeAll(async () => {
    assertTestDatabase(process.env.TEST_DATABASE_URL);
    await loadSchema();
    client = await prisma.user.create({ data: { walletAddress: hex(20), role: "CLIENT" } });
    developer = await prisma.user.create({ data: { walletAddress: hex(20), role: "DEVELOPER" } });
    tokenId = (await prisma.token.create({ data: { name: "Review", symbol: "RVW", address: hex(20), decimals: 6, chainId: 31337 } })).id;
  }, 60_000);

  afterAll(async () => {
    await prisma.issue.deleteMany({ where: { id: { in: issueIds } } });
    await prisma.token.deleteMany({ where: { id: tokenId } });
    await prisma.user.deleteMany({ where: { id: { in: [client.id, developer.id] } } });
    await prisma.$disconnect();
  }, 60_000);

  const reviewed = async (description: string) => {
    const issue = await prisma.issue.create({ data: { clientId: client.id, developerId: developer.id, tokenId, title: "Fix addition", description, category: "BUG_FIX", bountyAmount: "100", status: "IN_PROGRESS", requiredSkills: [] } });
    issueIds.push(issue.id);
    const sha256 = "c".repeat(64), fileUrl = `http://localhost/api/uploads?key=${developer.id}%2Ffix.patch`;
    await prisma.attachment.create({ data: { issueId: issue.id, uploaderId: developer.id, purpose: "DELIVERY", status: "ATTACHED", fileName: "fix.patch", fileMime: "text/x-diff", fileSize: 10, sha256, fileUrl } });
    const submission = await prisma.submission.create({ data: { issueId: issue.id, developerId: developer.id, status: "DRAFT", manifest: { attachments: [{ key: fileUrl, sha256 }] } } });
    await prisma.submissionReview.create({ data: { submissionId: submission.id, patchSha256: sha256, status: "DONE" } });
    return { issueId: issue.id, submissionId: submission.id };
  };
  const criteria = async (submissionId: string) => {
    const result = await execute(query, { user: developer, db: prisma }, { id: submissionId });
    expect(result.errors).toBeUndefined();
    return JSON.parse((result.data?.submissionReview as { criteria: string }).criteria);
  };

  it("names explicit acceptance criteria with the AC ids the reviewer used", async () => {
    const { submissionId } = await reviewed("Fix sum.\n\n## Acceptance criteria\n- sum(2, 3) returns 5\n- sum(-2, -3) returns -5");
    expect(await criteria(submissionId)).toEqual([
      { id: "AC-1", label: "AC-1", text: "sum(2, 3) returns 5" },
      { id: "AC-2", label: "AC-2", text: "sum(-2, -3) returns -5" },
    ]);
  });

  it("falls back to approved test cases, keyed by their ids and labelled by their titles", async () => {
    const { issueId, submissionId } = await reviewed("Fix sum so it adds.");
    const first = await prisma.testCase.create({ data: { issueId, title: "EX-1 sum return value", description: "d", given: "arguments 2, 3", when: "sum runs", then: "returns 5", isApproved: true } });
    await prisma.testCase.create({ data: { issueId, title: "draft", description: "d", given: "g", when: "w", then: "t", isApproved: false } });
    expect(await criteria(submissionId)).toEqual([
      { id: first.id, label: "EX-1 sum return value", text: "Given arguments 2, 3, when sum runs, then returns 5" },
    ]);
  });
});
