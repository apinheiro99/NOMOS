import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { taigaProjectSource } from "../dist/connectors/taiga/projects.js";
import { migrate } from "../dist/db/migrate.js";
import { parseNomosHttpConfig, startNomosHttpServer } from "../dist/http.js";
import { createProjects } from "../dist/projects/projects.js";
import { createNomosServer } from "../dist/server.js";
import { needsDatabase, withDatabase } from "./support/pg.ts";

const TODO = { id: 11, name: "To Do", is_closed: false };
const DONE = { id: 12, name: "Done", is_closed: true };

/** A Taiga that answers only what the import may read. */
function fakeTaiga() {
  const state = { down: false };
  const read = async (url: string, params?: Record<string, unknown>) => {
    if (state.down) throw new Error("connection refused");
    if (url === "/users/me") return { id: 7 };
    if (url === "/projects" && params?.member === 7) return [{ id: 1, name: "Website" }, { id: 2, name: "Mobile" }];
    if (url === "/task-statuses") return params?.project === 1 ? [TODO, DONE] : [TODO];
    throw new Error(`unexpected read ${url}`);
  };
  return { state, source: taigaProjectSource(() => ({ get: read, getAll: read })) };
}

const website = { name: "Site", connectorProject: "1", start: "import" };

test("projects API: import, list, get, idempotency and conflicts", needsDatabase, () => withDatabase(async (pool) => {
  await migrate(pool);
  const { state, source } = fakeTaiga();
  const http = await startNomosHttpServer(parseNomosHttpConfig({ NOMOS_HTTP_PORT: "0" }), () => createNomosServer(), undefined, createProjects(pool, source));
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
    assert.deepEqual(a.body.statuses, [{ id: "11", name: "To Do", closed: false }, { id: "12", name: "Done", closed: true }]);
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

test("projects MCP tools answer the same as the use cases", needsDatabase, () => withDatabase(async (pool) => {
  await migrate(pool);
  const projects = createProjects(pool, fakeTaiga().source);
  const created = await projects.create(website, "key-1");
  const client = new Client({ name: "test", version: "1" });
  const [near, far] = InMemoryTransport.createLinkedPair();
  await Promise.all([createNomosServer([], projects).connect(far), client.connect(near)]);
  const call = async (name: string, args = {}) => {
    const result = await client.callTool({ name, arguments: args });
    return { isError: result.isError === true, body: JSON.parse((result.content as { text: string }[])[0].text) };
  };
  assert.deepEqual(await call("nomos_list_projects"), { isError: false, body: [created] });
  assert.deepEqual(await call("nomos_get_project", { project_id: created.id }), { isError: false, body: created });
  const missing = await call("nomos_get_project", { project_id: "nope" });
  assert.deepEqual([missing.isError, missing.body.code], [true, "project-not-found"]);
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
