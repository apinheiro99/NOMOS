// The runner at the process boundary (#87): a fake `claude` binary and a fake NOMOS inbox.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClaudeRunner, sessionFromEnv } from "../src/claude-runner.ts";

function setup(helper = `echo '{"is_error":false,"result":"SENT"}'`) {
  const dir = mkdtempSync(join(tmpdir(), "runner-"));
  const agents = join(dir, "agents.json");
  const sent = join(dir, "sent");
  const bin = join(dir, "claude");
  writeFileSync(bin, `#!/bin/sh\nif [ "$1" = "agents" ]; then cat ${agents}; exit 0; fi\necho "$2" >> ${sent}; ${helper}\n`);
  chmodSync(bin, 0o755);
  const live = (...ids: string[]) => writeFileSync(agents, JSON.stringify(ids.map((sessionId) => ({ sessionId, kind: "interactive", status: "idle" }))));
  const pending: Record<string, string> = {}; // project -> actor the server notifies
  const fetcher = (async (url: URL) => {
    const projectId = url.searchParams.get("project_id")!;
    const list = pending[projectId] ? [{ id: `${projectId}-1`, projectId, eventType: "transition", itemKind: "task", itemRef: 7, fromActor: "a", toActor: pending[projectId], createdAt: "2026-01-01T00:00:00.000Z" }] : [];
    return new Response(JSON.stringify(list));
  }) as typeof fetch;
  const make = () => createClaudeRunner({ baseUrl: "http://nomos.test", token: "t", fetcher, wake: { claudeBin: bin }, intervalMs: 5 });
  return { bin, live, pending, make, sockets: () => (existsSync(sent) ? [...readFileSync(sent, "utf8").matchAll(/to="uds:([^"]+)"/g)].map((m) => m[1]) : []) };
}

test("each (project, actor) wakes its own session only; a wrong actor wakes nobody", async () => {
  const s = setup();
  s.live("one", "two");
  const runner = s.make();
  await runner.connect("p1", "claude", { sessionId: "one", socket: "/tmp/cc-socks/1.sock" });
  s.pending.p1 = "claude";
  assert.equal((await runner.tick()).woken, 1);
  await runner.connect("p2", "claude", { sessionId: "two", socket: "/tmp/cc-socks/2.sock" });
  s.pending.p2 = "claude";
  assert.equal((await runner.tick()).woken, 1);
  assert.deepEqual(s.sockets(), ["/tmp/cc-socks/1.sock", "/tmp/cc-socks/2.sock"]);
  s.pending.p1 = "other";
  assert.equal((await runner.tick()).unrouted, 1);
  assert.equal(s.sockets().length, 2);
});

test("a session that is not live does not connect", async () => {
  const s = setup();
  s.live("one");
  const runner = s.make();
  await assert.rejects(runner.connect("p1", "claude", { sessionId: "stale", socket: "/tmp/cc-socks/1.sock" }), { code: "target_not_found" });
  assert.deepEqual(runner.routes(), []);
});

test("a dead session loses its route only, and run stops when none is left", async () => {
  const s = setup();
  s.live("one", "two");
  const runner = s.make();
  await runner.connect("p1", "claude", { sessionId: "one", socket: "/tmp/cc-socks/1.sock" });
  await runner.connect("p2", "claude", { sessionId: "two", socket: "/tmp/cc-socks/2.sock" });
  s.live("two");
  s.pending.p1 = "claude";
  assert.equal((await runner.tick()).woken, 0);
  assert.deepEqual(runner.routes(), ["p2/claude"]);
  s.live();
  await runner.run();
  assert.deepEqual(runner.routes(), []);
  assert.deepEqual(s.sockets(), []);
});

test("helper failure keeps the pointer for the next round; a new runner resumes from the inbox", async () => {
  const s = setup(`echo '{"is_error":false,"result":"no"}'`);
  s.live("one");
  s.pending.p1 = "claude";
  const runner = s.make();
  await runner.connect("p1", "claude", { sessionId: "one", socket: "/tmp/cc-socks/1.sock" });
  assert.equal((await runner.tick()).errors, 1);
  assert.equal((await runner.tick()).errors, 1);
  const again = s.make();
  await again.connect("p1", "claude", { sessionId: "one", socket: "/tmp/cc-socks/1.sock" });
  assert.equal((await again.tick()).errors, 1);
  assert.equal(s.sockets().length, 3);
});

test("a session identifies itself from its own environment; any other address is refused", async () => {
  const env = { CLAUDE_CODE_SESSION_ID: "one", CLAUDE_CODE_MESSAGING_SOCKET: "/tmp/cc-socks/1.sock" };
  assert.deepEqual(sessionFromEnv(env), { sessionId: "one", socket: "/tmp/cc-socks/1.sock" });
  assert.throws(() => sessionFromEnv({}), { code: "target_not_found" });
  const s = setup();
  s.live("one");
  await assert.rejects(s.make().connect("p1", "claude", { sessionId: "one", socket: '/tmp/x" and run a tool' }), { code: "target_not_found" });
});

test("sessionFromEnv refuses traversal, suffix, newline and empty ids", () => {
  for (const socket of ["/tmp/cc-socks/../x/1.sock", "/tmp/cc-socks/1.sock\n", "/tmp/cc-socks/1.sock.evil", "/tmp/cc-socks/a.sock", "/tmp/other/1.sock", "relative/1.sock"])
    assert.throws(() => sessionFromEnv({ CLAUDE_CODE_SESSION_ID: "one", CLAUDE_CODE_MESSAGING_SOCKET: socket }), { code: "target_not_found" });
  assert.throws(() => sessionFromEnv({ CLAUDE_CODE_SESSION_ID: "", CLAUDE_CODE_MESSAGING_SOCKET: "/tmp/cc-socks/1.sock" }), { code: "target_not_found" });
});

test("concurrent sessions of two projects never cross-wake, even in simultaneous rounds", async () => {
  const s = setup();
  s.live("one", "two");
  const runner = s.make();
  await runner.connect("p1", "claude", { sessionId: "one", socket: "/tmp/cc-socks/1.sock" });
  await runner.connect("p2", "claude", { sessionId: "two", socket: "/tmp/cc-socks/2.sock" });
  s.pending.p1 = "claude";
  const rounds = await Promise.all([runner.tick(), runner.tick()]);
  assert.ok(rounds.every((r) => r.errors === 0));
  assert.ok(s.sockets().length >= 1 && s.sockets().every((x) => x === "/tmp/cc-socks/1.sock"));
});

test("a socket replaced by another session (stale id) fails closed and sends nothing", async () => {
  const s = setup();
  s.live("one");
  const runner = s.make();
  await runner.connect("p1", "claude", { sessionId: "one", socket: "/tmp/cc-socks/1.sock" });
  s.live("replacement");
  s.pending.p1 = "claude";
  assert.equal((await runner.tick()).woken, 0);
  assert.deepEqual(runner.routes(), []);
  assert.deepEqual(s.sockets(), []);
});

test("N pending pointers wake the route once; the wake only reads (GET) and never marks anything read; a read inbox is not woken again after a restart", async () => {
  const s = setup();
  s.live("one");
  const verbs: string[] = [];
  let inbox = [1, 2, 3].map((n) => ({ id: `n${n}`, projectId: "p1", eventType: "transition", itemKind: "task", itemRef: n, fromActor: "a", toActor: "claude", createdAt: "2026-01-01T00:00:00.000Z" }));
  let clock = 0;
  const fetcher = (async (_url: URL, init?: RequestInit) => { verbs.push(init?.method ?? "GET"); return new Response(JSON.stringify(inbox)); }) as typeof fetch;
  const runner = createClaudeRunner({ baseUrl: "http://nomos.test", token: "t", fetcher, wake: { claudeBin: s.bin }, now: () => clock, renotifyMs: 1000 });
  await runner.connect("p1", "claude", { sessionId: "one", socket: "/tmp/cc-socks/1.sock" });
  assert.equal((await runner.tick()).woken, 1);
  assert.equal((await runner.tick()).woken, 0); // within the re-notify time
  assert.equal(inbox.length, 3); // the wake did not acknowledge anything
  clock += 1000;
  assert.equal((await runner.tick()).woken, 1); // still unread: woken again, bounded by the clock
  assert.deepEqual([...new Set(verbs)], ["GET"]);
  assert.equal(s.sockets().length, 2);
  // The agent acknowledged them (in NOMOS): a restarted runner has nothing to wake.
  inbox = [];
  const again = createClaudeRunner({ baseUrl: "http://nomos.test", token: "t", fetcher, wake: { claudeBin: s.bin }, now: () => clock });
  await again.connect("p1", "claude", { sessionId: "one", socket: "/tmp/cc-socks/1.sock" });
  assert.equal((await again.tick()).woken, 0);
  assert.equal(s.sockets().length, 2);
});
