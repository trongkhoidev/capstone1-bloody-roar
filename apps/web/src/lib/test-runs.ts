import { sourceReleased } from "@bloody-roar/shared/source-security";
import type { Prisma } from "@bloody-roar/database";
import { executableCases, submissionPatch, testBundleSha256 } from "@bloody-roar/shared/test-runner";
import { passedEnough } from "@bloody-roar/shared/test-verdict";
export { executableCases, submissionPatch } from "@bloody-roar/shared/test-runner";
import { gqlError } from "../graphql/errors";

export async function queueBaseCheck(tx: Prisma.TransactionClient, issueId: string) {
  if (await tx.testRun.findFirst({ where: { issueId, status: { in: ["QUEUED", "RUNNING"] } } })) throw gqlError("Tests are already running", "TEST_RUN_ACTIVE");
  const cases = await executableCases(tx, issueId, false);
  if (!cases.length) throw gqlError("No executable tests", "NO_EXECUTABLE_TESTS");
  const source = await tx.sourceSnapshot.findUnique({ where: { issueId } });
  if (!source || !sourceReleased(source) || !source.framework) throw gqlError("Source snapshot is not ready", "SOURCE_NOT_READY");
  return tx.testRun.create({ data: { issueId, kind: "BASE_CHECK", bundleSha256: testBundleSha256(cases) } });
}
export async function assertSubmissionTestsPassed(tx: Prisma.TransactionClient, submission: { id: string; issueId: string; developerId: string; manifest: unknown }) {
  const cases = await executableCases(tx, submission.issueId, true);
  if (!cases.length) return;
  const patch = await submissionPatch(tx, submission);
  const run = patch?.sha256 && await tx.testRun.findFirst({ where: { submissionId: submission.id, kind: "SUBMISSION", status: { in: ["PASSED", "FAILED"] }, bundleSha256: testBundleSha256(cases), patchSha256: patch.sha256 }, orderBy: { createdAt: "desc" } });
  if (!run || (run.status !== "PASSED" && !passedEnough(cases.map(({ id }) => id), run.results))) throw gqlError("Run the approved tests on this draft and pass at least half of them first", "TESTS_NOT_PASSED");
}
