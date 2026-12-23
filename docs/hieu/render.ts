import { chromium } from "../../node_modules/.bun/playwright-core@1.64.1/node_modules/playwright-core/index.mjs";

const files = Bun.argv.slice(2);
if (!files.length) throw new Error("usage: bun run docs/hieu/render.ts <file.mmd|file.html>...");

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 2, viewport: { width: 1800, height: 1000 } });

for (const file of files) {
  const out = file.replace(/\.(mmd|html)$/, "");
  if (file.endsWith(".html")) {
    await page.goto(`file://${Bun.pathToFileURL(file).pathname}`);
    await page.waitForFunction(() => (window as any).ready !== false, null, { timeout: 60000 });
    await page.locator("#sheet").screenshot({ path: `${out}.png` });
    console.log(`${out}.png`);
    const issues = await page.evaluate(() => (window as any).issues ?? []);
    if (issues.length) console.log("layout issues:\n" + issues.join("\n"));
    continue;
  }
  const text = await Bun.file(file).text();
  await page.setContent(`<html><body style="margin:0;background:#fff"><div id="sheet" style="display:inline-block;padding:24px;background:#fff"></div>
<script type="module">
import mermaid from "https://cdn.jsdelivr.net/npm/mermaid@11.12.2/dist/mermaid.esm.min.mjs";
import elk from "https://cdn.jsdelivr.net/npm/@mermaid-js/layout-elk@0.2.0/dist/mermaid-layout-elk.esm.min.mjs";
mermaid.registerLayoutLoaders(elk);
mermaid.initialize({ startOnLoad: false, theme: "base", class: { curve: "${Bun.env.CURVE ?? "basis"}", nodeSpacing: 60, rankSpacing: 90 }, er: { curve: "basis" }, layout: "${Bun.env.LAYOUT ?? "elk"}", themeVariables: { fontFamily: "DejaVu Sans, Arial", fontSize: "15px", lineColor: "#222", primaryTextColor: "#000" } });
window.renderMmd = async (t) => (await mermaid.render("d", t)).svg;
window.ok = true;
</script></body></html>`);
  await page.waitForFunction(() => (window as any).ok, null, { timeout: 60000 });
  const svg: string = await page.evaluate((t) => (window as any).renderMmd(t), text);
  await Bun.write(`${out}.svg`, svg);
  await page.evaluate((s) => {
    const sheet = document.getElementById("sheet")!;
    sheet.innerHTML = s;
    const el = sheet.querySelector("svg") as SVGSVGElement;
    el.style.maxWidth = "none";
    el.setAttribute("width", String(el.viewBox.baseVal.width));
    el.setAttribute("height", String(el.viewBox.baseVal.height));
  }, svg);
  await page.locator("#sheet").screenshot({ path: `${out}.png` });
  console.log(`${out}.svg ${out}.png`);
}
await browser.close();
