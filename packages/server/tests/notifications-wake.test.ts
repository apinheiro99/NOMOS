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
  await pool.query("INSERT INTO actor_directories (project_id, directory) VALUES ($1, $2)", [project, JSON.stringify(directory([actor("c", "Claude"), actor("g", "GPT")]))]);
  const claude = await use.agents.create({ name: "Claude" });
  const gpt = await use.agents.create({ name: "GPT", wakeKind: "gpt" });
  const tokens = { claude: (await use.agents.createNotifier(claude.id)).token, gpt: (await use.agents.createNotifier(gpt.id)).token };
  const call = (path: string, token: string, init: RequestInit = {}) => fetch(`${base}${path}`, { ...init, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" } });
  return { use, server, base, project, tokens, call };
}

test("a pointer keeps the facts of its move, and the server renders the text of the reader with the six variables", needsDatabase, () => withDatabase(async (pool, db) => {
  const { use, server, project, tokens, call } = await setup(pool, db);
  try {
    await use.notifications.emit(pool, project, { itemKind: "task", itemRef: 88, fromActor: "g", toActor: "c", itemTitle: "Chrome wake", fromState: "Request", toState: "In Progress", movedBy: "GPT" });
    await use.notifications.saveSettings({ claudeText: "C {card} {title} of {project}: {from} to {to} by {by}", gptText: "G {card}" });
    const forClaude = await (await call(`/notifications?project_id=${project}`, tokens.claude)).json();
    assert.equal(forClaude.length, 1);
    assert.equal(forClaude[0].renderedText, "C #88 Chrome wake of Atlas: Request to In Progress by GPT");
    // A later rename or move changes nothing: the pointer holds what happened.
    assert.deepEqual([forClaude[0].projectName, forClaude[0].itemTitle, forClaude[0].fromState, forClaude[0].toState, forClaude[0].movedBy], ["Atlas", "Chrome wake", "Request", "In Progress", "GPT"]);
    await use.notifications.emit(pool, project, { itemKind: "task", itemRef: 90, fromActor: "c", toActor: "g", itemTitle: "T", fromState: "A", toState: "B", movedBy: "Claude" });
    const forGpt = await (await call(`/notifications?project_id=${project}`, tokens.gpt)).json();
    assert.equal(forGpt[0].renderedText, "G #90");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}));

test("the text an agent reads comes from its wake kind, never from its name", needsDatabase, () => withDatabase(async (pool, db) => {
  const { use, server, project, call } = await setup(pool, db);
  try {
    await pool.query("UPDATE actor_directories SET directory = jsonb_set(directory, '{actors}', directory->'actors' || $2::jsonb) WHERE project_id = $1", [project, JSON.stringify([actor("f", "gptfan"), actor("r", "Reviewer")])]);
    await use.notifications.saveSettings({ claudeText: "CLAUDE", gptText: "GPT" });
    const fan = await use.agents.create({ name: "gptfan" });
    const reviewer = await use.agents.create({ name: "Reviewer" });
    const tokenOf = async (a: { id: string }) => (await use.agents.createNotifier(a.id)).token;
    const [fanToken, reviewerToken] = [await tokenOf(fan), await tokenOf(reviewer)];
    await use.notifications.emit(pool, project, { itemKind: "task", itemRef: 1, fromActor: "c", toActor: "f", itemTitle: "T", fromState: "A", toState: "B", movedBy: "Claude" });
    await use.notifications.emit(pool, project, { itemKind: "task", itemRef: 2, fromActor: "c", toActor: "r", itemTitle: "T", fromState: "A", toState: "B", movedBy: "Claude" });
    const text = async (token: string) => (await (await call(`/notifications?project_id=${project}`, token)).json())[0].renderedText;
    assert.equal(await text(fanToken), "CLAUDE"); // a name that says gpt is not a kind
    assert.equal(await text(reviewerToken), "CLAUDE");
    assert.equal((await use.agents.setWakeKind(reviewer.id, { wakeKind: "gpt" })).wakeKind, "gpt");
    assert.equal(await text(reviewerToken), "GPT"); // a renamed or unrelated name still reads the text it was given
    await assert.rejects(use.agents.setWakeKind(reviewer.id, { wakeKind: "other" }), { status: 422 });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}));

test("the settings are global, refuse a variable that does not exist, and no notifier token can reach them", needsDatabase, () => withDatabase(async (pool, db) => {
  const { use, server, tokens, call } = await setup(pool, db);
  try {
    const defaults = await use.notifications.settings();
    for (const text of [defaults.claudeText, defaults.gptText]) for (const v of ["{card}", "{project}", "{title}", "{from}", "{to}", "{by}"]) assert.ok(text.includes(v), v);
    await assert.rejects(use.notifications.saveSettings({ claudeText: "Hi {nobody}", gptText: "ok" }), { code: "unknown-variable" });
    await assert.rejects(use.notifications.saveSettings({ claudeText: "", gptText: "ok" }), { code: "invalid-notification-settings" });
    assert.deepEqual(await use.notifications.settings(), defaults);
    assert.deepEqual(await use.notifications.saveSettings({ claudeText: "  {card} moved  ", gptText: "{to}" }), { claudeText: "{card} moved", gptText: "{to}" });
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
