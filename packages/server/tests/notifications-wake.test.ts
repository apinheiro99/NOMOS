import type { Notification } from "@nomos/shared";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { migrate } from "../dist/db/migrate.js";
import { parseNomosHttpConfig, startNomosHttpServer } from "../dist/http.js";
import { createNomosServer } from "../dist/server.js";
import { createUseCases } from "../dist/use-cases.js";
import { needsDatabase, withDatabase } from "./support/pg.ts";
import { fakeTaiga } from "./support/taiga.ts";

const directory = (actors: unknown[]) => ({ actors, defaults: { story: null, task: null, issue: null, epic: null }, executionDefaults: { Implementation: null, Investigation: null, Documentation: null, Operation: null } });
const actor = (id: string, name: string) => ({ id, name, kind: "agent", account: name, permissions: ["read"] });

async function setup(pool: import("pg").Pool, db: { url: string }) {
  await migrate(pool);
  const use = createUseCases(pool, fakeTaiga().source);
  const server = await startNomosHttpServer(parseNomosHttpConfig({ NOMOS_HTTP_PORT: "0", DATABASE_URL: db.url }), (caller) => createNomosServer([], use, caller), undefined, use);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const { rows } = await pool.query("INSERT INTO projects (name, idempotency_key) VALUES ('Atlas', 'k') RETURNING id");
  const project = rows[0].id as string;
  await pool.query("INSERT INTO connector_bindings (project_id, connector, connector_project) VALUES ($1, 'taiga', 'k')", [project]);
  await pool.query("INSERT INTO actor_directories (project_id, directory) VALUES ($1, $2)", [project, JSON.stringify(directory([actor("c", "Claude"), actor("g", "XPTO")]))]);
  const claude = await use.agents.create({ name: "Claude" });
  const gpt = await use.agents.create({ name: "XPTO" });
  const tokens = { claude: (await use.agents.createNotifier(claude.id)).token, gpt: (await use.agents.createNotifier(gpt.id)).token };
  const call = (path: string, token: string, init: RequestInit = {}) => fetch(`${base}${path}`, { ...init, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" } });
  return { use, server, base, project, tokens, call };
}

test("a pointer keeps the facts of its move, and the server renders the text of the reader with the six variables", needsDatabase, () => withDatabase(async (pool, db) => {
  const { use, server, project, tokens, call } = await setup(pool, db);
  try {
    await use.notifications.emit(pool, project, { itemKind: "task", itemRef: 88, fromActor: "g", toActor: "c", itemTitle: "Chrome wake", fromState: "Request", toState: "In Progress", movedBy: "GPT" });
    await use.notifications.saveSettings({ text: "C {card} {title} of {project}: {from} to {to} by {by}", assignedText: "W {card}", textWait: 1, assignedEvery: 1 });
    const forClaude = await (await call(`/notifications?project_id=${project}`, tokens.claude)).json();
    assert.equal(forClaude.length, 1);
    assert.equal(forClaude[0].renderedText, "C #88 Chrome wake of Atlas: Request to In Progress by GPT");
    assert.equal(forClaude[0].waitMinutes, 1);
    // A later rename or move changes nothing: the pointer holds what happened.
    assert.deepEqual([forClaude[0].projectName, forClaude[0].itemTitle, forClaude[0].fromState, forClaude[0].toState, forClaude[0].movedBy], ["Atlas", "Chrome wake", "Request", "In Progress", "GPT"]);
    await use.notifications.emit(pool, project, { itemKind: "task", itemRef: 90, fromActor: "c", toActor: "g", itemTitle: "T", fromState: "A", toState: "B", movedBy: "Claude" });
    const forGpt = await (await call(`/notifications?project_id=${project}`, tokens.gpt)).json();
    assert.equal(forGpt[0].renderedText, "C #90 T of Atlas: A to B by Claude");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}));

test("every agent with a notifier token reads the one message, whatever its name, and a revoked one reads nothing", needsDatabase, () => withDatabase(async (pool, db) => {
  const { use, server, project, call } = await setup(pool, db);
  try {
    await pool.query("UPDATE actor_directories SET directory = jsonb_set(directory, '{actors}', directory->'actors' || $2::jsonb) WHERE project_id = $1", [project, JSON.stringify([actor("o", "OpenCode")])]);
    await use.notifications.saveSettings({ text: "ONE {card}", assignedText: "WAIT {card}", textWait: 1, assignedEvery: 1 });
    const agent = await use.agents.create({ name: "OpenCode" });
    await use.notifications.emit(pool, project, { itemKind: "task", itemRef: 1, fromActor: "c", toActor: "o", itemTitle: "T", fromState: "A", toState: "B", movedBy: "Claude" });
    const { token } = await use.agents.createNotifier(agent.id);
    assert.equal((await (await call(`/notifications?project_id=${project}`, token)).json())[0].renderedText, "ONE #1");
    await use.agents.revokeNotifier(agent.id);
    assert.equal((await call(`/notifications?project_id=${project}`, token)).status, 401);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}));

test("the settings are global, refuse a variable that does not exist, and no notifier token can reach them", needsDatabase, () => withDatabase(async (pool, db) => {
  const { use, server, tokens, call } = await setup(pool, db);
  try {
    const defaults = await use.notifications.settings();
    for (const v of ["{card}", "{project}", "{title}", "{from}", "{to}", "{by}"]) assert.ok(defaults.text.includes(v), v);
    await assert.rejects(use.notifications.saveSettings({ text: "Hi {nobody}", assignedText: "ok", textWait: 1, assignedEvery: 1 }), { code: "unknown-variable" });
    await assert.rejects(use.notifications.saveSettings({ text: "", assignedText: "ok", textWait: 1, assignedEvery: 1 }), { code: "invalid-notification-settings" });
    assert.deepEqual(await use.notifications.settings(), defaults);
    assert.match(defaults.assignedText, /is assigned to you/);
    assert.deepEqual(await use.notifications.saveSettings({ text: "  {card} moved  ", assignedText: " {card} waits in {project} ", textWait: 1, assignedEvery: 1 }), { text: "{card} moved", assignedText: "{card} waits in {project}", textWait: 1, assignedEvery: 1 });
    await assert.rejects(use.notifications.saveSettings({ text: "ok", assignedText: "{from}", textWait: 1, assignedEvery: 1 }), { code: "unknown-variable" });
    const [waiting] = await use.notifications.render([{ eventType: "assigned", itemRef: 7, projectName: "Atlas" } as Notification]);
    assert.equal(waiting.renderedText, "#7 waits in Atlas");
    // What an older release left in gpt_text is a text of a move: the default is used instead.
    await pool.query("UPDATE notification_settings SET gpt_text = '{card} from {from}'");
    assert.match((await use.notifications.settings()).assignedText, /is assigned to you/);
    for (const method of ["GET", "PUT"]) assert.equal((await call("/notifications/settings", tokens.claude, { method })).status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}));

test("a reported wake is logged once, marks nothing as read, belongs to its agent and dies with the token", needsDatabase, () => withDatabase(async (pool, db) => {
  const { use, server, project, tokens, call } = await setup(pool, db);
  try {
    await use.notifications.emit(pool, project, { itemKind: "task", itemRef: 88, fromActor: "g", toActor: "c", itemTitle: "T", fromState: "Request", toState: "In Progress", movedBy: "GPT" });
    const [pointer] = await (await call(`/notifications?project_id=${project}`, tokens.claude)).json();
    const attempt = "0192f1a0-0000-7000-8000-000000000001";
    const report = (token: string, body: unknown) => call(`/notifications/${pointer.id}/wakes`, token, { method: "POST", body: JSON.stringify(body) });
    assert.equal((await report(tokens.claude, { attemptId: attempt, result: "sent" })).status, 204);
    assert.equal((await report(tokens.claude, { attemptId: attempt, result: "sent" })).status, 204); // the same attempt again
    assert.equal((await pool.query("SELECT 1 FROM wake_log")).rowCount, 1);
    assert.equal((await pool.query("SELECT 1 FROM notifications WHERE read_at IS NOT NULL")).rowCount, 0);
    assert.equal((await report(tokens.claude, { attemptId: "not-a-uuid", result: "sent" })).status, 422);
    assert.equal((await report(tokens.claude, { attemptId: "0192f1a0-0000-7000-8000-000000000002", result: "text of the wake" })).status, 422);
    assert.equal((await report(tokens.gpt, { attemptId: "0192f1a0-0000-7000-8000-000000000003", result: "sent" })).status, 404); // the pointer is not GPT's
    assert.equal((await call(`/notifications/${pointer.id}/wakes`, tokens.claude)).status, 405);
    assert.equal((await pool.query("SELECT 1 FROM wake_log")).rowCount, 1);
    const [wake] = await use.notifications.wakes();
    assert.deepEqual({ ...wake, id: undefined, at: undefined }, { id: undefined, at: undefined, projectName: "Atlas", agent: "Claude", itemRef: 88, fromState: "Request", toState: "In Progress", result: "sent" });
    assert.ok(!JSON.stringify(await pool.query("SELECT * FROM wake_log")).includes(tokens.claude));
    const claude = (await use.agents.list()).find((a) => a.name === "Claude")!;
    await use.agents.revokeNotifier(claude.id);
    assert.equal((await report(tokens.claude, { attemptId: "0192f1a0-0000-7000-8000-000000000004", result: "sent" })).status, 401);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}));

test("the test message goes once, only to the agent chosen, is logged when sent and keeps the real pointers", needsDatabase, () => withDatabase(async (pool, db) => {
  const { use, server, project, tokens, call } = await setup(pool, db);
  try {
    await use.notifications.emit(pool, project, { itemKind: "task", itemRef: 7, fromActor: "g", toActor: "c", itemTitle: "T", fromState: "A", toState: "B", movedBy: "XPTO" });
    const claudeId = (await use.agents.list()).find((a) => a.name === "Claude")!.id;
    await assert.rejects(use.notifications.test({}), { status: 422 });
    assert.deepEqual(await use.notifications.test({ agentId: claudeId }), { agents: 1 });
    const read = async (token: string) => (await call(`/notifications?project_id=${project}`, token)).json() as Promise<Notification[]>;
    const [mine, ...others] = await read(tokens.claude);
    assert.equal(mine.renderedText, "NOMOS: test message. No action needed.");
    assert.equal(mine.waitMinutes, 0);
    assert.equal(others.length, 0);
    assert.deepEqual((await read(tokens.gpt)).filter((n) => n.renderedText === mine.renderedText), []); // only the agent chosen gets it
    const wake = (token: string, result: string) => call(`/notifications/${mine.id}/wakes`, token, { method: "POST", body: JSON.stringify({ attemptId: crypto.randomUUID(), result }) });
    assert.equal((await wake(tokens.gpt, "sent")).status, 404);
    assert.equal((await wake(tokens.claude, "failed")).status, 204);
    assert.equal((await read(tokens.claude))[0].id, mine.id);
    assert.equal((await wake(tokens.claude, "sent")).status, 204);
    assert.deepEqual((await read(tokens.claude)).map((n) => n.itemRef), [7]);
    assert.deepEqual((await use.notifications.wakes()).map((w) => [w.agent, w.itemRef, w.projectName, w.result]), [["Claude", 0, "Atlas", "sent"], ["Claude", 0, "Atlas", "failed"]]);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}));
