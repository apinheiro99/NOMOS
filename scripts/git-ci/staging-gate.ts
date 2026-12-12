// Looks at the staging server from the runner, over the network, and decides whether this release may go on to the E2E and to production.
// It only reads and carries no credential.
//   node scripts/git-ci/staging-gate.ts --release <dir> --url <origin>
import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { readRelease } from "../release.ts";

export type Check = { name: string; ok: boolean; seen: string };

const ask = async (url: string, init?: RequestInit) => {
  try {
    const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(5000), ...init });
    return { status: res.status, body: await res.text() };
  } catch (error) {
    return { status: 0, body: (error as Error).message };
  }
};

export async function stagingGate(url: string, expected: { buildId: string; repositoryCommit: string }, attempts = 15, intervalMs = 2000): Promise<Check[]> {
  let ready = await ask(`${url}/readyz`);
  for (let i = 1; i < attempts && ready.status !== 200; i++) {
    await sleep(intervalMs);
    ready = await ask(`${url}/readyz`);
  }
  let running: { build?: string; commit?: string; database?: string } = {};
  try { running = JSON.parse(ready.body); } catch { /* not a NOMOS answer: every identity check fails */ }
  const ui = await ask(url);
  const mcp = await ask(`${url}/mcp`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  return [
    { name: "ready", ok: ready.status === 200, seen: String(ready.status) },
    { name: "database", ok: running.database === "ok", seen: String(running.database) },
    { name: "build", ok: running.build === expected.buildId, seen: String(running.build) },
    { name: "commit", ok: running.commit === expected.repositoryCommit, seen: String(running.commit) },
    { name: "ui opens for the runner", ok: ui.status === 200 && ui.body.includes("NOMOS"), seen: String(ui.status) },
    { name: "mcp refuses a caller without a token", ok: mcp.status === 401, seen: String(mcp.status) },
  ];
}

if (import.meta.main) {
  const { release, url } = parseArgs({ options: { release: { type: "string" }, url: { type: "string" } } }).values;
  if (!release || !url) {
    console.error("usage: staging-gate.ts --release <dir> --url <origin>");
    process.exit(2);
  }
  const checks = await stagingGate(url, readRelease(release));
  for (const { name, ok, seen } of checks) console.log(`${ok ? "PASS" : "FAIL"} ${name} (${seen})`);
  process.exitCode = checks.every((c) => c.ok) ? 0 : 1;
}
