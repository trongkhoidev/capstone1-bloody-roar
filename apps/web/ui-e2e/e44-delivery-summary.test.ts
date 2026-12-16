import { afterAll, beforeAll, expect, test } from "bun:test";
import { chromium, type Browser } from "@playwright/test";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { fixture } from "../../../tests/e2e/harness/fixture";
import { login } from "../../../tests/e2e/harness/wallet";
import { fund, walletOf } from "../../../tests/e2e/harness/funding";

let browser: Browser;
beforeAll(async () => { assertTestDatabase(process.env.TEST_DATABASE_URL); browser = await chromium.launch({ channel: "chrome" }); }, 120_000);
afterAll(() => browser?.close());

test("E44: the delivery summary keeps every typed character (US-196)", async () => {
  const f = await fixture();
  await fund(f);
  const cookie = (await login(walletOf(f, f.developer))).cookie, separator = cookie.indexOf("=");
  const context = await browser.newContext();
  try {
    await context.addCookies([{ name: cookie.slice(0, separator), value: cookie.slice(separator + 1), url: "http://localhost:4012" }]);
    const page = await context.newPage(); page.setDefaultTimeout(120_000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
    await page.goto(`http://localhost:4012/issues/${f.issueId}?tab=delivery`);
    const box = page.getByLabel("Summary of changes");
    await box.waitFor();
    const text = "fixed 'instal' -> 'install' in the README setup section. Verify by reading the setup section.";

    await box.click();
    await page.keyboard.type(text);
    expect(await box.inputValue()).toBe(text);

    await box.fill("");
    await box.click();
    for (const char of text) await page.keyboard.insertText(char);
    expect(await box.inputValue()).toBe(text);

    expect(errors.filter((message) => /Maximum update depth|#185/.test(message))).toEqual([]);
  } finally { await context.close(); }
}, 600_000);
