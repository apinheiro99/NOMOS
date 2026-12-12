import { defineConfig } from "@playwright/test";

// The release running in staging, seen from the runner. A test that needs its one retry is reported as flaky.
export default defineConfig({
  testDir: ".",
  forbidOnly: true,
  retries: 1,
  reporter: [["list"], ["html", { open: "never" }]],
  use: { baseURL: process.env.NOMOS_STAGING_URL, trace: "retain-on-failure" },
});
