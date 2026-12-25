import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { migrate } from "../dist/db/migrate.js";
import { parseNomosHttpConfig, startNomosHttpServer } from "../dist/http.js";
import { createNomosServer } from "../dist/server.js";
import { createUseCases } from "../dist/use-cases.js";
import { needsDatabase, withDatabase } from "./support/pg.ts";
import { fakeTaiga } from "./support/taiga.ts";

test("the token says who calls MCP, stops when revoked and is never stored", needsDatabase, () => withDatabase(async (pool, db) => {
  await migrate(pool);
  const use = createUseCases(pool, fakeTaiga().source);
  const callers: (string | undefined)[] = [];
  const start = (env: NodeJS.ProcessEnv) => startNomosHttpServer(
    parseNomosHttpConfig({ NOMOS_HTTP_PORT: "0", NOMOS_HTTP_HOST: "0.0.0.0", NOMOS_HTTP_ALLOW_NON_LOOPBACK: "1", DATABASE_URL: db.url, ...env }),
    (caller) => { callers.push(caller); return createNomosServer([], use, caller); }, undefined, use);
  // The same rules on an external bind and on loopback.
  const servers = await Promise.all([start({}), start({ NOMOS_HTTP_HOST: "127.0.0.1" })]);
  const status = async (server: number, authorization?: string) => (await fetch(`http://127.0.0.1:${(servers[server].address() as AddressInfo).port}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...(authorization ? { authorization } : {}) },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "x", version: "1" } } }),
  })).status;
  try {
    const claude = await use.agents.create({ name: "Claude" });
    const gpt = await use.agents.create({ name: "GPT" });
    const token = claude.token;
    for (const server of [0, 1]) {
      for (const bad of [undefined, "Bearer nope", "Bearer ", "Bearer plainword", token]) assert.equal(await status(server, bad), 401, String(bad === token ? "no scheme" : bad));
      assert.equal(await status(server, `Bearer ${token}`), 200);
      assert.equal(await status(server, `Bearer ${gpt.token}`), 200);
    }
    assert.deepEqual(callers, ["Claude", "GPT", "Claude", "GPT"]);

    const { rows } = await pool.query("SELECT agent_tokens::text AS row, digest FROM agent_tokens");
    for (const r of rows) assert.ok(!r.row.includes(token) && !r.digest.includes(token) && !r.row.includes(gpt.token));
    assert.ok(!JSON.stringify(await use.agents.list()).includes(token));

    await use.agents.revoke(claude.id);
    for (const server of [0, 1]) {
      assert.equal(await status(server, `Bearer ${token}`), 401);
      assert.equal(await status(server, `Bearer ${gpt.token}`), 200);
    }
  } finally {
    for (const server of servers) { server.close(); server.closeAllConnections(); }
  }
}));

test("the notifier token lists only the projects where its agent is an actor, and names no one else's", needsDatabase, () => withDatabase(async (pool, db) => {
  await migrate(pool);
  const use = createUseCases(pool, fakeTaiga().source);
  const server = await startNomosHttpServer(parseNomosHttpConfig({ NOMOS_HTTP_PORT: "0", DATABASE_URL: db.url }), (caller) => createNomosServer([], use, caller), undefined, use);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const directory = (actors: unknown[]) => ({ actors, defaults: { story: null, task: null, issue: null, epic: null }, executionDefaults: { Implementation: null, Investigation: null, Documentation: null, Operation: null } });
  const add = async (name: string, key: string, actors: unknown[]) => {
    const { rows } = await pool.query("INSERT INTO projects (name, idempotency_key) VALUES ($1, $2) RETURNING id", [name, key]);
    await pool.query("INSERT INTO connector_bindings (project_id, connector, connector_project) VALUES ($1, 'taiga', $2)", [rows[0].id, key]);
    await pool.query("INSERT INTO actor_directories (project_id, directory) VALUES ($1, $2)", [rows[0].id, JSON.stringify(directory(actors))]);
    return rows[0].id as string;
  };
  try {
    const agent = await use.agents.create({ name: "Claude" });
    const { token } = await use.agents.createNotifier(agent.id);
    const mine = await add("Mine", "k1", [{ id: "c", name: "Claude", kind: "agent", account: "Claude", permissions: ["read"] }]);
    await add("Other", "k2", [{ id: "g", name: "GPT", kind: "agent", account: "chatgpt", permissions: ["read"] }]);
    const answer = await fetch(`${base}/notifications/projects`, { headers: { authorization: `Bearer ${token}` } });
    assert.equal(answer.status, 200);
    assert.deepEqual(await answer.json(), [{ id: mine, name: "Mine" }]);
    assert.equal((await fetch(`${base}/notifications/projects`)).status, 401);
    assert.equal((await fetch(`${base}/notifications/projects`, { headers: { authorization: `Bearer ${agent.token}` } })).status, 401);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}));

test("a notifier token is shown once, replaces the previous one, reads only /notifications and dies with its revoke or its agent", needsDatabase, () => withDatabase(async (pool, db) => {
  await migrate(pool);
  const use = createUseCases(pool, fakeTaiga().source);
  const server = await startNomosHttpServer(parseNomosHttpConfig({ NOMOS_HTTP_PORT: "0", DATABASE_URL: db.url }), (caller) => createNomosServer([], use, caller), undefined, use);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const get = async (path: string, token: string) => (await fetch(`${base}${path}`, { headers: { authorization: `Bearer ${token}` } })).status;
  const mcp = async (token: string) => (await fetch(`${base}/mcp`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "x", version: "1" } } }),
  })).status;
  try {
    const agent = await use.agents.create({ name: "Claude" });
    const first = await use.agents.createNotifier(agent.id);
    assert.equal(await get("/notifications/health", first.token), 200);
    // The capabilities do not cross.
    assert.equal(await mcp(first.token), 401);
    assert.equal(await get("/notifications/health", agent.token), 401);
    assert.equal(await mcp(agent.token), 200);
    // Shown once: nothing the API lists can give it back, and only its digest is stored.
    assert.ok(!JSON.stringify(await use.agents.list()).includes(first.token));
    const stored = (await pool.query("SELECT notifier_tokens::text AS row, digest FROM notifier_tokens")).rows;
    assert.equal(stored.length, 1);
    assert.ok(!stored[0].row.includes(first.token) && stored[0].digest !== first.token);
    // A new token replaces the old one at once.
    const second = await use.agents.createNotifier(agent.id);
    assert.notEqual(second.token, first.token);
    assert.equal(await get("/notifications/health", first.token), 401);
    assert.equal(await get("/notifications/health", second.token), 200);
    // Revoking it stops it at once, twice is harmless, and the MCP token is untouched.
    await use.agents.revokeNotifier(agent.id);
    await use.agents.revokeNotifier(agent.id);
    assert.equal(await get("/notifications/health", second.token), 401);
    assert.equal(await mcp(agent.token), 200);
    // Revoking the agent also stops a notifier created after.
    const third = await use.agents.createNotifier(agent.id);
    await use.agents.revoke(agent.id);
    assert.equal(await get("/notifications/health", third.token), 401);
    assert.equal((await pool.query("SELECT 1 FROM notifier_tokens")).rowCount, 0);
  } finally {
    server.close(); server.closeAllConnections();
  }
}));

test("an agent made for a project is created and joined in one step: a refusal in between leaves no agent, no token and no actor", needsDatabase, () => withDatabase(async (pool) => {
  await migrate(pool);
  const use = createUseCases(pool, fakeTaiga().source);
  const { rows } = await pool.query("INSERT INTO projects (name, idempotency_key) VALUES ('Atlas', 'k') RETURNING id");
  const project = rows[0].id as string;
  const person = { id: "0192f1a0-0000-7000-8000-0000000000aa", name: "Ana", kind: "person", account: "Ana", permissions: [] };
  await pool.query("INSERT INTO actor_directories (project_id, directory) VALUES ($1, $2)", [project, JSON.stringify({ actors: [person], defaults: { story: null, task: null, issue: null, epic: null }, executionDefaults: { Implementation: null, Investigation: null, Documentation: null, Operation: null } })]);
  const counts = async () => ({ agents: (await pool.query("SELECT count(*)::int AS n FROM agent_tokens")).rows[0].n, actors: (await use.actors.get(project)).actors.length });

  // The directory changed after the person read it: the actor is refused after the agent was inserted, and nothing stays.
  await assert.rejects(use.agents.create({ name: "Claude", join: { projectId: project, revision: 7 } }), { status: 412 });
  assert.deepEqual(await counts(), { agents: 0, actors: 1 });
  // The account is already in the project.
  await assert.rejects(use.agents.create({ name: "ana", join: { projectId: project, revision: 1 } }), { status: 422 });
  assert.deepEqual(await counts(), { agents: 0, actors: 1 });
  // An unknown project.
  await assert.rejects(use.agents.create({ name: "Claude", join: { projectId: "0192f1a0-0000-7000-8000-0000000000bb", revision: 1 } }), { status: 404 });
  assert.deepEqual(await counts(), { agents: 0, actors: 1 });

  const made = await use.agents.create({ name: "Claude", join: { projectId: project, revision: 1 } });
  assert.ok(made.token);
  const directory = await use.actors.get(project);
  assert.equal(directory.revision, 2);
  assert.deepEqual(directory.actors.filter((a) => a.kind === "agent").map((a) => [a.name, a.account, a.permissions]), [["Claude", "Claude", []]]);
  assert.equal((await counts()).agents, 1);
  // Reading the same revision again is a conflict: nothing more is created.
  await assert.rejects(use.agents.create({ name: "GPT", join: { projectId: project, revision: 1 } }), { status: 412 });
  assert.equal((await counts()).agents, 1);
}));

test("an agent leaves its last project and its token is revoked in one step: a failure anywhere leaves both as they were", needsDatabase, () => withDatabase(async (pool) => {
  await migrate(pool);
  const use = createUseCases(pool, fakeTaiga().source);
  const { rows } = await pool.query("INSERT INTO projects (name, idempotency_key) VALUES ('Atlas', 'k') RETURNING id");
  const project = rows[0].id as string;
  const person = { id: "0192f1a0-0000-7000-8000-0000000000aa", name: "Ana", kind: "person", account: "Ana", permissions: [] };
  await pool.query("INSERT INTO actor_directories (project_id, directory) VALUES ($1, $2)", [project, JSON.stringify({ actors: [person], defaults: { story: null, task: null, issue: null, epic: null }, executionDefaults: { Implementation: null, Investigation: null, Documentation: null, Operation: null } })]);
  const claude = await use.agents.create({ name: "Claude", join: { projectId: project, revision: 1 } });
  await use.agents.create({ name: "GPT", join: { projectId: project, revision: 2 } });
  await use.agents.createNotifier(claude.id);
  const actorOf = async (name: string) => (await use.actors.get(project)).actors.find((a) => a.name === name)!;
  const state = async () => ({ revision: (await use.actors.get(project)).revision, actors: (await use.actors.get(project)).actors.length, tokens: (await use.agents.list()).length, notifiers: (await pool.query("SELECT count(*)::int AS n FROM notifier_tokens")).rows[0].n });
  const before = await state();
  assert.deepEqual(before, { revision: 3, actors: 3, tokens: 2, notifiers: 1 });
  const claudeActor = await actorOf("Claude");
  const gptActor = await actorOf("GPT");

  // The input is not deduced: a missing or malformed field changes nothing.
  for (const bad of [{}, { projectId: project, actorId: claudeActor.id }, { projectId: "x", actorId: claudeActor.id, revision: 3 }, { projectId: project, actorId: claudeActor.id, revision: "3" }]) await assert.rejects(use.agents.leave(claude.id, bad), { status: 422 });
  // An old revision, an unknown project, an unknown actor, and an actor that belongs to another agent.
  await assert.rejects(use.agents.leave(claude.id, { projectId: project, actorId: claudeActor.id, revision: 2 }), { status: 412 });
  await assert.rejects(use.agents.leave(claude.id, { projectId: "0192f1a0-0000-7000-8000-0000000000bb", actorId: claudeActor.id, revision: 3 }), { status: 404 });
  await assert.rejects(use.agents.leave(claude.id, { projectId: project, actorId: "0192f1a0-0000-7000-8000-0000000000cc", revision: 3 }), { status: 404 });
  await assert.rejects(use.agents.leave(claude.id, { projectId: project, actorId: gptActor.id, revision: 3 }), { status: 422 });
  await assert.rejects(use.agents.leave(claude.id, { projectId: project, actorId: person.id, revision: 3 }), { status: 422 });
  assert.deepEqual(await state(), before);

  // The last project without saying so: nothing changes.
  await assert.rejects(use.agents.leave(claude.id, { projectId: project, actorId: claudeActor.id, revision: 3 }), { status: 409 });
  assert.deepEqual(await state(), before);

  // The revocation fails after the actor was taken out: the actor is back, the token lives.
  await pool.query("CREATE FUNCTION refuse() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected failure'; END $$");
  await pool.query("CREATE TRIGGER refuse_revoke BEFORE DELETE ON agent_tokens FOR EACH ROW EXECUTE FUNCTION refuse()");
  await assert.rejects(use.agents.leave(claude.id, { projectId: project, actorId: claudeActor.id, revision: 3, revoke: true }), /injected failure/);
  assert.deepEqual(await state(), before);
  await pool.query("DROP TRIGGER refuse_revoke ON agent_tokens");
  // The directory cannot be written: the token is not revoked either.
  await pool.query("CREATE TRIGGER refuse_store BEFORE UPDATE ON actor_directories FOR EACH ROW EXECUTE FUNCTION refuse()");
  await assert.rejects(use.agents.leave(claude.id, { projectId: project, actorId: claudeActor.id, revision: 3, revoke: true }), /injected failure/);
  assert.deepEqual(await state(), before);
  await pool.query("DROP TRIGGER refuse_store ON actor_directories");

  // Done: the actor goes, the token and the notifier are revoked, a default pointing at it is cleared, and the revision rises by one.
  const done = await use.agents.leave(claude.id, { projectId: project, actorId: claudeActor.id, revision: 3, revoke: true });
  assert.equal(done.name, "Claude");
  assert.deepEqual(await state(), { revision: 4, actors: 2, tokens: 1, notifiers: 0 });
  assert.equal((await use.agents.list())[0].name, "GPT");
  // Repeating it changes nothing more.
  await assert.rejects(use.agents.leave(claude.id, { projectId: project, actorId: claudeActor.id, revision: 4 }), { status: 404 });
  assert.equal((await state()).revision, 4);
}));

test("an agent in two projects leaves one and keeps its token, its login and its notifier; only the last one revokes", needsDatabase, () => withDatabase(async (pool) => {
  await migrate(pool);
  const use = createUseCases(pool, fakeTaiga().source);
  const directory = JSON.stringify({ actors: [], defaults: { story: null, task: null, issue: null, epic: null }, executionDefaults: { Implementation: null, Investigation: null, Documentation: null, Operation: null } });
  const born = async (name: string) => {
    const id = (await pool.query("INSERT INTO projects (name, idempotency_key) VALUES ($1, $1) RETURNING id", [name])).rows[0].id as string;
    await pool.query("INSERT INTO actor_directories (project_id, directory) VALUES ($1, $2)", [id, directory]);
    return id;
  };
  const [first, second] = [await born("Atlas"), await born("Borealis")];
  const agent = await use.agents.create({ name: "OpenCode", join: { projectId: first, revision: 1 } });
  assert.deepEqual(agent.projects, [first]);
  await use.agents.createNotifier(agent.id);
  const there = await use.actors.get(second);
  await use.actors.save(second, { ...there, revision: undefined, actors: [{ id: "0192f1a0-0000-7000-8000-0000000000dd", name: "OpenCode", kind: "agent", account: "opencode", permissions: ["read"] }] }, 1, "UI");
  assert.deepEqual((await use.agents.list())[0].projects?.sort(), [first, second].sort());

  const out = async (projectId: string, revoke?: boolean) => {
    const { actors, revision } = await use.actors.get(projectId);
    return use.agents.leave(agent.id, { projectId, actorId: actors[0].id, revision, revoke });
  };
  // Saying "revoke" when another project still has it revokes nothing.
  assert.deepEqual((await out(first, true)).projects, [second]);
  assert.ok(await use.agents.holder(agent.token));
  assert.equal((await pool.query("SELECT 1 FROM notifier_tokens")).rowCount, 1);
  await assert.rejects(out(second), { status: 409 });
  assert.deepEqual((await out(second, true)).projects, []);
  assert.equal(await use.agents.holder(agent.token), undefined);
  assert.equal((await pool.query("SELECT 1 FROM notifier_tokens")).rowCount, 0);
}));

test("POST /agents takes exactly the contract of a new agent: the password is optional, and when sent it must be valid and accepted", needsDatabase, () => withDatabase(async (pool, db) => {
  process.env.NOMOS_SECRET_KEY = Buffer.alloc(32, 1).toString("base64");
  await migrate(pool);
  const base = fakeTaiga().source;
  const source = { ...base, check: async (login: { password: string }) => { if (login.password !== "right") throw Object.assign(new Error("no"), { status: 401 }); } };
  const use = createUseCases(pool, source);
  await use.system.connect({ url: "https://taiga.example.com", username: "helper", password: "right" });
  const { rows } = await pool.query("INSERT INTO projects (name, idempotency_key) VALUES ('Atlas', 'k') RETURNING id");
  const project = rows[0].id as string;
  await pool.query("INSERT INTO actor_directories (project_id, directory) VALUES ($1, $2)", [project, JSON.stringify({ actors: [], defaults: { story: null, task: null, issue: null, epic: null }, executionDefaults: { Implementation: null, Investigation: null, Documentation: null, Operation: null } })]);
  const server = await startNomosHttpServer(parseNomosHttpConfig({ NOMOS_HTTP_PORT: "0", DATABASE_URL: db.url }), (caller) => createNomosServer([], use, caller), undefined, use);
  try {
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const post = (body: unknown) => fetch(`${origin}/api/v1/agents`, { method: "POST", headers: { "content-type": "application/json", origin }, body: JSON.stringify(body) });
    const count = async () => (await pool.query("SELECT count(*)::int AS n FROM agent_tokens")).rows[0].n as number;
    // A bad password never creates anything.
    for (const [body, status] of [[{ name: "Claude", password: "" }, 422], [{ name: "Claude", password: 123 }, 422], [{ name: "Claude", password: "wrong" }, 422]] as const) {
      assert.equal((await post(body)).status, status, JSON.stringify(body));
      assert.equal(await count(), 0);
    }
    // A stale revision after the agent was inserted leaves nothing.
    assert.equal((await post({ name: "Claude", join: { projectId: project, revision: 9 } })).status, 412);
    assert.equal(await count(), 0);
    // Without a password the agent and its token are created, with no login.
    const bare = await post({ name: "Claude" });
    assert.equal(bare.status, 201);
    const made = await bare.json() as { token: string; account: string | null };
    assert.equal(made.account, null);
    assert.ok(made.token);
    // With the right password the login is saved with it.
    const full = await post({ name: "GPT", password: "right" });
    assert.equal(full.status, 201);
    assert.equal(((await full.json()) as { account: string }).account, "GPT");
    assert.equal(await count(), 2);
  } finally { server.close(); }
}));
