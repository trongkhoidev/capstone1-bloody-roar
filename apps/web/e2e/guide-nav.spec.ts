import { expect, test } from "@playwright/test";

const SECTIONS = ["account", "post-a-bounty", "source-checks", "select-fund", "review", "find-apply", "submit-work", "get-paid", "rules", "disputes"];

test.beforeEach(async ({ page }) => {
  await page.goto("/guide");
});

const activeLink = (page: import("@playwright/test").Page) => page.getByRole("navigation", { name: "Guide sections" }).locator('a[aria-current="location"]');

test("marks Overview at the top of the page", async ({ page }) => {
  await expect(activeLink(page)).toHaveAttribute("href", "#overview");
});

for (const id of SECTIONS) {
  test(`marks ${id} when scrolled to it`, async ({ page }) => {
    await page.evaluate((target) => window.scrollTo(0, document.getElementById(target)!.getBoundingClientRect().top + window.scrollY - 76), id);
    await expect(activeLink(page)).toHaveAttribute("href", `#${id}`);
  });

  test(`marks ${id} when its sidebar link is clicked`, async ({ page }) => {
    await page.getByRole("navigation", { name: "Guide sections" }).locator(`a[href="#${id}"]`).click();
    await expect(activeLink(page)).toHaveAttribute("href", `#${id}`);
  });
}

test("marks FAQ at the bottom of the page", async ({ page }) => {
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(activeLink(page)).toHaveAttribute("href", "#faq");
});

test("marks FAQ when its sidebar link is clicked", async ({ page }) => {
  await page.getByRole("navigation", { name: "Guide sections" }).locator('a[href="#faq"]').click();
  await expect(activeLink(page)).toHaveAttribute("href", "#faq");
});

test("keeps exactly one link marked while scrolling", async ({ page }) => {
  for (const y of [0, 1500, 4000, 8000]) {
    await page.evaluate((top) => window.scrollTo(0, top), y);
    await expect(activeLink(page)).toHaveCount(1);
  }
});
