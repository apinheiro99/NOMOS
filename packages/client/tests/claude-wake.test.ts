// Characterization of the native Claude Code wake (Task #74). Process boundary: a fake `claude` binary, never the contract under test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WakeError, discoverSession, helperArgs, helperEnv, wakeSession } from "../src/claude-wake.ts";

const dir = mkdtempSync(join(tmpdir(), "wake-"));
let n = 0;
const AGENTS = (list: unknown) => `if [ "$1" = "agents" ]; then echo '${JSON.stringify(list)}'; exit 0; fi`;
const fake = (agents: unknown, helper: string) => {
  const f = join(dir, `claude-${n++}`);
  writeFileSync(f, `#!/bin/sh\n${AGENTS(agents)}\nif [ "$1" = "-p" ]; then ${helper}; exit 0; fi\nexit 2\n`);
  chmodSync(f, 0o755);
  return f;
};
const live = (over: object = {}) => ({ pid: 1, cwd: "/x", kind: "interactive", sessionId: "sess-1", name: "n", status: "idle", ...over });
const target = { sessionId: "sess-1", socket: "/tmp/cc-socks/1.sock" };
const SENT = `echo '{"is_error":false,"result":"SENT"}'`;

test("discovery matches the exact live interactive sessionId", async () => {
  const bin = fake([live({ sessionId: "other" }), live()], SENT);
  assert.equal((await discoverSession(target.sessionId, bin)).sessionId, "sess-1");
});

test("stale, background or malformed discovery fails closed (no name fallback)", async () => {
  await assert.rejects(discoverSession("sess-1", fake([live({ sessionId: "x", name: "sess-1" })], SENT)), (e: WakeError) => e.code === "target_not_found");
  await assert.rejects(discoverSession("sess-1", fake([live({ kind: "background" })], SENT)), (e: WakeError) => e.code === "target_not_found");
  const bad = join(dir, "bad"); writeFileSync(bad, "#!/bin/sh\necho nope\n"); chmodSync(bad, 0o755);
  await assert.rejects(discoverSession("sess-1", bad), (e: WakeError) => e.code === "discovery_failed");
});

test("helper argv keeps the fixed restrictions", () => {
  const a = helperArgs(target.socket, "hi");
  assert.equal(a[a.indexOf("--allowedTools") + 1], "SendMessage");
  assert.ok(a.includes("--strict-mcp-config"));
  assert.equal(a[a.indexOf("--mcp-config") + 1], '{"mcpServers":{}}');
  assert.equal(a[a.indexOf("--setting-sources") + 1], "");
  assert.ok(!a.includes("--resume") && !a.includes("-r") && !a.includes("--continue"));
  assert.ok(a[1].includes(`uds:${target.socket}`));
});

test("helper env is clean: no child-session or messaging variables", () => {
  const e = helperEnv({ PATH: "/p", HOME: "/h", LANG: "x", CLAUDE_CODE_CHILD_SESSION: "1", CLAUDE_CODE_MESSAGING_TOKEN: "t", CLAUDE_CODE_MESSAGING_SOCKET: "s", SECRET: "z" });
  assert.deepEqual(Object.keys(e).sort(), ["HOME", "LANG", "PATH"]);
});

test("success needs the unambiguous SENT result", async () => {
  await wakeSession(target, "hi", { claudeBin: fake([live()], SENT) });
});

test("helper exit 0 with a failure text (stale socket) is NOT a success", async () => {
  const bin = fake([live()], `echo '{"is_error":false,"result":"I could not send: ENOENT"}'`);
  await assert.rejects(wakeSession(target, "hi", { claudeBin: bin }), (e: WakeError) => e.code === "helper_failed");
});

test("is_error, bad JSON and non-zero exit fail", async () => {
  for (const h of [`echo '{"is_error":true,"result":"SENT"}'`, `echo garbage`, `echo '{"is_error":false,"result":"SENT"}'; exit 1`])
    await assert.rejects(wakeSession(target, "hi", { claudeBin: fake([live()], h) }), (e: WakeError) => e.code === "helper_failed");
});

test("a wrong session never reaches the helper", async () => {
  const log = join(dir, "called");
  const bin = fake([live({ sessionId: "other" })], `echo x >> ${log}; ${SENT}`);
  await assert.rejects(wakeSession(target, "hi", { claudeBin: bin }), (e: WakeError) => e.code === "target_not_found");
  assert.throws(() => readFileSync(log));
});

test("a helper that ignores SIGTERM is killed and bounded", async () => {
  const bin = fake([live()], `trap '' TERM; sleep 30`);
  const t0 = Date.now();
  await assert.rejects(wakeSession(target, "hi", { claudeBin: bin, helperTimeoutMs: 200, killGraceMs: 100 }), (e: WakeError) => e.code === "helper_failed");
  assert.ok(Date.now() - t0 < 3000);
});

test("wakeSession uses default discovery timeout when options omit it", async () => {
  const f = join(dir, `claude-${n++}`);
  writeFileSync(f, `#!/bin/sh\nif [ "$1" = "agents" ]; then sleep 0.3; echo '${JSON.stringify([live()])}'; exit 0; fi\nif [ "$1" = "-p" ]; then ${SENT}; exit 0; fi\nexit 2\n`);
  chmodSync(f, 0o755);
  await wakeSession(target, "hi", { claudeBin: f });
});

test("timeout is failure even if helper exits after SIGTERM with SENT", async () => {
  const bin = fake([live()], `trap 'echo "{\\"is_error\\":false,\\"result\\":\\"SENT\\"}"; exit 0' TERM; sleep 30 & wait`);
  await assert.rejects(wakeSession(target, "hi", { claudeBin: bin, helperTimeoutMs: 200, killGraceMs: 1000 }), (e: WakeError) => e.code === "helper_failed");
});

test("human text stays one argv element: no shell interpolation, no extra flags", async () => {
  const out = join(dir, "argv");
  const evil = `$(touch ${join(dir, "pwned")}) ; \`id\` --resume x\n"quoted"`;
  const bin = fake([live()], `printf '%s' "$2" > ${out}; ${SENT}`);
  await wakeSession(target, evil, { claudeBin: bin });
  assert.ok(readFileSync(out, "utf8").includes(evil));
  assert.throws(() => readFileSync(join(dir, "pwned")));
  const a = helperArgs(target.socket, evil);
  assert.equal(a.filter((x) => x === "--resume").length, 0);
});

test("a helper that dies by signal or cannot start fails closed", async () => {
  await assert.rejects(wakeSession(target, "hi", { claudeBin: fake([live()], `kill -9 $$`) }), (e: WakeError) => e.code === "helper_failed");
  await assert.rejects(wakeSession(target, "hi", { claudeBin: join(dir, "missing") }), (e: WakeError) => e.code === "discovery_failed");
});
