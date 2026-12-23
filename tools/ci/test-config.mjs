// What is this project's own: which tests exist and how one of them runs. The algorithm is test-split.mjs.
import { spawnSync } from "node:child_process";
import { globSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

const files = (...patterns) => () => patterns.flatMap((p) => globSync(p)).sort();

// Playwright runs its files together (its own workers); the times come from its JSON report.
function playwright(items) {
  const report = path.resolve("ci-results/playwright.json");
  const result = spawnSync("npx", ["playwright", "test", "--reporter=list,html,json", ...items.map((f) => path.relative("packages/ui", f))], {
    cwd: "packages/ui",
    stdio: "inherit",
    env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_NAME: report, PLAYWRIGHT_HTML_OPEN: "never" },
  });
  const spent = (suite) => (suite.specs ?? []).flatMap((s) => s.tests).flatMap((t) => t.results).reduce((sum, r) => sum + r.duration, 0) + (suite.suites ?? []).reduce((sum, inner) => sum + spent(inner), 0);
  let tests = [];
  try {
    tests = JSON.parse(readFileSync(report, "utf8")).suites.map((s) => ({ path: `packages/ui/e2e/${s.file}`, duration_ms: Math.max(1, Math.round(spent(s))) }));
  } catch {
    console.log("no timing report: the next pipeline starts without it");
  }
  return { tests, failed: result.status !== 0 };
}

// Node's test runner, one process per file, with the PostgreSQL service the database tests need.
const node = {
  command: (file) => {
    const cwd = /^packages\/[^/]+/.exec(file)?.[0] ?? ".";
    // Each file leaves its own report in the artifact, besides the job trace.
    mkdirSync("ci-summary", { recursive: true });
    const report = path.resolve("ci-summary", `${file.replace(/[^A-Za-z0-9.]+/g, "-")}.xml`);
    const reporters = ["--test-reporter=spec", "--test-reporter-destination=stdout", "--test-reporter=junit", `--test-reporter-destination=${report}`];
    return { cmd: process.execPath, args: ["--test", "--test-timeout=120000", ...reporters, path.relative(cwd, file)], cwd };
  },
  setup: ["df -h /", "npm run build"],
  job: {
    services: [{ name: "postgres:18-bookworm@sha256:e742a2668255221388004f3a42b6150a2103f5054ab3a4a93ae9e4f01e551c35", alias: "postgres" }],
    variables: { POSTGRES_HOST_AUTH_METHOD: "trust", DATABASE_URL: "postgres://postgres@postgres:5432/postgres" },
  },
};
const TIMED = ["packages/client/tests/claude-wake.test.ts"];

export default {
  default: {
    tags: ["nomos"],
    image: "node:26-bookworm",
    cache: { key: { files: ["package-lock.json"] }, paths: [".npm/"] },
    before_script: ["npm ci --cache .npm --prefer-offline --no-audit --no-fund"],
  },
  groups: {
    // The database tests use a real PostgreSQL, the same image as deploy/prod/compose.yaml.
    unit: { ...node, list: () => files("packages/*/tests/*.test.ts", "tests/*.test.ts", "tools/tests/*.test.mjs")().filter((f) => !TIMED.includes(f)) },
    // Tests that assert on elapsed time run one at a time.
    timing: { ...node, list: () => TIMED, concurrency: 1 },
    // Same image as `npm run test:ui:snapshots`, because screenshots depend on its fonts and browser.
    ui: {
      list: files("packages/ui/e2e/*.spec.ts"),
      batch: playwright,
      setup: ["npm run build"],
      artifacts: ["packages/ui/test-results/", "packages/ui/playwright-report/"],
      // database.spec.ts needs the same PostgreSQL service as the database tests.
      job: { image: "mcr.microsoft.com/playwright:v1.66.0-noble", ...node.job },
    },
  },
};
