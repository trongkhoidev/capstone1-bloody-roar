import { afterAll, beforeAll, test } from "bun:test";
import { chromium, expect as baseExpect, type Browser, type Page } from "@playwright/test";
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { fixture } from "../../../tests/e2e/harness/fixture";
import { fund } from "../../../tests/e2e/harness/funding";
import { claimable } from "../../../tests/e2e/harness/payout";
import { strictIssue, vitestSum } from "../../../tests/e2e/harness/source";
import { login } from "../../../tests/e2e/harness/wallet";
import { waitFor } from "../../../tests/e2e/harness/waitFor";
import { injectWallet } from "./wallet";

const expect = baseExpect.configure({ timeout: 120_000 });

const BASE = "http://localhost:4012";
const uiLog = fileURLToPath(new URL("../../../tests/e2e/.run/ui.log", import.meta.url));
const shot = (name: string) => fileURLToPath(new URL(`../../../tests/e2e/.run/e46-${name}.png`, import.meta.url));
let browser: Browser;

beforeAll(async () => {
  assertTestDatabase(process.env.TEST_DATABASE_URL);
  browser = await chromium.launch({ channel: "chrome" });
}, 120_000);

afterAll(() => browser?.close());

async function asUser(account: string): Promise<Page> {
  const { cookie } = await login(account);
  const context = await browser.newContext();
  context.setDefaultTimeout(120_000);
  const [name, ...value] = cookie.split("=");
  await context.addCookies([{ name: name!, value: value.join("="), domain: "localhost", path: "/" }]);
  await injectWallet(context, account);
  const page = await context.newPage();
  page.on("pageerror", (error) => appendFileSync(uiLog, `[E46 ${account}] pageerror: ${error.message}\n`));
  page.on("console", (message) => { if (message.type() === "error") appendFileSync(uiLog, `[E46 ${account}] console error: ${message.text()}\n`); });
  return page;
}

test.skipIf(!process.env.DOCKER_TESTS)("E46: the developer uploads a patch, runs the sandbox and submits from the UI; the client reviews the Vietnamese delivery and releases", async () => {
  const f = await fixture();
  const { approve } = await strictIssue(f, vitestSum);
  await approve();
  await fund(f);
  const issueUrl = `${BASE}/issues/${f.issueId}?tab=delivery`;
  const summary = "Sửa lỗi phép cộng trong sum.ts. Kiểm tra: sum(2, 3) trả về 5, sum(0, 0) trả về 0.";

  const developer = await asUser(f.accounts[3]!);
  await developer.goto(issueUrl, { waitUntil: "domcontentloaded" });
  await developer.getByRole("textbox", { name: "Summary of changes" }).fill(summary);
  const [chooser] = await Promise.all([
    developer.waitForEvent("filechooser"),
    developer.getByText("Upload files", { exact: true }).click(),
  ]);
  await chooser.setFiles({ name: "fix.patch", mimeType: "", buffer: Buffer.from(vitestSum.patch) });
  const attached = developer.getByRole("list", { name: "Attached files" });
  await expect(attached.getByText("fix.patch")).toBeVisible();
  await expect(attached.getByText("Used to run tests")).toBeVisible();
  await expect(developer.getByRole("button", { name: "Remove fix.patch", exact: true })).toBeVisible();
  await expect(developer.getByText("Pull request URL (optional)")).toBeVisible();
  const attachment = await f.prisma.attachment.findFirstOrThrow({ where: { issueId: f.issueId, purpose: "DELIVERY", fileName: "fix.patch" } });
  expect([attachment.fileMime, attachment.status]).toEqual(["text/x-diff", "ATTACHED"]);

  const prepare = developer.getByRole("button", { name: "Prepare submission" });
  await expect(prepare).toBeDisabled();
  await developer.getByRole("button", { name: "Save and run tests" }).click();
  const checks = developer.getByRole("region", { name: "2. Automated checks" });
  await expect(checks.getByText(/Waiting to start|Running checks/)).toBeVisible();
  await expect(checks.getByRole("button", { name: /Running/ })).toBeDisabled();
  await developer.screenshot({ path: shot("running"), fullPage: true });
  const run = await waitFor(async () => {
    const r = await f.prisma.testRun.findFirst({ where: { issueId: f.issueId, kind: "SUBMISSION" }, orderBy: { createdAt: "desc" } });
    return r && !["QUEUED", "RUNNING"].includes(r.status) && r;
  }, 300_000);
  expect(run.status, run.log ?? "").toBe("PASSED");
  await expect(prepare).toBeEnabled({ timeout: 60_000 });
  await expect(checks).toContainText("All checks passed.");
  await checks.getByRole("button", { name: "Show results" }).click();
  await expect(checks.getByText("checks passed", { exact: true })).toBeVisible();
  await expect(developer.getByRole("region", { name: "1. Your changes" })).toContainText("draft saved");
  const review = developer.getByRole("region", { name: "3. AI review" });
  await expect(review.getByRole("heading", { name: "Code quality" })).toBeVisible();
  for (const area of ["Repo conventions", "Scope and paths", "Code review", "Security", "Tests"]) {
    await expect(review.getByText(area, { exact: true })).toBeVisible();
  }
  await expect(review.getByText(/^Checked with biome /)).toBeVisible();
  await developer.screenshot({ path: shot("passed"), fullPage: true });
  await prepare.click();
  await developer.getByRole("button", { name: "Submit for review" }).click();
  const submitted = await waitFor(() => f.prisma.submission.findFirst({ where: { issueId: f.issueId, status: "SUBMITTED" } }));
  expect(submitted.description).toBe(summary);

  const client = await asUser(f.accounts[2]!);
  await client.goto(issueUrl, { waitUntil: "domcontentloaded" });
  const deliveries = client.getByRole("region", { name: "Deliveries" });
  await expect(deliveries.getByText(summary, { exact: true })).toBeVisible();
  await expect(deliveries.getByRole("heading", { name: "Code quality" })).toBeVisible();
  const notes = "Vui lòng thêm kiểm tra cho số âm và ghi chú cách chạy lại.";
  await deliveries.getByRole("textbox", { name: "Review notes" }).fill(notes);
  await deliveries.getByRole("button", { name: "Request changes" }).click();
  await waitFor(async () => (await f.prisma.submission.findUnique({ where: { id: submitted.id } }))?.changesRequested === true);
  const sent = deliveries.getByRole("status", { name: "Review sent" });
  await expect(sent).toContainText(notes);
  await expect(deliveries.getByRole("textbox", { name: "Review notes" })).toHaveCount(0);
  await client.screenshot({ path: shot("changes-requested"), fullPage: true });
  expect((await f.prisma.issue.findUniqueOrThrow({ where: { id: f.issueId } })).status).toBe("IN_PROGRESS");
  await developer.reload({ waitUntil: "domcontentloaded" });
  await expect(developer.getByRole("region", { name: "Deliveries" }).getByText(notes)).toBeVisible();

  const owed = await claimable(f.prisma, f.developer.walletAddress), fee = await claimable(f.prisma, f.feeRecipient);
  await client.reload({ waitUntil: "domcontentloaded" });
  await client.getByRole("region", { name: "Deliveries" }).getByRole("button", { name: "Edit review" }).click();
  await client.getByRole("region", { name: "Deliveries" }).getByRole("button", { name: "Release" }).click();
  const release = client.getByRole("dialog", { name: "Release payment" });
  await expect(release.getByTestId("release-developer")).toHaveText("100 USDC");
  await expect(release.getByTestId("release-fee")).toHaveText("10 USDC");
  await expect(release.getByTestId("release-total")).toHaveText("110 USDC");
  const boxes = release.getByRole("checkbox");
  await expect(boxes).toHaveCount(vitestSum.checks.length);
  for (const box of await boxes.all()) await box.check();
  await release.getByRole("button", { name: "Confirm release" }).click();
  await waitFor(async () => (await f.prisma.issue.findUnique({ where: { id: f.issueId } }))?.status === "COMPLETED");
  await waitFor(async () => (await claimable(f.prisma, f.developer.walletAddress)) - owed === 100_000_000n);
  await waitFor(async () => (await claimable(f.prisma, f.feeRecipient)) - fee === 10_000_000n);
}, 900_000);
