import { chromium, type Page } from "@playwright/test";
import { login } from "../../../tests/e2e/harness/wallet";
import { injectWallet } from "./wallet";

const BASE = "http://localhost:4012";
const OUT = Bun.argv[2]!;
const only = Bun.argv.slice(3);
const ids = await Bun.file(new URL("../../../tests/e2e/shots/ids.json", import.meta.url)).json();
const A = ids.accounts;
type Act = (p: Page) => Promise<void>;
type Shot = { id: string; path: string; as?: string; mobile?: boolean; full?: boolean; act?: Act };
const wait = (ms: number): Act => (p) => p.waitForTimeout(ms);
const tab = (name: RegExp): Act => async (p) => { await p.getByRole("tab", { name }).click(); await p.waitForTimeout(2000); };
const click = (name: string | RegExp, role: "button" | "link" | "tab" = "button"): Act => async (p) => { await p.getByRole(role, { name }).first().click(); await p.waitForTimeout(1500); };
const testid = (id: string): Act => async (p) => { await p.getByTestId(id).first().click(); await p.waitForTimeout(1500); };
const scrollTo = (t: string | RegExp): Act => async (p) => { await p.getByText(t).first().waitFor({ state: "visible" }); await p.waitForTimeout(1500); await p.getByText(t).first().evaluate((el) => el.scrollIntoView({ block: "start", behavior: "instant" })); await p.evaluate(() => window.scrollBy({ top: -110, behavior: "instant" })); await p.waitForTimeout(800); };
const seq = (...fs: Act[]): Act => async (p) => { for (const f of fs) await f(p); };
const dark: Act = seq(click("Network & Preferences"), click(/dark/i), async (p) => { await p.keyboard.press("Escape"); await p.mouse.click(5, 400); await p.waitForTimeout(800); });
const iss = (k: string) => `/issues/${ids[k]}`;

const shots: Shot[] = [
  { id: "UI-01", path: "/" },
  { id: "UI-02", path: "/marketplace" },
  { id: "UI-03", path: iss("open") },
  { id: "UI-04", path: iss("submitted"), act: tab(/Delivery/) },
  { id: "UI-05", path: iss("open"), act: tab(/Escrow/) },
  { id: "UI-06", path: iss("open"), as: A.client, act: scrollTo(/Review Applicants/) },
  { id: "UI-07", path: iss("open"), as: A.outsider, act: scrollTo(/Apply/) },
  { id: "UI-08", path: iss("funded"), as: A.developer, act: seq(tab(/Delivery/), scrollTo(/Submit your delivery/)) },
  { id: "UI-09", path: iss("submitted"), as: A.client, act: seq(tab(/Delivery/), scrollTo(/Work Submissions/)) },
  { id: "UI-10", path: iss("funded"), as: A.developer, act: seq(tab(/Chat|Room/), wait(2500)) },
  { id: "UI-11", path: iss("submitted"), as: A.client, act: seq(tab(/Delivery/), click("Raise dispute"), scrollTo(/Raise dispute/)) },
  { id: "UI-12", path: iss("open"), as: A.client, act: scrollTo(/Acceptance criteria/i) },
  { id: "UI-13", path: "/issues/create", as: A.client },
  { id: "UI-14", path: "/issues/create", as: A.developer },
  { id: "UI-15", path: "/dashboard", as: A.client },
  { id: "UI-16", path: "/dashboard", as: A.client, act: click("Posted") },
  { id: "UI-17", path: "/dashboard", as: A.developer, act: click("Assigned to me") },
  { id: "UI-18", path: "/dashboard", as: A.developer, act: click("Applications") },
  { id: "UI-19", path: "/profile", as: A.developer },
  { id: "UI-20", path: "/profile", as: A.client },
  { id: "UI-21", path: "/admin", as: A.admin },
  { id: "UI-22", path: "/dashboard", act: click(/Connect wallet/) },
  { id: "UI-23", path: "/dashboard", as: A.client, act: testid("user-menu-btn") },
  { id: "UI-24", path: "/dashboard", as: A.client, act: click(/^Notifications/) },
  { id: "UI-25", path: "/", mobile: true, act: click("Open Navigation Menu") },
  { id: "UI-26", path: "/dashboard" },
  { id: "UI-27", path: "/profile" },
  { id: "UI-28", path: "/issues/create" },
  { id: "UI-29", path: "/admin" },
  { id: "UI-30", path: "/issues/does-not-exist" },
  { id: "UI-31", path: iss("open"), as: A.developer, act: scrollTo(/Discussion/) },
  { id: "UI-32", path: "/marketplace?search=zzzzqqq" },
  { id: "UI-33", path: "/", act: dark },
  { id: "UI-34", path: "/marketplace", act: testid("toggle-filters-button") },
  { id: "UI-35", path: "/", act: click("Network & Preferences") },
  { id: "UI-36", path: `/messages?c=${ids.roomA}`, as: A.client, act: wait(2500) },
  { id: "UI-37", path: `/messages?c=${ids.roomA}`, as: A.developer, mobile: true, act: wait(2500) },
  { id: "UI-38", path: "/guide" },
  { id: "UI-39", path: iss("open"), as: A.client, act: scrollTo("Source code for testing") },
  { id: "UI-40", path: iss("reuse"), as: A.developer, act: scrollTo(/[Rr]euse/) },
  { id: "UI-41", path: iss("funded"), as: A.client, full: true, act: async (p) => { await p.getByText("Propose settlement").first().waitFor({ state: "visible" }); await p.waitForTimeout(1500); } },
  { id: "UI-42", path: iss("disputed"), as: A.developer, act: scrollTo("Escrow actions") },
  { id: "UI-43", path: iss("done"), as: A.client, full: true, act: async (p) => { await p.getByText("Review the developer").first().waitFor({ state: "visible" }); await p.waitForTimeout(1500); } },
  { id: "UI-44", path: "/dashboard", as: A.developer },
  { id: "UI-45", path: `/users/${ids.developerId}` },
  { id: "UI-46", path: "/dashboard", act: seq(click(/Connect wallet/), async (p) => { await p.getByTestId("tab-social-btn").click({ force: true }); await p.waitForTimeout(1500); }) },
];

const browser = await chromium.launch();
const cookies = new Map<string, string>();
const failed: string[] = [];
for (const s of shots) {
  if (only.length && !only.includes(s.id)) continue;
  const context = await browser.newContext({ viewport: s.mobile ? { width: 375, height: 812 } : { width: 1440, height: 900 }, deviceScaleFactor: s.mobile ? 2 : 1.25 });
  context.setDefaultTimeout(60_000);
  if (s.as) {
    if (!cookies.has(s.as)) cookies.set(s.as, (await login(s.as)).cookie);
    const c = cookies.get(s.as)!, i = c.indexOf("=");
    await context.addCookies([{ name: c.slice(0, i), value: c.slice(i + 1), url: BASE }]);
    await injectWallet(context, s.as);
  }
  const page = await context.newPage();
  try {
    await page.goto(BASE + s.path, { waitUntil: "networkidle", timeout: 240_000 });
    await page.waitForTimeout(2500);
    if (s.act) await s.act(page);
    await page.screenshot({ path: `${OUT}/${s.id}.png`, fullPage: s.full ?? false });
    console.log("ok", s.id);
  } catch (e) { failed.push(s.id); console.log("FAIL", s.id, (e as Error).message.split("\n")[0]); await Bun.file(`${OUT}/${s.id}.png`).delete().catch(() => {}); await page.screenshot({ path: `${OUT}/${s.id}.fail.png` }).catch(() => {}); }
  await context.close();
}
await browser.close();
if (failed.length) console.error("failed:", failed.join(" "));
process.exit(failed.length ? 1 : 0);
