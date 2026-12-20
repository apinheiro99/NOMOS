// The entry point as a process (#87): a fake `claude` on PATH and a fake NOMOS over HTTP.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

const cli = (env: Record<string, string>, args: string[]) => new Promise<{ code: number | null; err: string }>((resolve) => {
  const child = spawn(process.execPath, [join(import.meta.dirname, "../src/cli.ts"), ...args], { env, timeout: 20_000 });
  let err = "";
  child.stderr.on("data", (d) => { err += d; });
  child.on("close", (code) => resolve({ code, err }));
});

test("without its arguments it says how to use it and fails", async () => {
  const r = await cli({}, []);
  assert.equal(r.code, 1);
  assert.match(r.err, /usage/);
});

test("it connects the session it runs in, wakes it and stops on Ctrl-C", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cli-"));
  const woke = join(dir, "woke");
  const bin = join(dir, "claude");
  // The fake helper leaves a mark when the wake is sent.
  writeFileSync(bin, `#!/bin/sh\nif [ "$1" = "agents" ]; then echo '[{"sessionId":"one","kind":"interactive"}]'; exit 0; fi\ntouch ${woke}\necho '{"is_error":false,"result":"SENT"}'\n`);
  chmodSync(bin, 0o755);
  const server = createServer((_req, res) => res.end(JSON.stringify([{ id: "1", projectId: "p1", eventType: "transition", itemKind: "task", itemRef: 7, fromActor: "a", toActor: "claude", createdAt: "2026-01-01T00:00:00.000Z" }])));
  await new Promise<void>((resolve) => server.listen(0, resolve));
  try {
    const env = { PATH: `${dir}:${process.env.PATH}`, NOMOS_URL: `http://localhost:${(server.address() as AddressInfo).port}`, NOMOS_NOTIFIER_TOKEN: "t", CLAUDE_CODE_SESSION_ID: "one", CLAUDE_CODE_MESSAGING_SOCKET: "/tmp/cc-socks/1.sock" };
    // The poll interval is 30 s, so the test stops it after the wake instead of waiting for the next round.
    const child = spawn(process.execPath, [join(import.meta.dirname, "../src/cli.ts"), "p1", "claude"], { env, timeout: 20_000 });
    let err = "";
    child.stderr.on("data", (d) => { err += d; });
    const closed = new Promise<number | null>((resolve) => child.on("close", resolve));
    while (!existsSync(woke) && child.exitCode === null) await new Promise((r) => setTimeout(r, 50));
    await new Promise((r) => setTimeout(r, 500));
    child.kill("SIGINT");
    assert.equal(await closed, 0, err);
    assert.match(err, /disconnected/);
  } finally {
    server.close();
  }
});
