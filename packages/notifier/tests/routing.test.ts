import assert from "node:assert/strict";
import test from "node:test";
import type { Notification } from "@nomos/shared";
import { createClaudeDelivery, createDispatcher, createInbox, createRouteTable, wakeText } from "../dist/index.js";
import { createTabRoutes } from "../dist/chrome/routes.js";

const pointer = (id: string, projectId: string, toActor = "claude", itemRef = 7): Notification => ({ id, projectId, eventType: "transition", itemKind: "task", itemRef, fromActor: "gpt", toActor, createdAt: "2026-12-13T00:00:00.000Z" });
/** A NOMOS inbox that only holds what it was given, per project, like the real endpoint. */
const inboxOf = (all: Notification[]) => ({ pending: async (projectId: string) => all.filter((n) => n.projectId === projectId) });

test("a route table replaces by key and only the matching endpoint is dropped", () => {
  const table = createRouteTable<{ id: string }>();
  assert.equal(table.register("a", { id: "1" }), undefined);
  assert.deepEqual(table.register("a", { id: "2" }), { id: "1" });
  table.register("b", { id: "3" });
  assert.deepEqual(table.invalidate((e) => e.id === "1"), []); // the replaced endpoint closing late changes nothing
  assert.deepEqual(table.invalidate((e) => e.id === "2"), ["a"]);
  assert.deepEqual(table.keys(), ["b"]);
});

test("two Claude sessions for two projects each get only their project's pointer", async () => {
  const sent: string[] = [];
  const delivery = createClaudeDelivery({ inbox: inboxOf([pointer("n1", "A", "claude", 1), pointer("n2", "B", "claude", 2)]), alive: async () => true, sendMessage: async (s, text) => void sent.push(`${s.sessionId}:${text}`) });
  delivery.connect("A", "claude", { sessionId: "sA", address: "addr-A" });
  delivery.connect("B", "claude", { sessionId: "sB", address: "addr-B" });
  assert.deepEqual(await delivery.tick(), { woken: 2, unrouted: 0, errors: 0 });
  assert.deepEqual(sent, [`sA:${wakeText(pointer("n1", "A", "claude", 1))}`, `sB:${wakeText(pointer("n2", "B", "claude", 2))}`]);
});

test("closing session A invalidates only route A, and a replacement explicitly replaces the old route", async () => {
  const sent: string[] = [];
  const delivery = createClaudeDelivery({ inbox: inboxOf([pointer("n1", "A"), pointer("n2", "B")]), alive: async (s) => s.sessionId !== "dead", sendMessage: async (s) => void sent.push(s.sessionId), renotifyMs: 0 });
  delivery.connect("A", "claude", { sessionId: "sA", address: "x" });
  delivery.connect("B", "claude", { sessionId: "sB", address: "y" });
  assert.deepEqual(delivery.disconnect("sA").length, 1);
  assert.deepEqual(await delivery.tick(), { woken: 1, unrouted: 0, errors: 0 });
  assert.deepEqual(sent, ["sB"]);
  const replaced = delivery.connect("B", "claude", { sessionId: "sB2", address: "z" });
  assert.equal(replaced?.sessionId, "sB");
  sent.length = 0;
  await delivery.tick();
  assert.deepEqual(sent, ["sB2"]);
  // A session found dead when waking loses only its own route.
  delivery.connect("A", "claude", { sessionId: "dead", address: "d" });
  assert.deepEqual(await delivery.tick(), { woken: 1, unrouted: 0, errors: 1 });
  assert.deepEqual(delivery.routes(), ["B/claude"]);
});

test("a session cannot receive the pointers of another actor by naming it", async () => {
  const sent: string[] = [];
  // The inbox only returns what the credential of "claude" may read; a session registered under another actor name never matches.
  const delivery = createClaudeDelivery({ inbox: inboxOf([pointer("n1", "A", "claude")]), alive: async () => true, sendMessage: async (s) => void sent.push(s.sessionId) });
  delivery.connect("A", "gpt", { sessionId: "liar", address: "x" });
  assert.deepEqual(await delivery.tick(), { woken: 0, unrouted: 1, errors: 0 });
  assert.deepEqual(sent, []);
});

test("duplicates are not woken again before the re-notify time, a failure keeps the pointer for the next round, and a pointer of another project is refused", async () => {
  let clock = 0, failing = true;
  const sent: string[] = [];
  const dispatcher = createDispatcher<string>({
    inbox: inboxOf([pointer("n1", "A"), pointer("n1", "A"), { ...pointer("odd", "B"), projectId: "B" }]),
    projects: () => ["A"], route: () => "tab", now: () => clock, renotifyMs: 1000,
    send: async (_e, text) => { if (failing) throw new Error("tab gone"); sent.push(text); },
  });
  assert.deepEqual(await dispatcher.tick(), { woken: 0, unrouted: 0, errors: 1 });
  failing = false;
  assert.equal((await dispatcher.tick()).woken, 1); // the two copies of the same pointer wake once
  assert.equal((await dispatcher.tick()).woken, 0);
  clock = 2000;
  assert.equal((await dispatcher.tick()).woken, 1);
});

test("two ChatGPT tabs for two projects: routes are per project, closing or navigating one drops only it", () => {
  const routes = createTabRoutes();
  routes.register("A", { id: 1, windowId: 10, url: "https://chatgpt.com/c/aaa" });
  routes.register("B", { id: 2, windowId: 11, url: "https://chatgpt.com/c/bbb" });
  assert.equal(routes.get("A")?.tabId, 1);
  assert.equal(routes.get("B")?.tabId, 2);
  assert.deepEqual(routes.navigated(1, "https://chatgpt.com/c/other"), ["A"]);
  assert.equal(routes.get("A"), undefined);
  assert.equal(routes.navigated(2, "https://chatgpt.com/c/bbb?x=1").length, 0);
  assert.deepEqual(routes.closed(2), ["B"]);
  routes.register("A", { id: 3, windowId: 10, url: "https://chatgpt.com/c/new" });
  assert.equal(routes.register("A", { id: 4, windowId: 12, url: "https://chatgpt.com/c/newer" })?.tabId, 3);
  assert.deepEqual(routes.closed(3), []); // the replaced tab closing late changes nothing
  assert.equal(routes.get("A")?.tabId, 4);
});

test("the inbox client only reads: GET with the notifier token, no other verb", async () => {
  const calls: { url: string; method?: string; auth: string }[] = [];
  const fetcher = (async (url: URL, init: RequestInit) => { calls.push({ url: String(url), method: init.method, auth: (init.headers as Record<string, string>).authorization }); return new Response(JSON.stringify([]), { status: 200 }); }) as typeof fetch;
  const inbox = createInbox({ baseUrl: "http://nomos.invalid", token: "t0k", fetcher });
  await inbox.pending("a b");
  assert.deepEqual(calls, [{ url: "http://nomos.invalid/notifications?project_id=a%20b", method: undefined, auth: "Bearer t0k" }]);
  await assert.rejects(createInbox({ baseUrl: "http://nomos.invalid", token: "x", fetcher: (async () => new Response("", { status: 401 })) as typeof fetch }).pending("A"), /401/);
});

test("two pointers to one item wake once, and a restarted client wakes again from what is still owed", async () => {
  const sent: string[] = [];
  const owed = [pointer("n1", "A", "claude", 5), { ...pointer("assigned:5:9", "A", "claude", 5), eventType: "assigned" as const }];
  const make = () => createClaudeDelivery({ inbox: inboxOf(owed), alive: async () => true, sendMessage: async (s) => void sent.push(s.sessionId) });
  const first = make();
  first.connect("A", "claude", { sessionId: "s1", address: "x" });
  assert.deepEqual(await first.tick(), { woken: 1, unrouted: 0, errors: 0 });
  // The client lost everything it knew: the work is still owed, so it is woken again and the agent reads the current state.
  const restarted = make();
  restarted.connect("A", "claude", { sessionId: "s2", address: "y" });
  assert.deepEqual(await restarted.tick(), { woken: 1, unrouted: 0, errors: 0 });
  assert.deepEqual(sent, ["s1", "s2"]);
});

test("many pointers wake a route once; reading them stops it; unread ones come back with growing spacing; a concurrent tick does not double", async () => {
  let clock = 0;
  const owed = [pointer("n1", "A", "claude", 1), pointer("n2", "A", "claude", 2), pointer("n3", "A", "claude", 3)];
  const sent: string[] = [];
  const dispatcher = createDispatcher<string>({ inbox: inboxOf(owed), projects: () => ["A"], route: () => "s", now: () => clock, renotifyMs: 1000, send: async (_e, text) => void sent.push(text) });
  await Promise.all([dispatcher.tick(), dispatcher.tick()]);
  assert.equal(sent.length, 1);
  assert.doesNotMatch(sent[0], /#|n1/);
  const at = async (ms: number) => { clock = ms; return (await dispatcher.tick()).woken; };
  assert.deepEqual([await at(999), await at(1000), await at(2999), await at(3000)], [0, 1, 0, 1]);
  owed.splice(0, 1); // read in part: nothing new, no extra wake
  assert.equal(await at(3001), 0);
  owed.splice(0);
  assert.equal(await at(100_000), 0);
});

test("assigned work found live wakes once and never re-wakes, also right after its pointer is read", async () => {
  let clock = 0;
  const owed = [pointer("n1", "A", "claude", 5)];
  const dispatcher = createDispatcher<string>({ inbox: inboxOf(owed), projects: () => ["A"], route: () => "s", now: () => clock, renotifyMs: 1000, send: async () => {} });
  assert.equal((await dispatcher.tick()).woken, 1);
  owed[0] = { ...pointer("assigned:5:9", "A", "claude", 5), eventType: "assigned" };
  assert.equal((await dispatcher.tick()).woken, 0);
  clock = 1_000_000;
  assert.equal((await dispatcher.tick()).woken, 0);
});

test("one project per tab: registering another project on the same tab moves the tab, and stopping a project drops only its route", () => {
  const routes = createTabRoutes();
  routes.register("A", { id: 1, windowId: 10, url: "https://chatgpt.com/c/aaa" });
  routes.register("B", { id: 2, windowId: 10, url: "https://chatgpt.com/c/bbb" });
  routes.register("B", { id: 1, windowId: 10, url: "https://chatgpt.com/c/aaa" });
  assert.equal(routes.get("A"), undefined);
  assert.equal(routes.get("B")?.tabId, 1);
  routes.register("A", { id: 3, windowId: 10, url: "https://chatgpt.com/c/ccc" });
  assert.deepEqual(routes.stopped("A"), ["A"]);
  assert.deepEqual(routes.projects(), ["B"]);
  assert.deepEqual(routes.stopped("nothing"), []);
});

test("the inbox client lists projects with a GET and the notifier token only", async () => {
  const calls: { url: string; method?: string; auth: string }[] = [];
  const fetcher = (async (url: URL, init: RequestInit) => { calls.push({ url: String(url), method: init.method, auth: (init.headers as Record<string, string>).authorization }); return new Response(JSON.stringify([{ id: "p1", name: "NOMOS" }]), { status: 200 }); }) as typeof fetch;
  assert.deepEqual(await createInbox({ baseUrl: "http://nomos.invalid", token: "t0k", fetcher }).projects(), [{ id: "p1", name: "NOMOS" }]);
  assert.deepEqual(calls, [{ url: "http://nomos.invalid/notifications/projects", method: undefined, auth: "Bearer t0k" }]);
});

test("the wake sends the text the server rendered, unchanged, and reports a sent wake once; a failure is reported once and a wait never", async () => {
  const reported: string[] = [];
  const pointerWithText = { ...pointer("0192f1a0-0000-7000-8000-000000000009", "A", "claude", 5), renderedText: "#5 of Atlas moved from Request to In Progress" };
  const sent: string[] = [];
  let mode: "ok" | "fail" | "wait" = "fail";
  const dispatcher = createDispatcher<string>({
    inbox: { pending: async () => [pointerWithText], wake: async (id, result) => void reported.push(`${id}:${result}`) },
    projects: () => ["A"], route: () => "endpoint", renotifyMs: 0,
    send: async (_endpoint, text) => { if (mode === "fail") throw new Error("not sent: no_composer"); if (mode === "wait") throw new Error("waiting: cooldown"); sent.push(text); },
  });
  await dispatcher.tick();
  await dispatcher.tick();
  mode = "wait";
  await dispatcher.tick();
  mode = "ok";
  await dispatcher.tick();
  assert.deepEqual(sent, ["#5 of Atlas moved from Request to In Progress"]);
  assert.deepEqual(reported, ["0192f1a0-0000-7000-8000-000000000009:failed", "0192f1a0-0000-7000-8000-000000000009:sent"]);
});

test("the inbox client reports a wake with one POST: the pointer in the path, a fresh attempt id and a result, and nothing else", async () => {
  const calls: { url: string; method?: string; body: Record<string, string> }[] = [];
  const fetcher = (async (url: URL, init: RequestInit) => { calls.push({ url: String(url), method: init.method, body: JSON.parse(String(init.body)) }); return new Response(null, { status: 204 }); }) as typeof fetch;
  const inbox = createInbox({ baseUrl: "http://nomos.invalid", token: "t0k", fetcher });
  await inbox.wake("0192f1a0-0000-7000-8000-000000000009", "sent");
  await inbox.wake("assigned:5:9", "sent"); // work found live has no pointer: nothing is sent
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.url, "http://nomos.invalid/notifications/0192f1a0-0000-7000-8000-000000000009/wakes");
  assert.equal(calls[0]!.method, "POST");
  assert.deepEqual(Object.keys(calls[0]!.body).sort(), ["attemptId", "result"]);
  await assert.doesNotReject(createInbox({ baseUrl: "http://nomos.invalid", token: "t", fetcher: (async () => { throw new Error("down"); }) as typeof fetch }).wake("0192f1a0-0000-7000-8000-000000000009", "failed"));
});

test("the times of the pointer rule: a new move waits, or goes at once with 0; a waiting card is said again, also by a client that restarted", async () => {
  let clock = 0;
  const wait = 2;
  const owed = [{ ...pointer("n1", "A", "claude", 1), waitMinutes: wait }];
  const memory = new Map();
  const make = () => createDispatcher<string>({ inbox: inboxOf(owed), projects: () => ["A"], route: () => "s", memory, now: () => clock, send: async () => {} });
  const at = async (minutes: number) => { clock = minutes * 60_000; return (await make().tick()).woken; };
  assert.equal(await at(0), 1);
  owed[0] = { ...pointer("n2", "A", "claude", 2), waitMinutes: wait };
  assert.deepEqual([await at(1), await at(2)], [0, 1]);
  owed[0] = { ...pointer("n3", "A", "claude", 3), waitMinutes: 0 };
  assert.equal(await at(2.1), 1);
  assert.deepEqual([await at(2.5), await at(3.1)], [0, 1]);
  owed[0] = { ...pointer("assigned:3", "A", "claude", 3), eventType: "assigned" as const, waitMinutes: 5 };
  assert.deepEqual([await at(8), await at(8.1), await at(13), await at(13.1)], [0, 1, 0, 1]);
});

test("a replaced tab keeps its route only when the new tab shows the same conversation", () => {
  const routes = createTabRoutes();
  routes.register("A", { id: 1, windowId: 10, url: "https://chatgpt.com/c/aaa" });
  routes.register("B", { id: 2, windowId: 10, url: "https://chatgpt.com/c/bbb" });
  assert.deepEqual(routes.replaced(1, { id: 5, windowId: 11, url: "https://chatgpt.com/c/aaa" }), []);
  assert.deepEqual(routes.get("A"), { tabId: 5, windowId: 11, conversationPath: "/c/aaa" });
  assert.deepEqual(routes.closed(1), []); // the old id closing late changes nothing
  for (const tab of [{ id: 6, windowId: 10, url: "https://chatgpt.com/c/other" }, { id: 6, windowId: 10, url: "https://example.invalid/c/aaa" }, { id: 6, windowId: 10 }, undefined]) {
    routes.register("A", { id: 5, windowId: 10, url: "https://chatgpt.com/c/aaa" });
    assert.deepEqual(routes.replaced(5, tab), ["A"]);
    assert.deepEqual(routes.projects(), ["B"]);
  }
});
