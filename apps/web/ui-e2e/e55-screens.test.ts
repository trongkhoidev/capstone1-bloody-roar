import { afterAll, beforeAll, expect, test } from "bun:test";
import { chromium, expect as browserExpect, type Browser, type Locator, type Page } from "@playwright/test";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { fixture } from "../../../tests/e2e/harness/fixture";
import { fund, walletOf } from "../../../tests/e2e/harness/funding";
import { login } from "../../../tests/e2e/harness/wallet";
import { submitWork } from "../../../tests/e2e/harness/work";
import { injectWallet } from "./wallet";

const BASE = "http://localhost:4012";
const WIDTHS = [360, 768, 1440] as const;
const runDir = fileURLToPath(new URL("../../../tests/e2e/.run/", import.meta.url));
const results = `${runDir}ui-screens.jsonl`;
let browser: Browser;

beforeAll(async () => {
  assertTestDatabase(process.env.TEST_DATABASE_URL);
  mkdirSync(runDir, { recursive: true });
  writeFileSync(results, "");
  browser = await chromium.launch({ channel: "chrome" });
}, 120_000);

afterAll(() => browser?.close());

async function asUser(wallet: string) {
  const { cookie } = await login(wallet);
  const context = await browser.newContext();
  context.setDefaultTimeout(120_000);
  const separator = cookie.indexOf("=");
  await context.addCookies([{ name: cookie.slice(0, separator), value: cookie.slice(separator + 1), url: BASE }]);
  await injectWallet(context, wallet);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  return { page, errors };
}

async function check(screen: string, wallet: string, path: string, anchor: (page: Page) => Locator, open?: (page: Page) => Promise<void>) {
  const { page, errors } = await asUser(wallet);
  try {
    for (const width of WIDTHS) {
      errors.length = 0;
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${BASE}${path}`);
      await open?.(page);
      await browserExpect(anchor(page)).toBeVisible({ timeout: 120_000 });
      const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      const row = { screen, path, width, anchorVisible: true, scrollWidth, overflow: scrollWidth > width, pageErrors: [...errors] };
      appendFileSync(results, `${JSON.stringify(row)}\n`);
      expect(row.overflow).toBe(false);
      expect(row.pageErrors).toEqual([]);
    }
  } finally {
    await page.context().close();
  }
}

test("E55: main screens load without overflow or page errors at 360, 768 and 1440 px", async () => {
  const f = await fixture();
  const client = walletOf(f, f.client), developer = walletOf(f, f.developer);
  const issue = `/issues/${f.issueId}`;
  const { title } = await f.prisma.issue.findUniqueOrThrow({ where: { id: f.issueId }, select: { title: true } });
  const deliveryTab = async (page: Page) => { await page.getByRole("tab", { name: /Delivery & Submissions/ }).click(); };

  await check("post-bounty", client, "/issues/create", (page) => page.getByRole("heading", { name: "Post a bounty" }));
  await check("issue", developer, issue, (page) => page.getByRole("heading", { name: title }));
  await fund(f);
  await check("submit", developer, issue, (page) => page.getByRole("textbox", { name: "Summary of changes" }), deliveryTab);
  await submitWork(f, "Delivery for the UI screen check");
  await check("review", client, issue, (page) => page.getByRole("button", { name: "Release" }), deliveryTab);
  await check("inbox", client, "/messages", (page) => page.getByRole("heading", { name: "Messages" }));
}, 600_000);
