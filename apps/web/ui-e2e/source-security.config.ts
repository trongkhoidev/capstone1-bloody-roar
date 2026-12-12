import path from "node:path";
import { defineConfig } from "@playwright/test";
export default defineConfig({ testDir: ".", testMatch: "source-security.spec.ts", workers: 1, webServer: { cwd: path.resolve(__dirname, ".."), command: "bun x vite@5.4.21 --config ui-e2e/source-security.vite.config.ts", port: 4023, reuseExistingServer: !process.env.CI }, use: { headless: true, baseURL: "http://127.0.0.1:4023" }, reporter: "list" });
