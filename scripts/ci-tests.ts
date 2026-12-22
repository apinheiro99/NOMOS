#!/usr/bin/env node
// Test balancing of the pipeline: `plan` writes the child pipeline, `run <unit|ui>` runs one shard and times each file,
// `history` joins the timings. The number of shards follows the wall time the tests of a group really took (one shard
// without it: every extra job repeats the install and the build); the time of each file only balances them.
import { spawn, spawnSync } from "node:child_process";
import { globSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

const TARGET_MS = 90_000;
const MAX_SHARDS = 16;
export const GROUPS = {
  unit: ["packages/*/tests/*.test.ts", "tests/*.test.ts"],
  ui: ["packages/ui/e2e/*.spec.ts"],
} as const;
export type Group = keyof typeof GROUPS;
export type Timing = { path: string; duration_ms: number };
/** Wall time the tests of each group took, all shards added up. */
export type Wall = Partial<Record<Group, number>>;

const byPath = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const inventory = (group: Group) => GROUPS[group].flatMap((pattern) => globSync(pattern)).sort(byPath);

export function readHistory(file: string): Timing[] {
  try {
    const history = JSON.parse(readFileSync(file, "utf8"));
    if (history.schema_version !== "1.0" || !Array.isArray(history.tests)) return [];
    return history.tests.filter((t: Timing) => typeof t?.path === "string" && Number.isFinite(t.duration_ms) && t.duration_ms > 0);
  } catch {
    return [];
  }
}

export function readWall(file: string): Wall {
  try {
    const wall = JSON.parse(readFileSync(file, "utf8")).wall_ms ?? {};
    return Object.fromEntries(Object.entries(wall).filter(([, ms]) => Number.isFinite(ms) && (ms as number) > 0));
  } catch {
    return {};
  }
}

export const shardCount = (wall: number | undefined) => Math.max(1, Math.min(Math.ceil((wall ?? 0) / TARGET_MS), MAX_SHARDS));

export function buildShards(files: string[], history: Timing[], shardsWanted: number): string[][] {
  if (files.length === 0 || new Set(files).size !== files.length) throw new Error("empty or duplicated test inventory");
  const known = new Map(history.filter((t) => files.includes(t.path)).map((t) => [t.path, t.duration_ms]));
  const sorted = [...known.values()].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] ?? 1;
  const estimate = (file: string) => known.get(file) ?? median;
  const count = Math.max(1, Math.min(shardsWanted, files.length, MAX_SHARDS));
  const shards = Array.from({ length: count }, () => ({ ms: 0, files: [] as string[] }));
  for (const file of [...files].sort((a, b) => estimate(b) - estimate(a) || byPath(a, b))) {
    const lightest = shards.reduce((best, shard) => (shard.ms < best.ms ? shard : best));
    lightest.files.push(file);
    lightest.ms += estimate(file);
  }
  const union = shards.flatMap((shard) => shard.files);
  if (union.length !== files.length || new Set(union).size !== files.length) throw new Error("shard coverage invariant failed");
  return shards.map((shard) => shard.files);
}

export function childYaml(unit: number, ui: number, reuse: boolean): string {
  const history = `
"test-history":
  stage: history
  needs:
    - pipeline: $PARENT_PIPELINE_ID
      job: test-plan
${reuse ? "" : `    - job: "Tests: Unit"
      artifacts: true
    - job: "Tests: UI"
      artifacts: true
`}  before_script: []
  script:
    - node scripts/ci-tests.ts history
    - >-
      curl -fsS \${CI_SERVER_TLS_CA_FILE:+--cacert "$CI_SERVER_TLS_CA_FILE"} --header "JOB-TOKEN: $CI_JOB_TOKEN" --upload-file ci-results/test-durations.json
      "$CI_API_V4_URL/projects/$CI_PROJECT_ID/packages/generic/test-durations/latest/test-durations.json"
  artifacts:
    expire_in: 3 days
    paths:
      - ci-results/test-durations.json
`;
  const head = `default:
  tags: [nomos]
  image: node:26-bookworm
  cache:
    key:
      files: [package-lock.json]
    paths: [.npm/]
  before_script:
    - npm ci --cache .npm --prefer-offline --no-audit --no-fund

stages: [test, history]
`;
  if (reuse) return head + history;
  const artifacts = `  artifacts:
    when: always
    expire_in: 3 days
    paths: [ci-summary/, ci-results/, packages/ui/test-results/, packages/ui/playwright-report/]`;
  // Unit: the database tests use a real PostgreSQL, the same image as deploy/prod/compose.yaml.
  // UI: same image as \`npm run test:ui:snapshots\`, because screenshots depend on its fonts and browser.
  return `${head}
.shard:
  stage: test
  needs:
    - pipeline: $PARENT_PIPELINE_ID
      job: test-plan
${artifacts}

"Tests: Unit":
  extends: .shard
  parallel: ${unit}
  services:
    - name: postgres:18-bookworm@sha256:e742a2668255221388004f3a42b6150a2103f5054ab3a4a93ae9e4f01e551c35
      alias: postgres
  variables:
    POSTGRES_HOST_AUTH_METHOD: trust
    DATABASE_URL: postgres://postgres@postgres:5432/postgres
  script:
    - df -h /
    - npm run build
    - node scripts/ci-gate.ts "Tests Unit" node scripts/ci-tests.ts run unit

"Tests: UI":
  extends: .shard
  image: mcr.microsoft.com/playwright:v1.66.0-noble
  parallel: ${ui}
  script:
    - npm run build
    - node scripts/ci-gate.ts "Tests UI" node scripts/ci-tests.ts run ui
${history}`;
}

function write(file: string, data: unknown) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, typeof data === "string" ? data : `${JSON.stringify(data, null, 2)}\n`);
}

const timings = (tests: Timing[], wall: Wall = {}) => ({ schema_version: "1.0", commit_sha: process.env.CI_COMMIT_SHA ?? null, pipeline_id: process.env.CI_PIPELINE_ID ?? null, wall_ms: wall, tests });

function plan() {
  const reuse = process.env.REUSE_VALIDATION === "true";
  const history = readHistory("ci-history/test-durations.json");
  const wall = readWall("ci-history/test-durations.json");
  write("ci-plan/history.json", timings(history, wall));
  const count = (group: Group) => buildShards(inventory(group), history, shardCount(wall[group])).length;
  const [unit, ui] = [count("unit"), count("ui")];
  write("ci-plan/child.yml", childYaml(unit, ui, reuse));
  console.log(reuse ? "validation reused: no test runs again" : `shards: unit ${unit}, ui ${ui}; history of ${history.length} files`);
}

// Unit files run as `npm test -w <package>` runs them: from the package folder, several at a time.
async function runUnit(files: string[]): Promise<{ timed: Timing[]; failed: boolean }> {
  const queue = [...files];
  const timed: Timing[] = [];
  let failed = false;
  const one = (file: string) => new Promise<void>((resolve) => {
    const cwd = /^packages\/[^/]+/.exec(file)?.[0] ?? ".";
    const start = performance.now();
    const output: Buffer[] = [];
    const child = spawn(process.execPath, ["--test", "--test-timeout=120000", path.relative(cwd, file)], { cwd });
    child.stdout.on("data", (chunk) => output.push(chunk));
    child.stderr.on("data", (chunk) => output.push(chunk));
    child.on("close", (code) => {
      timed.push({ path: file, duration_ms: Math.max(1, Math.round(performance.now() - start)) });
      failed ||= code !== 0;
      process.stdout.write(`\n== ${file}\n${Buffer.concat(output).toString()}`);
      resolve();
    });
  });
  const worker = async () => {
    for (let file = queue.shift(); file; file = queue.shift()) await one(file);
  };
  await Promise.all(Array.from({ length: Math.max(1, availableParallelism() - 1) }, worker));
  return { timed, failed };
}

function runUi(files: string[]): { timed: Timing[]; failed: boolean } {
  const report = path.resolve("ci-results/playwright.json");
  const names = files.map((file) => path.relative("packages/ui", file));
  const result = spawnSync("npx", ["playwright", "test", "--reporter=list,html,json", ...names], {
    cwd: "packages/ui",
    stdio: "inherit",
    env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_NAME: report, PLAYWRIGHT_HTML_OPEN: "never" },
  });
  type Suite = { specs?: { tests: { results: { duration: number }[] }[] }[]; suites?: Suite[] };
  const spent = (suite: Suite): number =>
    (suite.specs ?? []).flatMap((s) => s.tests).flatMap((t) => t.results).reduce((sum, r) => sum + r.duration, 0) +
    (suite.suites ?? []).reduce((sum, inner) => sum + spent(inner), 0);
  let timed: Timing[] = [];
  try {
    const suites = JSON.parse(readFileSync(report, "utf8")).suites as (Suite & { file: string })[];
    timed = suites.map((s) => ({ path: `packages/ui/e2e/${s.file}`, duration_ms: Math.max(1, Math.round(spent(s))) }));
  } catch {
    console.log("no timing report: the next pipeline starts without it");
  }
  return { timed, failed: result.status !== 0 };
}

async function run(group: Group) {
  const index = Number(process.env.CI_NODE_INDEX ?? 1);
  const total = Number(process.env.CI_NODE_TOTAL ?? 1);
  const shard = buildShards(inventory(group), readHistory("ci-plan/history.json"), total)[index - 1] ?? [];
  console.log(`shard ${index}/${total}: ${shard.length} of ${inventory(group).length} files`);
  mkdirSync("ci-results", { recursive: true });
  const start = performance.now();
  const { timed, failed } = group === "ui" ? runUi(shard) : await runUnit(shard);
  write(`ci-results/durations-${group}-${index}.json`, timings(timed, { [group]: Math.round(performance.now() - start) }));
  process.exitCode = failed ? 1 : 0;
}

// A reused validation measures nothing: the history that `plan` recovered is published again.
function history() {
  let parts: string[] = [];
  try {
    parts = readdirSync("ci-results").filter((f) => /^durations-(unit|ui)-\d+\.json$/.test(f));
  } catch {
    // no shard ran
  }
  const tests = parts.length ? parts.flatMap((f) => readHistory(`ci-results/${f}`)) : readHistory("ci-plan/history.json");
  const wall: Wall = parts.length ? {} : readWall("ci-plan/history.json");
  for (const part of parts) {
    for (const [group, ms] of Object.entries(readWall(`ci-results/${part}`)) as [Group, number][]) wall[group] = (wall[group] ?? 0) + ms;
  }
  write("ci-results/test-durations.json", timings(tests.sort((a, b) => byPath(a.path, b.path)), wall));
  console.log(`${tests.length} file timings`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [command, group] = process.argv.slice(2);
  if (command === "plan") plan();
  else if (command === "history") history();
  else if (command === "run" && (group === "unit" || group === "ui")) await run(group);
  else {
    console.error("usage: ci-tests.ts <plan|history|run unit|run ui>");
    process.exit(2);
  }
}
