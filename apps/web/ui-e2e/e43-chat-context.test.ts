import { afterAll, beforeAll, expect, test } from "bun:test";
import { chromium, expect as baseBrowserExpect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { fixture } from "../../../tests/e2e/harness/fixture";
import { gql, gqlAs } from "../../../tests/e2e/harness/gql";
import { login } from "../../../tests/e2e/harness/wallet";
import { fund, walletOf } from "../../../tests/e2e/harness/funding";
import { releaseFunds, submitWork } from "../../../tests/e2e/harness/work";

let browser: Browser;
const browserExpect = baseBrowserExpect.configure({ timeout: 120_000 });
beforeAll(async () => { assertTestDatabase(process.env.TEST_DATABASE_URL); browser = await chromium.launch({ channel: "chrome" }); }, 120_000);
afterAll(() => browser?.close());

test("E43: chat header shows the agreed deadline, opens the source and checks from the inbox and the Chat tab, and follows the escrow live (US-172)", async () => {
  const f = await fixture();
  const applicationChat = await gqlAs(f.client, `mutation($id: ID!) { openApplicationChat(applicationId: $id) }`, { id: f.applicationId });
  expect(applicationChat.errors).toBeUndefined();
  const applicationRoom = applicationChat.data?.openApplicationChat as string;
  const contexts: BrowserContext[] = [];
  const chat = (page: Page) => page.locator('section[aria-label="Task chat"]');
  const pageAs = async (user: typeof f.client, path: string) => {
    const cookie = (await login(walletOf(f, user))).cookie, separator = cookie.indexOf("=");
    const context = await browser.newContext(); contexts.push(context);
    await context.addCookies([{ name: cookie.slice(0, separator), value: cookie.slice(separator + 1), url: "http://localhost:4012" }]);
    const page = await context.newPage(); page.setDefaultTimeout(120_000);
    await page.goto(`http://localhost:4012${path}`);
    return page;
  };
  const applicant = await pageAs(f.developer, `/messages?c=${applicationRoom}`);
  await browserExpect(chat(applicant).getByText("Open", { exact: true })).toBeVisible();
  await browserExpect(chat(applicant).getByRole("group", { name: "Suggested questions" })).toBeVisible();
  const owner = await pageAs(f.client, `/messages?c=${applicationRoom}`);
  await chat(owner).getByRole("link", { name: /1 criterion/ }).click();
  await browserExpect(owner.getByRole("tab", { name: /overview/i })).toHaveAttribute("aria-selected", "true");
  await browserExpect(owner.locator("details#source-checks")).toHaveAttribute("open", "");

  const selection = await gql(`mutation($issue: ID!, $application: ID!, $deadline: String!) { selectDeveloper(issueId: $issue, applicationId: $application, deliveryDeadline: $deadline) { id } }`,
    { issue: f.issueId, application: f.applicationId, deadline: f.deadline }, (await login(walletOf(f, f.client))).cookie);
  expect(selection.errors).toBeUndefined();
  f.select = async () => selection;
  await browserExpect(chat(applicant).getByText("Awaiting funding", { exact: true })).toBeVisible();
  await browserExpect(chat(applicant).getByText(/Read-only now/)).toBeVisible();
  const reservation = await f.prisma.fundingReservation.findFirstOrThrow({ where: { issueId: f.issueId, status: "AWAITING_FUNDING" } });
  const opened = await gqlAs(f.client, `mutation($id: ID!) { workConversation(issueId: $id) }`, { id: f.issueId });
  expect(opened.errors).toBeUndefined();
  const room = opened.data?.workConversation as string;
  const expectDue = async (page: Page) => {
    const due = await page.evaluate((iso) => new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(iso)), reservation.deliveryDeadline.toISOString());
    await browserExpect(chat(page).getByText(`Due ${due}`, { exact: true })).toBeVisible();
  };
  try {
    const inbox: Page[] = [];
    for (const user of [f.client, f.developer]) {
      const page = await pageAs(user, `/messages?c=${room}`);
      await browserExpect(chat(page).getByText("Awaiting funding", { exact: true })).toBeVisible();
      await expectDue(page);
      inbox.push(page);
    }
    await fund(f);
    for (const page of inbox) {
      await browserExpect(chat(page).getByText("In progress", { exact: true })).toBeVisible();
      await browserExpect(chat(page).getByRole("group", { name: "Suggested questions" })).toBeVisible();
    }
    await browserExpect(chat(applicant).getByText("In progress", { exact: true })).toBeVisible();

    const client = await pageAs(f.client, `/issues/${f.issueId}?tab=chat`);
    await expectDue(client);
    await chat(client).getByRole("link", { name: /1 criterion/ }).click();
    await browserExpect(client.getByRole("tab", { name: /overview/i })).toHaveAttribute("aria-selected", "true");
    await browserExpect(client.locator("#source-checks")).toBeFocused();

    const developer = await pageAs(f.developer, `/issues/${f.issueId}?tab=chat`);
    await browserExpect(chat(developer).getByText("In progress", { exact: true })).toBeVisible();
    await expectDue(developer);
    await submitWork(f, "Fixed the duplicate retries.");
    await releaseFunds(f);
    await browserExpect(chat(developer).getByText("Completed", { exact: true })).toBeVisible();
    await browserExpect(chat(developer).getByRole("group", { name: "Suggested questions" })).toHaveCount(0);
  } finally { for (const context of contexts) await context.close(); }
}, 600_000);
