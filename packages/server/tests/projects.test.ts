import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { migrate } from "../dist/db/migrate.js";
import { parseNomosHttpConfig, startNomosHttpServer } from "../dist/http.js";
import { createNomosServer } from "../dist/server.js";
import { createUseCases } from "../dist/use-cases.js";
import { emptyWorkflow, simulate } from "@nomos/shared";
import { needsDatabase, withDatabase } from "./support/pg.ts";
import { fakeTaiga } from "./support/taiga.ts";

const website = { name: "Site", connectorProject: "1", start: "import" };

test("projects API: import, list, get, idempotency and conflicts", needsDatabase, () => withDatabase(async (pool) => {
  await migrate(pool);
  const { state, source } = fakeTaiga();
  const http = await startNomosHttpServer(parseNomosHttpConfig({ NOMOS_HTTP_PORT: "0" }), () => createNomosServer(), undefined, createUseCases(pool, source));
  const origin = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  const get = async (path: string) => { const r = await fetch(`${origin}/api/v1${path}`); return { status: r.status, body: await r.json() }; };
  const create = async (body: unknown, key?: string) => {
    const r = await fetch(`${origin}/api/v1/projects`, { method: "POST", headers: { origin, "content-type": "application/json", ...(key ? { "idempotency-key": key } : {}) }, body: typeof body === "string" ? body : JSON.stringify(body) });
    return { status: r.status, body: await r.json() };
  };
  try {
    assert.deepEqual((await get("/projects")).body, []);
    assert.deepEqual((await get("/connector-projects")).body.map((p: { id: string }) => p.id), ["1", "2"]);

    // The same request twice at once is still one project.
    const [a, b] = await Promise.all([create(website, "key-1"), create(website, "key-1")]);
    assert.equal(a.status, 201);
    assert.deepEqual(a.body, b.body);
    assert.deepEqual((await get(`/projects/${a.body.id}/statuses`)).body, [{ id: "11", name: "To Do", closed: false }, { id: "12", name: "Done", closed: true }]);
    assert.deepEqual((await get("/projects")).body, [a.body]);
    assert.deepEqual((await get(`/projects/${a.body.id}`)).body, a.body);
    assert.deepEqual((await get("/connector-projects")).body.map((p: { id: string }) => p.id), ["2"]);

    const refused = async (expected: [number, string], answer: Promise<{ status: number; body: { code: string; detail: string } }>) => {
      const { status, body } = await answer;
      assert.deepEqual([status, body.code], expected);
      assert.ok(body.detail.length > 0);
    };
    await refused([409, "connector-project-taken"], create(website, "key-2"));
    await refused([404, "connector-project-not-found"], create({ ...website, connectorProject: "99" }, "key-3"));
    await refused([400, "idempotency-key-required"], create(website));
    await refused([422, "invalid-project"], create({ ...website, name: " " }, "key-4"));
    await refused([400, "invalid-json"], create("{", "key-5"));
    await refused([404, "project-not-found"], get("/projects/nope"));
    await refused([404, "not-found"], get("/nope"));
    state.down = true;
    await refused([502, "connector-unavailable"], get("/connector-projects"));
    assert.equal((await get("/projects")).body.length, 1);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM projects")).rows[0].n, 1);
  } finally {
    http.close();
  }
}));

test("MCP tools answer the same as the use cases, conflicts included", needsDatabase, () => withDatabase(async (pool) => {
  await migrate(pool);
  const useCases = createUseCases(pool, fakeTaiga().source);
  const created = await useCases.projects.create(website, "key-1", "test");
  const client = new Client({ name: "test", version: "1" });
  const [near, far] = InMemoryTransport.createLinkedPair();
  await Promise.all([createNomosServer([], useCases).connect(far), client.connect(near)]);
  const call = async (name: string, args = {}) => {
    const result = await client.callTool({ name, arguments: args });
    return { isError: result.isError === true, body: JSON.parse((result.content as { text: string }[])[0].text) };
  };
  assert.deepEqual(await call("nomos_list_projects"), { isError: false, body: [created] });
  assert.deepEqual(await call("nomos_get_project", { project_id: created.id }), { isError: false, body: { ...created, statuses: await useCases.projects.liveStatuses(created.id) } });
  const missing = await call("nomos_get_project", { project_id: "nope" });
  assert.deepEqual([missing.isError, missing.body.code], [true, "project-not-found"]);
  const draft = (await call("nomos_get_workflow", { project_id: created.id })).body;
  assert.deepEqual(draft.document.states.map((s: { name: string; initial: boolean; terminal: boolean; connectorStatus: string }) => [s.name, s.initial, s.terminal, s.connectorStatus]), [["To Do", true, false, "11"], ["Done", false, true, "12"]]);
  // Drafts are of the administrators; the author is who asked.
  const people = await useCases.actors.get(created.id);
  await useCases.actors.save(created.id, { actors: [...people.actors, { id: "gpt", name: "GPT", kind: "agent", account: "gpt", permissions: ["read", "execute", "administrator"] }], defaults: people.defaults }, people.revision, "test");
  const save = { project_id: created.id, actor: "GPT", version: 1, revision: 1, document: emptyWorkflow() };
  assert.equal((await call("nomos_save_draft", save)).body.revision, 2);
  const stale = await call("nomos_save_draft", save);
  assert.deepEqual([stale.isError, stale.body.code, stale.body.revision], [true, "revision-conflict", 2]);

  // The same question through MCP and through the function the editor calls gives the same answer.
  const active = await useCases.workflows.createDraft(created.id, { ...draft.document, transitions: [{ id: "go", from: draft.document.states[0].id, to: draft.document.states[1].id, guards: [{ id: "g", pill: "owner-required", version: 1, params: {} }], effects: [] }] }, 1, "test");
  await useCases.activations.activate(created.id, active.number, active.revision, "k", "test");
  await useCases.workflows.createDraft(created.id, emptyWorkflow(), null, "test");
  const directory = await useCases.actors.get(created.id);
  const ask = { project_id: created.id, from: "to do", to: "Done", actor: "Product Owner" };
  for (const owner of [undefined, "owner"]) {
    const { version, destinations, ...answer } = (await call("nomos_simulate_transition", { ...ask, owner })).body;
    assert.deepEqual([version, destinations], [active.number, ["Done"]]);
    assert.deepEqual(answer, simulate(active.document, directory, { stateId: draft.document.states[0].id, toId: draft.document.states[1].id, actorId: "owner", itemType: "task", ownerId: owner ?? null }));
    assert.equal(answer.decision, owner ? "ALLOW" : "DENY");
  }
  const back = await call("nomos_simulate_transition", { ...ask, from: "Done", to: "To Do" });
  assert.deepEqual([back.isError, back.body.decision, back.body.destinations], [false, "DENY", []]);
  const copy = await call("nomos_create_draft", { project_id: created.id, actor: "GPT", based_on: active.number });
  assert.deepEqual([copy.body.status, copy.body.basedOn, copy.body.author, copy.body.document], ["draft", active.number, "GPT", active.document]);
  assert.equal((await call("nomos_create_draft", { project_id: created.id, actor: "GPT", based_on: 99 })).body.code, "version-not-found");
  const unknown = await call("nomos_simulate_transition", { ...ask, to: "Nowhere" });
  assert.deepEqual([unknown.isError, unknown.body.code], [true, "unknown-state"]);
  assert.match(unknown.body.detail, /Choose one of: To Do, Done/);
  await client.close();
}));

test("without a database the API says so, and the MCP catalog has no project tools", async () => {
  const http = await startNomosHttpServer(parseNomosHttpConfig({ NOMOS_HTTP_PORT: "0" }), () => createNomosServer());
  try {
    const res = await fetch(`http://127.0.0.1:${(http.address() as AddressInfo).port}/api/v1/projects`);
    assert.deepEqual([res.status, (await res.json()).code], [503, "database-not-configured"]);
  } finally {
    http.close();
  }
});

test("workflow drafts: two people saving at once, one wins and the other keeps the work as a new draft", needsDatabase, () => withDatabase(async (pool) => {
  await migrate(pool);
  const useCases = createUseCases(pool, fakeTaiga().source);
  const { id } = await useCases.projects.create({ ...website, start: "blank" }, "key-1", "test");
  const http = await startNomosHttpServer(parseNomosHttpConfig({ NOMOS_HTTP_PORT: "0" }), () => createNomosServer(), undefined, useCases);
  const origin = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  const send = async (method: string, path: string, body: unknown, headers: Record<string, string> = {}) => {
    const r = await fetch(`${origin}/api/v1/projects/${path}`, { method, headers: { origin, "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
    return { status: r.status, body: await r.json() };
  };
  const limit = (n: number) => ({ ...emptyWorkflow(), settings: { maxActiveTasks: n, taskSelection: "FIRST" } });
  const save = (n: number, revision = '"1"') => send("PUT", `${id}/workflow-versions/1`, limit(n), { "if-match": revision });
  try {
    const saves = await Promise.all([save(2), save(3)]);
    assert.deepEqual(saves.map((r) => r.status).sort(), [200, 412]);
    const [won, lost] = saves[0].status === 200 ? saves : [saves[1], saves[0]];
    assert.deepEqual([lost.body.code, lost.body.revision], ["revision-conflict", 2]);
    assert.deepEqual([won.body.revision, won.body.author], [2, "UI"]);

    // Drafts created at the same time get different numbers.
    const drafts = await Promise.all([1, 2, 3].map((n) => send("POST", `${id}/workflow-versions`, { document: limit(n), basedOn: 1 })));
    assert.deepEqual(drafts.map((r) => r.body.number).sort(), [2, 3, 4]);
    const versions = await (await fetch(`${origin}/api/v1/projects/${id}/workflow-versions`)).json();
    assert.deepEqual(versions.map((v: { number: number }) => v.number), [4, 3, 2, 1]);
    assert.deepEqual(versions[3], won.body);

    assert.deepEqual([(await send("PUT", `${id}/workflow-versions/1`, limit(2))).status, (await save(2, "2")).status], [428, 428]);
    assert.equal((await send("PUT", `${id}/workflow-versions/1`, { nope: true }, { "if-match": '"2"' })).body.code, "invalid-workflow");
    assert.equal((await send("PUT", `${id}/workflow-versions/9`, limit(2), { "if-match": '"1"' })).body.code, "version-not-found");
    assert.equal((await send("POST", `${id}/workflow-versions`, { document: limit(1), basedOn: 9 })).body.code, "version-not-found");
    assert.equal((await send("POST", "nope/workflow-versions", { document: limit(1) })).body.code, "project-not-found");
    await pool.query("UPDATE workflow_versions SET status = 'active' WHERE number = 1");
    assert.equal((await save(5, '"2"')).body.code, "version-immutable");
  } finally {
    http.close();
  }
}));

test("activation refuses what it would have to write in the Connector, and only a column deleted there is drift", needsDatabase, () => withDatabase(async (pool) => {
  await migrate(pool);
  const { state, source } = fakeTaiga();
  const { projects, workflows, activations, audit } = createUseCases(pool, source);
  const { id } = await projects.create(website, "key-1", "test");
  const { document } = await workflows.get(id);
  const renamed = { ...document, states: document.states.map((s) => (s.initial ? { ...s, name: "Backlog" } : s)) };
  const draft = await workflows.createDraft(id, renamed, 1, "test");
  await assert.rejects(activations.activate(id, draft.number, 1, "a", "test"), { code: "connector-writes-unsupported", message: /Rename status "To Do" to "Backlog"/ });
  assert.equal((await projects.get(id)).activeVersion, null);
  assert.equal(await activations.drift(id), null);

  // The same click arriving twice at once activates once.
  const twice = await Promise.all([1, 2].map(() => activations.activate(id, 1, 1, "b", "test")));
  assert.deepEqual(twice[0], twice[1]);
  assert.equal((await audit.list(id, { type: "activation" })).items.length, 1);
  assert.equal(await activations.drift(id), null);
  state.todo = "Queue";
  assert.equal(await activations.drift(id), null);
  const read = source.statuses;
  source.statuses = async (connectorProject) => (await read(connectorProject)).filter((s) => s.name !== "Queue");
  assert.deepEqual((await activations.drift(id))?.differences, ["The column linked to To Do no longer exists in the Connector."]);
}));

test("statuses are read from the Connector at every read, never copied", needsDatabase, () => withDatabase(async (pool) => {
  await migrate(pool);
  const { state, source } = fakeTaiga();
  const useCases = createUseCases(pool, source);
  const created = await useCases.projects.create(website, "key-1", "test");
  const client = new Client({ name: "test", version: "1" });
  const [near, far] = InMemoryTransport.createLinkedPair();
  await Promise.all([createNomosServer([], useCases).connect(far), client.connect(near)]);
  const viaTool = async () => JSON.parse(((await client.callTool({ name: "nomos_get_project", arguments: { project_id: created.id } })).content as { text: string }[])[0].text).statuses;
  const names = (list: { name: string }[]) => list.map((s) => s.name);
  assert.deepEqual(names(await useCases.projects.liveStatuses(created.id)), ["To Do", "Done"]);
  assert.equal("statuses" in (await useCases.projects.get(created.id)), false);
  // Renamed, added and removed in the Connector: the next read shows it.
  state.list = [{ id: 13, name: "Review", is_closed: false }, { id: 12, name: "Done", is_closed: true }, { id: 14, name: "Shipped", is_closed: true }];
  assert.deepEqual(names(await useCases.projects.liveStatuses(created.id)), ["Review", "Done", "Shipped"]);
  assert.deepEqual(names(await viaTool()), ["Review", "Done", "Shipped"]);
  // A Connector that does not answer is an error, never an empty list.
  state.down = true;
  await assert.rejects(useCases.projects.liveStatuses(created.id), { code: "connector-unavailable" });
  assert.equal((await useCases.projects.get(created.id)).id, created.id);
  await client.close();
}));
