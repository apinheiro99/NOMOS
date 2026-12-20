// The runner at the process boundary (#87): a fake `claude` binary and a fake NOMOS inbox.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClaudeRunner } from "../src/claude-runner.ts";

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
  return { live, pending, make, sockets: () => (existsSync(sent) ? [...readFileSync(sent, "utf8").matchAll(/to="uds:([^"]+)"/g)].map((m) => m[1]) : []) };
}

test("each (project, actor) wakes its own session only; a wrong actor wakes nobody", async () => {
  const s = setup();
  s.live("one", "two");
  const runner = s.make();
  await runner.connect("p1", "claude", { sessionId: "one", socket: "/s/1" });
  s.pending.p1 = "claude";
  assert.equal((await runner.tick()).woken, 1);
  await runner.connect("p2", "claude", { sessionId: "two", socket: "/s/2" });
  s.pending.p2 = "claude";
  assert.equal((await runner.tick()).woken, 1);
  assert.deepEqual(s.sockets(), ["/s/1", "/s/2"]);
  s.pending.p1 = "other";
  assert.equal((await runner.tick()).unrouted, 1);
  assert.equal(s.sockets().length, 2);
});

test("a session that is not live does not connect", async () => {
  const s = setup();
  s.live("one");
  const runner = s.make();
  await assert.rejects(runner.connect("p1", "claude", { sessionId: "stale", socket: "/s/1" }), { code: "target_not_found" });
  assert.deepEqual(runner.routes(), []);
});

test("a dead session loses its route only, and run stops when none is left", async () => {
  const s = setup();
  s.live("one", "two");
  const runner = s.make();
  await runner.connect("p1", "claude", { sessionId: "one", socket: "/s/1" });
  await runner.connect("p2", "claude", { sessionId: "two", socket: "/s/2" });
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
  await runner.connect("p1", "claude", { sessionId: "one", socket: "/s/1" });
  assert.equal((await runner.tick()).errors, 1);
  assert.equal((await runner.tick()).errors, 1);
  const again = s.make();
  await again.connect("p1", "claude", { sessionId: "one", socket: "/s/1" });
  assert.equal((await again.tick()).errors, 1);
  assert.equal(s.sockets().length, 3);
});
