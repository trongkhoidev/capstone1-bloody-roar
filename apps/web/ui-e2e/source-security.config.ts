import path from "node:path";
import { defineConfig } from "@playwright/test";
const vite = path.join(path.dirname(require.resolve("vite/package.json", { paths: [path.dirname(require.resolve("vitest/package.json"))] })), "bin/vite.js");
export default defineConfig({ testDir: ".", testMatch: "source-security.spec.ts", workers: 1, webServer: { cwd: path.resolve(__dirname, ".."), command: `bun ${JSON.stringify(vite)} --config ui-e2e/source-security.vite.config.ts`, port: 4023, reuseExistingServer: !process.env.CI }, use: { headless: true, baseURL: "http://127.0.0.1:4023" }, reporter: "list" });
