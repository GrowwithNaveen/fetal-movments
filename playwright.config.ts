import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";

const systemChrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 30_000,
  reporter: "list",
  projects: [
    { name: "personal", testMatch: "tracker.spec.ts", use: { baseURL: process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3000" } },
    { name: "public", testMatch: "public.spec.ts", use: { baseURL: process.env.PLAYWRIGHT_PUBLIC_BASE_URL || "http://127.0.0.1:3002" } }
  ],
  webServer: [
    ...process.env.PLAYWRIGHT_BASE_URL ? [] : [{
      command: "npm run dev:personal",
      url: "http://127.0.0.1:3000",
      reuseExistingServer: !process.env.CI,
      timeout: 60_000
    }],
    ...process.env.PLAYWRIGHT_PUBLIC_BASE_URL ? [] : [{
      command: "npm run dev:public",
      url: "http://127.0.0.1:3002",
      reuseExistingServer: !process.env.CI,
      timeout: 60_000
    }]
  ],
  use: {
    viewport: { width: 390, height: 844 },
    reducedMotion: "reduce",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    launchOptions: existsSync(systemChrome) ? { executablePath: systemChrome } : {}
  }
});
