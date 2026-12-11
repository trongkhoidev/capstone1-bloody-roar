import { afterAll, beforeAll, expect, test } from "bun:test";
import { chromium, expect as baseBrowserExpect, type Browser, type BrowserContext } from "@playwright/test";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { fixture } from "../../../tests/e2e/harness/fixture";
import { gqlAs } from "../../../tests/e2e/harness/gql";
import { login } from "../../../tests/e2e/harness/wallet";
import { walletOf } from "../../../tests/e2e/harness/funding";

let browser: Browser;
const browserExpect = baseBrowserExpect.configure({ timeout: 120_000 });
beforeAll(async () => { assertTestDatabase(process.env.TEST_DATABASE_URL); browser = await chromium.launch({ channel: "chrome" }); }, 120_000);
afterAll(() => browser?.close());

const channels = (css: string) => css.match(/[\d.]+/g)!.map(Number);
const luminance = ([r, g, b]: number[]) => {
  const [lr, lg, lb] = [r!, g!, b!].map((c) => c / 255).map((c) => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lr! + 0.7152 * lg! + 0.0722 * lb!;
};
const contrast = (a: number[], b: number[]) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

test("E42: selected chat text stays readable on own and other bubbles in light and dark themes (US-175)", async () => {
  const f = await fixture();
  const opened = await gqlAs(f.client, `mutation($id: ID!) { openApplicationChat(applicationId: $id) }`, { id: f.applicationId });
  expect(opened.errors).toBeUndefined();
  const room = opened.data?.openApplicationChat as string;
  const own = `Client note ${f.issueId}`, other = `Applicant note ${f.issueId}`;
  for (const [actor, text] of [[f.client, own], [f.developer, other]] as const) {
    const sent = await gqlAs(actor, `mutation($id: ID!, $text: String!) { sendMessage(conversationId: $id, content: $text) { id } }`, { id: room, text });
    expect(sent.errors).toBeUndefined();
  }
  const cookie = (await login(walletOf(f, f.client))).cookie, separator = cookie.indexOf("=");
  for (const theme of ["light", "dark"]) {
    const context: BrowserContext = await browser.newContext();
    try {
      await context.addCookies([{ name: cookie.slice(0, separator), value: cookie.slice(separator + 1), url: "http://localhost:4012" }]);
      await context.addInitScript((value) => localStorage.setItem("bloody-roar-theme", value), theme);
      const page = await context.newPage(); page.setDefaultTimeout(120_000);
      await page.goto(`http://localhost:4012/messages?c=${room}`);
      await browserExpect(page.locator("html")).toHaveClass(theme === "dark" ? /\bdark\b/ : /\blight\b/);
      for (const text of [own, other]) {
        const message = page.locator('section[aria-label="Task chat"]').getByText(text, { exact: true });
        await browserExpect(message).toBeVisible();
        const selection = await message.evaluate((node) => {
          const style = getComputedStyle(node, "::selection");
          return { background: style.backgroundColor, color: style.color };
        });
        const background = channels(selection.background);
        expect(background[3] ?? 1).toBe(1);
        expect(contrast(background, channels(selection.color))).toBeGreaterThanOrEqual(4.5);
      }
    } finally { await context.close(); }
  }
}, 240_000);
