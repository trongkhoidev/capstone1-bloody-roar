import { afterAll, beforeAll, test } from "bun:test";
import { chromium, expect as baseBrowserExpect, type Browser } from "@playwright/test";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { fixture } from "../../../tests/e2e/harness/fixture";
import { login } from "../../../tests/e2e/harness/wallet";
import { fund, walletOf } from "../../../tests/e2e/harness/funding";
import { releaseFunds, submitWork } from "../../../tests/e2e/harness/work";

let browser: Browser;
const browserExpect = baseBrowserExpect.configure({ timeout: 120_000 });
beforeAll(async () => { assertTestDatabase(process.env.TEST_DATABASE_URL); browser = await chromium.launch({ channel: "chrome" }); }, 120_000);
afterAll(() => browser?.close(), 60_000);

test("E45: the bounty room of a completed bounty is read-only (WRC-004, US-37)", async () => {
  const f = await fixture();
  await fund(f);
  await submitWork(f, "Fixed the duplicate retries.");
  await releaseFunds(f);
  await browserExpect.poll(async () => (await f.prisma.issue.findUniqueOrThrow({ where: { id: f.issueId } })).status).toBe("COMPLETED");
  const cookie = (await login(walletOf(f, f.client))).cookie, separator = cookie.indexOf("=");
  const context = await browser.newContext();
  try {
    await context.addCookies([{ name: cookie.slice(0, separator), value: cookie.slice(separator + 1), url: "http://localhost:4012" }]);
    const page = await context.newPage(); page.setDefaultTimeout(120_000);
    await page.goto(`http://localhost:4012/issues/${f.issueId}?tab=chat`);
    const room = page.locator('section[aria-label="Task chat"]');
    await browserExpect(room.getByTestId("chat-read-only")).toHaveText("Read-only now. The bounty is complete, or a dispute is under review.");
    await browserExpect(room.getByPlaceholder("Write a message…")).toHaveCount(0);
    await browserExpect(room.getByRole("button", { name: "Send message" })).toHaveCount(0);
  } finally { await context.close(); }
}, 600_000);
