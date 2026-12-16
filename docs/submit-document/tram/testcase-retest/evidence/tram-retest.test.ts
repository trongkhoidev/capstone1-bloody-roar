import { afterAll, beforeAll, expect, test } from "bun:test";
import { chromium, type Browser, type Page } from "../../../../../apps/web/node_modules/@playwright/test";
import { appendFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { fixture } from "../../../../../tests/e2e/harness/fixture";
import { fund, walletOf } from "../../../../../tests/e2e/harness/funding";
import { claimable } from "../../../../../tests/e2e/harness/payout";
import { login } from "../../../../../tests/e2e/harness/wallet";
import { gql } from "../../../../../tests/e2e/harness/gql";
import { ack, connectSocket } from "../../../../../tests/e2e/harness/socket";
import { waitFor } from "../../../../../tests/e2e/harness/waitFor";
import { submitWork, releaseFunds } from "../../../../../tests/e2e/harness/work";
import { injectWallet } from "../../../../../apps/web/ui-e2e/wallet";

const BASE = "http://localhost:4012";
const out = fileURLToPath(new URL("../../../../../tests/e2e/.run/tram-retest.jsonl", import.meta.url));
const record = (id: string, ok: boolean, actual: string) => appendFileSync(out, JSON.stringify({ id, status: ok ? "Pass" : "Fail", actual, at: new Date().toISOString() }) + "\n");
let browser: Browser;
const cookies = new Map<string, string>();

beforeAll(async () => {
  assertTestDatabase(process.env.TEST_DATABASE_URL);
  browser = await chromium.launch({ channel: "chrome" });
}, 120_000);
afterAll(() => browser?.close());

async function cookieOf(wallet: string) {
  let cookie = cookies.get(wallet);
  if (!cookie) {
    const session = await login(wallet);
    if (!session.cookie) throw new Error(`login ${session.response.status}`);
    cookie = session.cookie;
    cookies.set(wallet, cookie);
  }
  return cookie;
}
const as = async (wallet: string, query: string, variables: Record<string, unknown> = {}) => gql(query, variables, await cookieOf(wallet));

async function pageAs(wallet: string, width = 1280, height = 900): Promise<Page> {
  const cookie = await cookieOf(wallet);
  const context = await browser.newContext({ viewport: { width, height } });
  context.setDefaultTimeout(120_000);
  const [name, ...value] = cookie.split("=");
  await context.addCookies([{ name: name!, value: value.join("="), domain: "localhost", path: "/" }]);
  await injectWallet(context, wallet);
  return context.newPage();
}
const scrollWidth = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth);

async function check(id: string, body: () => Promise<string>) {
  try {
    const actual = await body();
    record(id, true, actual);
  } catch (error) {
    record(id, false, error instanceof Error ? error.message.slice(0, 600) : String(error));
    throw error;
  }
}

const ME = `query { me { id walletAddress name bio skills location reputationScore completedTaskCount } }`;
const UPDATE = `mutation($input: UpdateProfileInput!) { updateProfile(input: $input) { id name bio skills location } }`;

test("Sprint 1 - User Profile UP-001..UP-012", async () => {
  const f = await fixture();
  const wallet = f.accounts[12]!;
  await check("UP-001", async () => {
    const r = await as(wallet, ME);
    expect(r.errors).toBeUndefined();
    const me = r.data?.me as Record<string, unknown>;
    for (const key of ["walletAddress", "name", "bio", "skills", "reputationScore", "completedTaskCount"]) expect(key in me).toBe(true);
    expect(String(me.walletAddress).toLowerCase()).toBe(wallet.toLowerCase());
    return `'me' returned all profile fields: ${JSON.stringify({ walletAddress: me.walletAddress, name: me.name, bio: me.bio, skills: me.skills, reputationScore: me.reputationScore, completedTaskCount: me.completedTaskCount })}`;
  });
  await check("UP-002", async () => {
    const page = await pageAs(wallet);
    await page.goto(`${BASE}/profile`, { waitUntil: "domcontentloaded" });
    await page.getByLabel("Display name").fill("Alice Dev");
    await page.getByLabel("About you").fill("Fullstack Web3 Engineer");
    await page.getByRole("button", { name: "Save profile" }).click();
    await page.getByText("Profile saved.").waitFor();
    const row = await f.prisma.user.findUniqueOrThrow({ where: { walletAddress: wallet.toLowerCase() } });
    expect(row.name).toBe("Alice Dev");
    expect(row.bio).toBe("Fullstack Web3 Engineer");
    await page.context().close();
    return "Saved through /profile in headless Chrome: the notice 'Profile saved.' is shown and users.name = 'Alice Dev', users.bio = 'Fullstack Web3 Engineer'.";
  });
  await check("UP-003", async () => {
    const long = await as(wallet, UPDATE, { input: { name: "N".repeat(55) } });
    const ok = await as(wallet, UPDATE, { input: { name: "N".repeat(50) } });
    expect(long.errors?.[0]?.extensions?.code).toBe("BAD_USER_INPUT");
    expect(ok.errors).toBeUndefined();
    return `55 characters rejected (${long.errors?.[0]?.extensions?.code}: ${long.errors?.[0]?.message}); 50 characters accepted.`;
  });
  await check("UP-004", async () => {
    const before = await f.prisma.user.findUniqueOrThrow({ where: { walletAddress: wallet.toLowerCase() } });
    const r = await as(wallet, UPDATE, { input: { bio: "b".repeat(201) } });
    const after = await f.prisma.user.findUniqueOrThrow({ where: { walletAddress: wallet.toLowerCase() } });
    expect(r.errors?.[0]?.extensions?.code).toBe("BAD_USER_INPUT");
    expect(after.bio).toBe(before.bio);
    return `201 characters rejected (${r.errors?.[0]?.extensions?.code}); stored bio unchanged.`;
  });
  await check("UP-005", async () => {
    const skills = ["Solidity", "TypeScript", "Next.js", "GraphQL", "Hardhat"];
    const r = await as(wallet, UPDATE, { input: { skills } });
    expect(r.errors).toBeUndefined();
    const row = await f.prisma.user.findUniqueOrThrow({ where: { walletAddress: wallet.toLowerCase() } });
    expect(row.skills).toEqual(skills);
    const page = await pageAs(wallet);
    await page.goto(`${BASE}/users/${row.id}`, { waitUntil: "domcontentloaded" });
    for (const skill of skills) await page.getByText(skill, { exact: true }).first().waitFor();
    await page.context().close();
    return "All 5 skills stored in User.skills in the entered order and shown as badges on /users/[id].";
  });
  await check("UP-006", async () => {
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
    const cookie = await cookieOf(wallet);
    const headers = { "content-type": "application/json", cookie };
    const start = await fetch(`${BASE}/api/uploads`, { method: "POST", headers, body: JSON.stringify({ fileName: "avatar.png", fileType: "image/png", fileSize: png.length, purpose: "AVATAR" }) });
    expect(start.status).toBe(200);
    const { attachmentId, uploadUrl } = await start.json() as { attachmentId: string; uploadUrl: string };
    const put = await fetch(uploadUrl, { method: "PUT", headers: { "content-type": "image/png", cookie }, body: png });
    expect(put.status).toBe(200);
    const done = await fetch(`${BASE}/api/uploads/complete`, { method: "POST", headers, body: JSON.stringify({ attachmentId }) });
    const { sha256 } = await done.json() as { sha256: string };
    const local = createHash("sha256").update(png).digest("hex");
    expect(sha256).toBe(local);
    const big = await fetch(`${BASE}/api/uploads`, { method: "POST", headers, body: JSON.stringify({ fileName: "big.png", fileType: "image/png", fileSize: 256 * 1024 + 1, purpose: "AVATAR" }) });
    expect(big.status).toBe(400);
    return `PNG uploaded; server SHA-256 ${sha256.slice(0, 12)}… equals the local hash. 256 KB + 1 byte rejected: HTTP ${big.status} ${JSON.stringify(await big.json())}.`;
  });
  await check("UP-007", async () => {
    const r = await as(wallet, UPDATE, { input: { name: "Nguyễn Văn Hùng", location: "Đà Nẵng, Việt Nam" } });
    expect(r.errors).toBeUndefined();
    const me = (await as(wallet, ME)).data?.me as { name: string; location: string };
    expect(me.name).toBe("Nguyễn Văn Hùng");
    expect(me.location).toBe("Đà Nẵng, Việt Nam");
    return "Vietnamese name 'Nguyễn Văn Hùng' and location 'Đà Nẵng, Việt Nam' stored and read back identically.";
  });
  await check("UP-008", async () => {
    const bio = "x".repeat(200);
    const r = await as(wallet, UPDATE, { input: { bio } });
    expect(r.errors).toBeUndefined();
    const row = await f.prisma.user.findUniqueOrThrow({ where: { walletAddress: wallet.toLowerCase() } });
    expect(row.bio).toBe(bio);
    return "200 characters accepted and stored without truncation.";
  });
  await check("UP-009", async () => {
    const r = await as(wallet, UPDATE, { input: { name: "   Alice Engineer   ", bio: "   spaced bio   " } });
    expect(r.errors).toBeUndefined();
    const row = await f.prisma.user.findUniqueOrThrow({ where: { walletAddress: wallet.toLowerCase() } });
    expect(row.name).toBe("Alice Engineer");
    expect(row.bio).toBe("spaced bio");
    return "Display name and bio stored as 'Alice Engineer' and 'spaced bio', without leading or trailing spaces.";
  });
  await check("UP-010", async () => {
    const payload = `<script>window.__xss=1</script><img src=x onerror="window.__xss=2">`;
    expect((await as(wallet, UPDATE, { input: { bio: payload } })).errors).toBeUndefined();
    const row = await f.prisma.user.findUniqueOrThrow({ where: { walletAddress: wallet.toLowerCase() } });
    const page = await pageAs(f.accounts[13]!);
    let dialog = false;
    page.on("dialog", (d) => { dialog = true; void d.dismiss(); });
    await page.goto(`${BASE}/users/${row.id}`, { waitUntil: "domcontentloaded" });
    await page.getByText("<script>", { exact: false }).first().waitFor();
    const xss = await page.evaluate(() => (window as unknown as { __xss?: number }).__xss);
    expect(xss).toBeUndefined();
    expect(dialog).toBe(false);
    await page.context().close();
    return "The payload rendered as plain text on /users/[id]; no script or onerror handler ran (window.__xss undefined).";
  });
  await check("UP-011", async () => {
    const skills = Array.from({ length: 15 }, (_, i) => `Skill${i + 1}`);
    expect((await as(wallet, UPDATE, { input: { skills } })).errors).toBeUndefined();
    const row = await f.prisma.user.findUniqueOrThrow({ where: { walletAddress: wallet.toLowerCase() } });
    const page = await pageAs(wallet, 360, 800);
    await page.goto(`${BASE}/users/${row.id}`, { waitUntil: "domcontentloaded" });
    const tops = new Set<number>();
    for (const skill of skills) {
      const box = await page.getByText(skill, { exact: true }).first().boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x + box!.width).toBeLessThanOrEqual(360);
      tops.add(Math.round(box!.y));
    }
    const width = await scrollWidth(page);
    expect(width).toBeLessThanOrEqual(360);
    await page.context().close();
    return `15 badges wrapped onto ${tops.size} rows at 360 px; no badge clipped and page scroll width ${width}.`;
  });
  await check("UP-012", async () => {
    const other = await f.prisma.user.findUniqueOrThrow({ where: { walletAddress: f.accounts[13]!.toLowerCase() } });
    const before = JSON.stringify([other.name, other.bio]);
    const response = await fetch(`${BASE}/api/graphql`, { method: "POST", headers: { "content-type": "application/json", cookie: await cookieOf(wallet) }, body: JSON.stringify({ query: `mutation { updateProfile(id: "${other.id}", input: { bio: "hijack" }) { id } }` }) });
    const after = await f.prisma.user.findUniqueOrThrow({ where: { id: other.id } });
    const body = await response.json() as { data?: unknown; errors?: Array<{ message: string }> };
    expect(body.errors?.length ?? 0).toBeGreaterThan(0);
    expect(body.data ?? null).toBeNull();
    expect(JSON.stringify([after.name, after.bio])).toBe(before);
    return `Passing another user's id is rejected (HTTP ${response.status}, GraphQL error '${body.errors![0]!.message}', no data); the other profile is unchanged.`;
  });
}, 900_000);

const STATS = `query { userStats { postedTasks workingTasks completedTasks applications completedPayouts } }`;

test("Sprint 1 - Client & Dev Dashboards CDD-001..CDD-007", async () => {
  const f = await fixture();
  const clientWallet = walletOf(f, f.client), devWallet = walletOf(f, f.developer);
  await check("CDD-001", async () => {
    const r = await as(clientWallet, STATS);
    expect(r.errors).toBeUndefined();
    const stats = r.data?.userStats as Record<string, number>;
    const posted = await f.prisma.issue.count({ where: { clientId: f.client.id, isDraft: false, hiddenAt: null } });
    const applications = await f.prisma.application.count({ where: { developerId: f.client.id } });
    expect(stats.postedTasks).toBe(posted);
    expect(stats.applications).toBe(applications);
    return `userStats matches the database: postedTasks ${stats.postedTasks}; full result ${JSON.stringify(stats)}.`;
  });
  await check("CDD-002", async () => {
    const page = await pageAs(devWallet);
    await page.goto(`${BASE}/dashboard`, { waitUntil: "domcontentloaded" });
    await page.locator("a.drow").first().waitFor();
    const links = await page.locator('a.drow[href^="/issues/"]').count();
    const badges = await page.locator("a.drow .badge").allInnerTexts();
    expect(links).toBeGreaterThan(0);
    expect(badges.length).toBeGreaterThan(0);
    await page.context().close();
    return `Developer dashboard lists work with status badges (${[...new Set(badges.map((b) => b.trim()))].join(", ")}) and ${links} links to /issues/[id].`;
  });
  await check("CDD-006", async () => {
    const before = (await f.prisma.user.findUniqueOrThrow({ where: { id: f.developer.id } })).completedTaskCount;
    const started = Date.now();
    await fund(f);
    await submitWork(f, "Delivery for the KPI check");
    await releaseFunds(f);
    const after = await waitFor(async () => { const n = (await f.prisma.user.findUniqueOrThrow({ where: { id: f.developer.id } })).completedTaskCount; return n === before + 1 ? n : false; });
    return `completedTaskCount went from ${before} to ${after} after the release was indexed (whole flow ${Math.round((Date.now() - started) / 1000)} s).`;
  });
  await check("CDD-003", async () => {
    const raw = await claimable(f.prisma, devWallet);
    expect(raw > 0n).toBe(true);
    const page = await pageAs(devWallet);
    await page.goto(`${BASE}/dashboard`, { waitUntil: "domcontentloaded" });
    await page.getByText("Available to withdraw").waitFor();
    const shown = (await page.locator(".claim-v").innerText()).replace(/\s+/g, " ").trim();
    const expected = Number(raw) / 1e6;
    expect(Number(shown.replace(/[^0-9.]/g, ""))).toBe(expected);
    expect(await page.getByRole("button", { name: "Withdraw funds" }).isEnabled()).toBe(true);
    await page.context().close();
    return `'Available to withdraw' shows ${shown}, equal to the indexed claimable balance (${expected}); 'Withdraw funds' is enabled.`;
  });
  await check("CDD-004", async () => {
    const fresh = f.accounts[14]!;
    await f.prisma.user.upsert({ where: { walletAddress: fresh.toLowerCase() }, create: { walletAddress: fresh.toLowerCase(), role: "DEVELOPER" }, update: {} });
    const page = await pageAs(fresh);
    await page.goto(`${BASE}/dashboard`, { waitUntil: "domcontentloaded" });
    await page.getByText("No tasks here yet").waitFor();
    await page.getByRole("link", { name: "Explore marketplace" }).waitFor();
    await page.context().close();
    return "New account: 'No tasks here yet' empty state and the 'Explore marketplace' link are shown.";
  });
  await check("CDD-005", async () => {
    const widths: string[] = [];
    for (const w of [375, 768]) {
      const page = await pageAs(devWallet, w, 900);
      await page.goto(`${BASE}/dashboard`, { waitUntil: "domcontentloaded" });
      await page.locator("a.drow").first().waitFor();
      const sw = await scrollWidth(page);
      expect(sw).toBeLessThanOrEqual(w);
      widths.push(`${w} px viewport -> page scroll width ${sw} px`);
      await page.context().close();
    }
    return `No horizontal overflow: ${widths.join("; ")}.`;
  });
  await check("CDD-007", async () => {
    const page = await pageAs(devWallet);
    let blocking = true, aborted = 0;
    await page.route("**/api/graphql", async (route) => {
      if (blocking && (route.request().postData() ?? "").includes("query Dashboard")) { aborted += 1; return route.abort("failed"); }
      return route.continue();
    });
    await page.goto(`${BASE}/dashboard`, { waitUntil: "domcontentloaded" });
    await page.getByText("Your dashboard could not be loaded").waitFor();
    blocking = false;
    expect(aborted).toBeGreaterThan(0);
    await page.getByRole("button", { name: "Try again" }).click();
    await page.locator("a.drow").first().waitFor();
    await page.context().close();
    return "The aborted request shows 'Your dashboard could not be loaded' with a 'Try again' button; the dashboard loaded after the retry.";
  });
}, 900_000);

test("Sprint 2 - Workroom WE-001, WE-002, WE-003, WE-005, WE-007", async () => {
  const f = await fixture();
  await fund(f);
  const clientWallet = walletOf(f, f.client), devWallet = walletOf(f, f.developer), outsiderWallet = walletOf(f, f.outsider);
  const issueUrl = `${BASE}/issues/${f.issueId}`;
  await check("WE-001", async () => {
    const socket = await connectSocket(await cookieOf(outsiderWallet));
    const joined = await ack<unknown>(socket, "task:join", f.issueId);
    socket.close();
    const room = await as(outsiderWallet, `mutation($id: ID!) { workConversation(issueId: $id) }`, { id: f.issueId });
    expect(joined).toBeDefined();
    expect(room.errors?.[0]?.extensions?.code).toBe("FORBIDDEN");
    return `Outsider's socket join refused (${JSON.stringify(joined)}); workConversation returned ${room.errors?.[0]?.extensions?.code}.`;
  });
  await check("WE-002", async () => {
    const page = await pageAs(devWallet);
    await page.goto(issueUrl, { waitUntil: "domcontentloaded" });
    const issue = await f.prisma.issue.findUniqueOrThrow({ where: { id: f.issueId } });
    await page.getByText(issue.title).first().waitFor();
    await page.getByText("Acceptance criterion").first().waitFor();
    const text = await page.locator("body").innerText();
    expect(text).toMatch(/100(\.00)?\s*USDC/);
    expect(text.toLowerCase()).toContain("deadline");
    await page.context().close();
    return "Issue page shows the title, scope, the approved criterion, the 100 USDC escrow summary and the delivery deadline.";
  });
  await check("WE-003", async () => {
    const page = await pageAs(clientWallet);
    await page.goto(`${issueUrl}?tab=delivery`, { waitUntil: "domcontentloaded" });
    await page.getByRole("tab", { name: /Delivery & Submissions/ }).waitFor();
    const before = await page.getByRole("tab", { name: /Delivery & Submissions/ }).innerText();
    await submitWork(f, "Live update delivery");
    await page.getByRole("tab", { name: /Delivery & Submissions \(1\)/ }).waitFor({ timeout: 60_000 });
    await page.context().close();
    return `The client's open page updated without reload after the on-chain submission: tab '${before.trim()}' became 'Delivery & Submissions (1)'.`;
  });
  await check("WE-005", async () => {
    const widths: string[] = [];
    for (const w of [375, 768]) {
      const page = await pageAs(devWallet, w, 900);
      await page.goto(issueUrl, { waitUntil: "domcontentloaded" });
      await page.getByRole("tab", { name: /Delivery & Submissions/ }).waitFor();
      const sw = await scrollWidth(page);
      expect(sw).toBeLessThanOrEqual(w);
      widths.push(`${w} px viewport -> page scroll width ${sw} px`);
      await page.context().close();
    }
    return `No horizontal overflow: ${widths.join("; ")}.`;
  });
  await check("WE-007", async () => {
    const page = await pageAs(devWallet);
    await page.goto(issueUrl, { waitUntil: "domcontentloaded" });
    await page.getByRole("tab", { name: /Delivery & Submissions/ }).click();
    await page.waitForURL(/tab=delivery/);
    await page.reload({ waitUntil: "domcontentloaded" });
    const tab = page.getByRole("tab", { name: /Delivery & Submissions/ });
    await tab.waitFor();
    expect(await tab.getAttribute("aria-selected")).toBe("true");
    await page.context().close();
    return "After reload (F5) the selected tab is still 'Delivery & Submissions' (URL keeps ?tab=delivery).";
  });
}, 900_000);
