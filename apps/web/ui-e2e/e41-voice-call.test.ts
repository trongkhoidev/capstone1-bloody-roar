import { afterAll, beforeAll, expect, test } from "bun:test";
import { chromium, expect as baseBrowserExpect, type Browser, type BrowserContext } from "@playwright/test";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { fixture } from "../../../tests/e2e/harness/fixture";
import { login } from "../../../tests/e2e/harness/wallet";
import { walletOf } from "../../../tests/e2e/harness/funding";

let browser: Browser;
const browserExpect = baseBrowserExpect.configure({ timeout: 120_000 });
beforeAll(async () => {
  assertTestDatabase(process.env.TEST_DATABASE_URL);
  browser = await chromium.launch({ channel: "chrome", args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
}, 120_000);
afterAll(() => browser?.close());

test("E41: client calls the developer, the developer answers, the call ends with a SYSTEM line", async () => {
  const f = await fixture();
  expect((await f.select(f.applicationId)).errors).toBeUndefined();
  const room = await f.prisma.conversation.findFirstOrThrow({ where: { issueId: f.issueId, kind: "ISSUE_WORK" } });
  const contexts: BrowserContext[] = [];
  try {
    const pages = [];
    for (const user of [f.client, f.developer]) {
      const cookie = (await login(walletOf(f, user))).cookie, separator = cookie.indexOf("=");
      const context = await browser.newContext({ permissions: ["microphone"] }); contexts.push(context);
      await context.addCookies([{ name: cookie.slice(0, separator), value: cookie.slice(separator + 1), url: "http://localhost:4012" }]);
      const page = await context.newPage(); page.setDefaultTimeout(120_000);
      await page.goto(`http://localhost:4012/messages?c=${room.id}`);
      pages.push(page.locator('section[aria-label="Task chat"]'));
    }
    const [caller, callee] = pages as [typeof pages[number], typeof pages[number]];
    for (const page of pages) await browserExpect(page.getByRole("button", { name: "Call", exact: true })).toBeVisible();
    await caller.getByRole("button", { name: "Call", exact: true }).click();
    await browserExpect(callee.getByRole("alert").getByText(/is calling/)).toBeVisible();
    await callee.getByRole("button", { name: "Accept", exact: true }).click();
    await browserExpect(caller.getByRole("button", { name: "Mute microphone" })).toBeVisible();
    await browserExpect(caller.getByRole("timer")).toHaveText(/^\d{2}:\d{2}$/);
    await callee.getByRole("button", { name: "End", exact: true }).click();
    for (const page of [caller, callee]) await browserExpect(page.getByText(/^Voice call by .+, \d{2}:\d{2}$/)).toBeVisible();
    expect(await f.prisma.message.count({ where: { conversationId: room.id, type: "SYSTEM", content: { startsWith: "Voice call by" } } })).toBe(1);
  } finally { for (const context of contexts) await context.close(); }
}, 240_000);
