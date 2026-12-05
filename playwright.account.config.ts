import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";

const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
export default defineConfig({
  testDir: "./tests/e2e", testMatch: "public-account.spec.ts", workers: 1, fullyParallel: false,
  timeout: 45_000, reporter: "list",
  webServer: [
    { command: "node tests/fixtures/public-auth-server.cjs", url: "http://127.0.0.1:3204/__control", reuseExistingServer: false },
    { command: "node ../../node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port 3104", cwd: "apps/public", url: "http://127.0.0.1:3104/login", reuseExistingServer: false, timeout: 90_000,
      env: { MOVEMENT_ACCOUNT_TEST_BUILD: "1", NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:3204", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_local_test", NEXT_PUBLIC_SITE_URL: "http://127.0.0.1:3104" } },
  ],
  use: { baseURL: "http://127.0.0.1:3104", viewport: { width: 390, height: 844 }, reducedMotion: "reduce", trace: "retain-on-failure", screenshot: "only-on-failure", launchOptions: existsSync(chrome) ? { executablePath: chrome } : {} },
});
