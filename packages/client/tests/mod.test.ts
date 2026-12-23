import assert from "node:assert/strict";
import { test } from "node:test";

import { register } from "../mod/register.ts";

const PROJECTS = [{ id: "p-one", name: "ONE" }, { id: "p-two", name: "TWO" }];

/** One chat: the mod on a fake engine whose NOMOS holds one pointer per project. */
async function chat() {
  const hooks = new Map<string, (...args: unknown[]) => Promise<unknown>>();
  const prompts: string[] = [];
  const polled: string[] = [];
  let tick = () => {};
  const $ = {
    command: { register: async () => {} },
    clock: { every: (_: number, fn: () => void) => { tick = fn; } },
    env: { get: async (name: string) => (name === "NOMOS_URL" ? "http://nomos.test" : "not-a-token") },
    ui: { status: () => {}, log: () => {} },
    prompt: { submit: async ({ text }: { text: string }) => void prompts.push(text) },
    http: {
      fetch: async (url: string) => {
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
    prompts, polled,
    async nomos(args: string) { const out = await hooks.get("command.run")!($, { args }) as { text: string }; await settle(); return out.text; },
    async timer() { tick(); await settle(); },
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
