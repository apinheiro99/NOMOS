import { defineConfig } from "@playwright/test";

const port = Number(process.env.NOMOS_E2E_PORT ?? 8899);

// The production build, served by the real server, with example data (no database, whatever the ambient DATABASE_URL).
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  expect: { toHaveScreenshot: { animations: "disabled", maxDiffPixelRatio: 0.0005 } },
  use: { baseURL: `http://127.0.0.1:${port}`, trace: "retain-on-failure", viewport: { width: 1440, height: 900 }, locale: "en-US", timezoneId: "UTC", reducedMotion: "reduce" },
  webServer: {
    command: "node ../server/dist/http-index.js",
    env: { DATABASE_URL: "", NOMOS_HTTP_PORT: String(port), NOMOS_BUILD: "v2026.12.000001", NOMOS_BUILD_COMMIT: "e2e" },
    url: `http://127.0.0.1:${port}/readyz`,
    reuseExistingServer: false,
  },
});
