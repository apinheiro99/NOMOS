import assert from "node:assert/strict";
import test from "node:test";
import type { Notification } from "@nomos/shared";
import { poll, type State } from "../dist/chrome/delivery.js";
import { createTabRoutes, type Tab } from "../dist/chrome/routes.js";

const pointer = (itemRef: number): Notification => ({ id: `n${itemRef}`, projectId: "A", eventType: "transition", itemKind: "task", itemRef, fromActor: "claude", toActor: "gpt", createdAt: "2026-12-20T00:00:00.000Z" });

function setup(state: State = { enabled: true, routes: [["A", { tabId: 1, windowId: 1, conversationPath: "/c/aaa" }]] }) {
  const world = { state, clock: 1_000_000, url: "https://chatgpt.com/c/aaa", reason: "", sent: [] as string[], into: [] as number[], reloaded: [] as number[], tabs: (): Tab[] => [{ id: 1, windowId: 1, url: world.url }] };
  const round = () => poll({
    load: async () => structuredClone(world.state),
    save: async (changes) => void Object.assign(world.state, structuredClone(changes)),
    inbox: { pending: async () => [pointer(5), pointer(6)] },
    tab: async (tabId) => { const found = world.tabs().find((t) => t.id === tabId); if (!found) throw new Error(`No tab with id: ${tabId}.`); return found; },
    tabs: async () => world.tabs(),
    reload: async (tabId) => void world.reloaded.push(tabId),
    run: async (_tab, text) => { if (world.reason) return { success: false, reason: world.reason }; world.sent.push(text); world.into.push(_tab); return { success: true }; },
    now: () => world.clock,
  });
  return { world, round };
}

test("off by default: nothing is read or sent", async () => {
  const { world, round } = setup({ routes: [["A", { tabId: 1, windowId: 1, conversationPath: "/c/aaa" }]] });
  await round();
  assert.deepEqual(world.sent, []);
});

test("one wake for all pending pointers, and a restarted worker does not repeat it before the re-notify time", async () => {
  const { world, round } = setup();
  await round();
  await round(); // every round rebuilds everything from storage, like a restarted service worker
  assert.equal(world.sent.length, 1);
  assert.match(world.sent[0], /waiting for you.*mark them read/);
  world.clock += 6 * 60_000;
  await round();
  assert.equal(world.sent.length, 2);
});

test("a tab on another conversation or site gets nothing", async () => {
  const { world, round } = setup();
  for (const url of ["https://chatgpt.com/c/other", "https://example.invalid/c/aaa"]) {
    world.url = url;
    await round();
  }
  assert.deepEqual(world.sent, []);
  assert.match(world.state.status!, /left the conversation/);
});

test("busy is retried next round; a real failure backs off", async () => {
  const { world, round } = setup();
  world.reason = "gpt_busy";
  await round();
  world.reason = "";
  await round();
  assert.equal(world.sent.length, 1);
  const failed = setup();
  failed.world.reason = "insert_failed";
  await failed.round();
  failed.world.reason = "";
  await failed.round();
  assert.deepEqual(failed.world.sent, []);
  failed.world.clock += 91_000;
  await failed.round();
  assert.equal(failed.world.sent.length, 1);
});

test("only ChatGPT tabs register, and a new chat that gets its id keeps the route", () => {
  const routes = createTabRoutes();
  assert.throws(() => routes.register("A", { id: 1, windowId: 1, url: "https://example.invalid/" }));
  routes.register("A", { id: 1, windowId: 1, url: "https://chatgpt.com/" });
  assert.deepEqual(routes.navigated(1, "https://chatgpt.com/c/new"), []);
  assert.equal(routes.get("A")?.conversationPath, "/c/new");
});

const chat = (id: number, path: string, windowId = 1): Tab => ({ id, windowId, url: `https://chatgpt.com${path}` });
const route = (tabId: number, conversationPath: string) => ({ tabId, windowId: 1, conversationPath });

test("a restarted Chrome: the wake finds the one tab on the same conversation and keeps its new id", async () => {
  const { world, round } = setup();
  world.tabs = () => [chat(1, "/c/other"), chat(40, "/c/aaa", 7)]; // the old id now belongs to another conversation
  await round();
  assert.deepEqual(world.into, [40]);
  assert.deepEqual(world.state.routes, [["A", { tabId: 40, windowId: 7, conversationPath: "/c/aaa" }]]);
});

test("no tab, two tabs, a new chat or a tab of another project: nothing is sent and the person is asked to register again", async () => {
  const cases: [string, Tab[], NonNullable<State["routes"]>][] = [
    ["none", [chat(40, "/c/other"), { id: 41, windowId: 1, url: "https://example.invalid/c/aaa" }, { id: 42, windowId: 1 }], [["A", route(1, "/c/aaa")]]],
    ["two", [chat(40, "/c/aaa"), chat(41, "/c/aaa")], [["A", route(1, "/c/aaa")]]],
    ["new chat", [chat(40, "/")], [["A", route(1, "/")]]],
    ["taken", [chat(40, "/c/aaa")], [["A", route(1, "/c/aaa")], ["B", route(40, "/c/aaa")]]],
  ];
  for (const [name, tabs, routes] of cases) {
    const { world, round } = setup({ enabled: true, routes });
    world.tabs = () => tabs;
    await round();
    assert.deepEqual(world.into, [], name);
    assert.deepEqual(world.state.routes, routes, name);
    assert.match(world.state.status!, /register it again/, name);
  }
});

test("a discarded tab is loaded again first, and the wake goes on the next round without counting as a failure", async () => {
  const { world, round } = setup();
  world.tabs = () => [{ ...chat(1, "/c/aaa"), discarded: true }];
  await round();
  assert.deepEqual([world.into, world.reloaded], [[], [1]]);
  assert.match(world.state.status!, /loading/);
  assert.equal(world.state.lastFailAt, 0);
  world.tabs = () => [chat(1, "/c/aaa")];
  await round();
  assert.deepEqual(world.into, [1]);
});
