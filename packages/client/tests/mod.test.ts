import assert from "node:assert/strict";
import { test } from "node:test";

import { register } from "../mod/register.ts";

const PROJECTS = [{ id: "p-one", name: "ONE" }, { id: "p-two", name: "TWO" }];

/** One chat: the mod on a fake engine whose NOMOS holds one pointer per project. */
async function chat() {
  const hooks = new Map<string, (...args: unknown[]) => Promise<unknown>>();
  const prompts: string[] = [];
  const polled: string[] = [];
  const timers = new Map<number, () => void>();
  const server = { status: 200 };
  // The engine's JSX factory, so the line can be read back as a plain tree.
  Object.assign(globalThis, { h: (type: string, props: object, ...children: unknown[]) => ({ type, props, children }) });
  const $ = {
    command: { register: async () => {} },
    clock: { every: (ms: number, fn: () => void) => { timers.set(ms, fn); } },
    env: { get: async (name: string) => (name === "NOMOS_URL" ? "http://nomos.test" : "not-a-token") },
    ui: { invalidate: () => {}, resolve: () => ({ Box: "Box", Text: "Text" }), log: () => {} },
    // No folder installed here, so the mod has nothing to update.
    fs: { read: async () => { throw new Error("ENOENT"); } },
    prompt: { submit: async ({ text }: { text: string }) => void prompts.push(text) },
    http: {
      fetch: async (url: string) => {
        if (server.status === 0) throw new Error("connection refused");
        if (server.status !== 200) return { ok: false, status: server.status, text: "" };
        const u = new URL(url);
        const project = u.searchParams.get("project_id");
        if (project) polled.push(project);
        const body = u.pathname === "/notifications/projects" ? PROJECTS
          : project ? [{ id: `n-${project}`, projectId: project, toActor: "claude", eventType: "x", renderedText: `work of ${project}` }] : {};
        return { ok: true, status: 200, text: JSON.stringify(body) };
      },
    },
  };
  const on = (event: string, a: unknown, b?: unknown) => { hooks.set(event, (b ?? a) as never); };
  register(on as never, {});
  await hooks.get("session.start")!($, {}, async () => ({}));
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  return {
    prompts, polled, server,
    async nomos(args: string) { const out = await hooks.get("command.run")!($, { args }) as { text: string }; await settle(); return out.text; },
    async timer() { timers.get(30_000)!(); await settle(); },
    async line() { return JSON.stringify(await hooks.get("ui.render")!($, {}, async () => null)); },
  };
}

test("/nomos lists the projects and connects nothing", async () => {
  const c = await chat();
  assert.match(await c.nomos(""), /ONE, TWO/);
  await c.timer();
  assert.deepEqual(c.polled, []);
});

test("each chat is woken only by its own project, once", async () => {
  const a = await chat(), b = await chat();
  await a.nomos("one");
  await b.nomos("TWO");
  await a.timer();
  await b.timer();
  assert.deepEqual(a.prompts, ["work of p-one"]);
  assert.deepEqual(b.prompts, ["work of p-two"]);
});

test("/nomos off stops polling; an unknown project connects nothing", async () => {
  const c = await chat();
  assert.match(await c.nomos("three"), /no project/);
  await c.nomos("one");
  await c.nomos("off");
  const before = c.polled.length;
  await c.timer();
  assert.equal(c.polled.length, before);
});

test("a refused token or an unreachable NOMOS is said, and connects nothing", async () => {
  const c = await chat();
  c.server.status = 401;
  assert.match(await c.nomos("one"), /401/);
  c.server.status = 0;
  assert.match(await c.nomos("one"), /connection refused/);
  c.server.status = 200;
  await c.timer();
  assert.deepEqual(c.polled, []);
});

test("an outage while connected wakes nothing, and the waiting work wakes once when NOMOS is back", async () => {
  const c = await chat();
  await c.nomos("");
  c.server.status = 503;
  await c.timer();
  assert.deepEqual(c.prompts, []);
  c.server.status = 200;
  await c.nomos("one");
  c.server.status = 0;
  await c.timer();
  c.server.status = 200;
  await c.timer();
  assert.deepEqual(c.prompts, ["work of p-one"]);
});

test("connecting a chat to another project leaves the first one", async () => {
  const c = await chat();
  await c.nomos("one");
  await c.nomos("two");
  c.polled.length = 0;
  await c.timer();
  assert.deepEqual(c.polled, ["p-two"]);
});

test("the line under the prompt says on, off while NOMOS is unreachable, and goes with /nomos off", async () => {
  const c = await chat();
  assert.equal(await c.line(), "null");
  await c.nomos("one");
  assert.match(await c.line(), /Wake-up on: ONE/);
  c.server.status = 0;
  await c.timer();
  assert.match(await c.line(), /Wake-up off: ONE/);
  c.server.status = 200;
  await c.timer();
  assert.match(await c.line(), /Wake-up on: ONE/);
  await c.nomos("off");
  assert.equal(await c.line(), "null");
});
