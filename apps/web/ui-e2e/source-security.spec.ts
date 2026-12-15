import { test, expect } from "@playwright/test";
const snapshot = { id: "s", attempt: 1, repoUrl: "https://github.com/owner/repo", ref: "HEAD", framework: null, commitSha: null, error: null };
for (const width of [390, 1280]) test(`security lifecycle and draft input at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  let status = "PROCESSING", securityStatus = "PENDING";
  let acknowledged = false;
  const report = { version: "bound-report", complete: true, findings: [{ kind: "secret", severity: "HIGH", confidence: "HIGH", path: "config.ts", line: 1, rule: "credential-literal", engine: "br-static", message: "Possible credential", action: "Rotate real credentials", evidence: "[redacted]" }], issues: [] };
  await page.route("**/api/graphql", async route => {
    const { query, variables } = route.request().postDataJSON();
    if (query.includes("acknowledgeSourceWarnings")) { expect(variables.version).toBe("bound-report"); acknowledged = true; status = "PENDING"; }
    await route.fulfill({ json: { data: { [query.includes("acknowledgeSourceWarnings") ? "acknowledgeSourceWarnings" : "issueSource"]: { ...snapshot, status, securityStatus, canRetry: securityStatus === "INCOMPLETE", errorCode: status === "FAILED" && securityStatus !== "WARNING" ? `SECURITY_${securityStatus}` : null, securityReport: securityStatus === "WARNING" ? JSON.stringify(report) : null } } } });
  });
  await page.goto("/ui-e2e/source-security.html");
  await expect(page.getByText("Checking source — you can continue editing the bounty")).toBeVisible();
  await page.getByLabel("Bounty scope").fill("Keep this draft while checking source");
  await page.getByLabel("Repository URL").fill("https://github.com/owner/next");
  status = "FAILED"; securityStatus = "WARNING";
  await page.getByRole("button", { name: "Check status" }).click();
  await expect(page.getByText("Security warnings")).toBeVisible();
  await page.getByText("Review security findings (1)").click();
  await expect(page.getByText("config.ts:1")).toBeVisible();
  await expect(page.getByLabel("Bounty scope")).toHaveValue("Keep this draft while checking source");
  await expect(page.getByLabel("Repository URL")).toHaveValue("https://github.com/owner/next");
  await page.getByRole("button", { name: "I understand — share this source" }).click();
  await expect.poll(() => acknowledged).toBe(true);
  for (const state of ["BLOCKED", "INCOMPLETE"]) {
    status = "FAILED"; securityStatus = state;
    await page.getByRole("button", { name: "Check status" }).click();
    await expect(page.getByText(state === "BLOCKED" ? "Source blocked — replace the source" : "Security checks incomplete")).toBeVisible();
    await expect(page.getByRole("button", { name: "I understand — share this source" })).toHaveCount(0);
  }
  await expect(page.getByRole("button", { name: "Try again" })).toBeEnabled();
  await expect(page.getByLabel("Bounty scope")).toHaveValue("Keep this draft while checking source");
  const { default: axe } = await import("axe-core");
  await page.evaluate(axe.source);
  const violations = await page.evaluate(async () => (window as unknown as { axe: typeof axe }).axe.run(document.querySelector("main")!, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] } }));
  expect(violations.violations).toEqual([]);
});
