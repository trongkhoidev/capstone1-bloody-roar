import { beforeAll, expect, test } from "bun:test";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { fixture } from "./harness/fixture";
import { fund, sendPrepared, walletOf, type Prepared } from "./harness/funding";
import { gqlAs } from "./harness/gql";
import { claimable, claimFunds, feeUser, tokenBalance } from "./harness/payout";
import { ok, pytestTotal, strictIssue, upload, vitestSum, type SourceSpec } from "./harness/source";
import { waitFor } from "./harness/waitFor";
import { login } from "./harness/wallet";
import { releaseFunds } from "./harness/work";

beforeAll(() => assertTestDatabase(process.env.TEST_DATABASE_URL));

async function submitPath(spec: SourceSpec) {
  const f = await fixture();
  const { snapshot, ids, verified, approve, update } = await strictIssue(f, spec);
  expect(snapshot.framework).not.toBeNull();
  expect((await gqlAs(f.client, update, { input: { id: ids[0], testCode: spec.loose } })).errors?.[0]?.extensions?.code).toBe("TEST_NEEDS_STRICT_HELPER");
  for (const [i, check] of spec.checks.entries()) expect(verified.find((c) => c.id === ids[i])?.baseStatus).toBe(check.failsOnBase ? "failed" : "passed");
  await approve();

  const early = await gqlAs(f.developer, `mutation($issue: ID!, $description: String!) { createSubmissionDraft(issueId: $issue, description: $description) { id } }`, { issue: f.issueId, description: "Too early" });
  expect(early.errors?.[0]?.extensions?.code).toBe("FORBIDDEN");
  expect(await f.prisma.submission.count({ where: { issueId: f.issueId } })).toBe(0);

  await fund(f);

  const developerCookie = (await login(walletOf(f, f.developer))).cookie;
  const patchId = await upload(developerCookie, "DELIVERY", f.issueId, "fix.patch", "text/x-diff", new TextEncoder().encode(spec.patch));
  const description = "Sửa lỗi phép tính: kết quả giờ khớp chính xác với tiêu chí đã duyệt.";
  const { createSubmissionDraft: draft } = await ok(f.developer, `mutation($issue: ID!, $description: String!, $files: [ID!]) { createSubmissionDraft(issueId: $issue, description: $description, attachmentIds: $files) { id } }`, { issue: f.issueId, description, files: [patchId] }) as { createSubmissionDraft: { id: string } };
  const prepare = `mutation($id: ID!) { prepareSubmitWork(submissionId: $id) { intentId method contractAddress data value } }`;
  expect((await gqlAs(f.developer, prepare, { id: draft.id })).errors?.[0]?.extensions?.code).toBe("TESTS_NOT_PASSED");
  await ok(f.developer, `mutation($id: ID!) { runSubmissionTests(submissionId: $id) { id } }`, { id: draft.id });
  const run = await waitFor(async () => {
    const r = await f.prisma.testRun.findFirst({ where: { submissionId: draft.id }, orderBy: { createdAt: "desc" } });
    return r && !["QUEUED", "RUNNING"].includes(r.status) && r;
  }, 300_000);
  expect(run.status, run.log ?? "").toBe("PASSED");

  const { prepareSubmitWork } = await ok(f.developer, prepare, { id: draft.id }) as { prepareSubmitWork: Prepared };
  await sendPrepared(f.developer, f.accounts[3]!, prepareSubmitWork);
  await waitFor(async () => (await f.prisma.submission.findUnique({ where: { id: draft.id } }))?.status === "SUBMITTED");
  const { issue } = await ok(f.client, `query($id: ID!) { issue(id: $id) { latestSubmission { description } } }`, { id: f.issueId }) as { issue: { latestSubmission: { description: string } } };
  expect(issue.latestSubmission.description).toBe(description);

  const requestChanges = `mutation($id: ID!, $notes: String!) { requestChanges(submissionId: $id, notes: $notes) { id } }`;
  const notes = "Vui lòng thêm kiểm tra cho số âm.";
  await ok(f.client, requestChanges, { id: draft.id, notes });
  await ok(f.client, requestChanges, { id: draft.id, notes });
  const reviewed = await f.prisma.submission.findUniqueOrThrow({ where: { id: draft.id }, include: { issue: true } });
  expect([reviewed.changesRequested, reviewed.reviewNotes, reviewed.issue.status]).toEqual([true, notes, "IN_PROGRESS"]);
  expect(await f.prisma.notification.count({ where: { userId: f.developer.id, type: "CHANGES_REQUESTED", body: notes, link: `/issues/${f.issueId}` } })).toBe(1);

  const fee = await feeUser(f);
  for (const user of [f.developer, fee]) if ((await claimable(f.prisma, user.walletAddress)) > 0n) await claimFunds(f, user);
  const escrowBefore = await tokenBalance(f, process.env.ESCROW_ADDRESS!);
  await releaseFunds(f);
  expect(await claimable(f.prisma, f.developer.walletAddress)).toBe(100_000_000n);
  expect(await claimable(f.prisma, fee.walletAddress)).toBe(10_000_000n);
  const developerBefore = await tokenBalance(f, f.developer.walletAddress);
  const feeBefore = await tokenBalance(f, fee.walletAddress);
  await claimFunds(f, f.developer);
  await claimFunds(f, fee);
  expect(await tokenBalance(f, f.developer.walletAddress) - developerBefore).toBe(100_000_000n);
  expect(await tokenBalance(f, fee.walletAddress) - feeBefore).toBe(10_000_000n);
  expect(escrowBefore - await tokenBalance(f, process.env.ESCROW_ADDRESS!)).toBe(110_000_000n);
  expect((await f.prisma.issue.findUniqueOrThrow({ where: { id: f.issueId } })).status).toBe("COMPLETED");
}

test.skipIf(!process.env.DOCKER_TESTS)("E40: a Vitest issue runs from source and strict criteria through a sandbox-verified patch to payout", () => submitPath(vitestSum), 900_000);
test.skipIf(!process.env.DOCKER_TESTS)("E40: a pytest issue runs from source and strict criteria through a sandbox-verified patch to payout", () => submitPath(pytestTotal), 900_000);
