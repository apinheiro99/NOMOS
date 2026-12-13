import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { DEFAULT_TEMPLATE, type ArtifactInput } from "@nomos/shared";
import { composeNomos } from "../dist/compose.js";
import { createAgentLogins } from "../dist/agents/logins.js";
import { createConnectorSettings } from "../dist/connectors/settings.js";
import { taigaProjectSource } from "../dist/connectors/taiga/projects.js";
import { taigaSession } from "../dist/connectors/taiga/session.js";
import { migrate } from "../dist/db/migrate.js";
import { parseNomosHttpConfig, startNomosHttpServer } from "../dist/http.js";
import { seal, unseal } from "../dist/secrets.js";
import { createUseCases } from "../dist/use-cases.js";
import { needsDatabase, withDatabase } from "./support/pg.ts";
import { memoryTaiga } from "./support/taiga.ts";

const KEY = Buffer.alloc(32, 1).toString("base64");
const otherKey = Buffer.alloc(32, 2).toString("base64");
const withKey = <T>(key: string | undefined, work: () => T): T => {
  const before = process.env.NOMOS_SECRET_KEY;
  if (key === undefined) delete process.env.NOMOS_SECRET_KEY; else process.env.NOMOS_SECRET_KEY = key;
  try { return work(); } finally { if (before === undefined) delete process.env.NOMOS_SECRET_KEY; else process.env.NOMOS_SECRET_KEY = before; }
};

test("a secret opens only for its owner, with its key, and a bad key is reported without being printed", () => {
  const sealed = withKey(KEY, () => seal("hunter2", "agent-1"));
  assert.ok(!sealed.includes("hunter2"));
  assert.equal(withKey(KEY, () => unseal(sealed, "agent-1")), "hunter2");
  assert.notDeepEqual(withKey(KEY, () => seal("hunter2", "agent-1")), sealed);
  const tampered = Buffer.from(sealed);
  tampered[tampered.length - 1] ^= 1;
  for (const [key, value, owner] of [[KEY, tampered, "agent-1"], [KEY, sealed, "agent-2"], [otherKey, sealed, "agent-1"]] as const)
    assert.throws(() => withKey(key, () => unseal(value, owner)), { code: "secret-unreadable", message: /Type the login again/ });
  assert.throws(() => withKey(undefined, () => seal("x", "a")), { code: "secret-key-missing" });
  assert.throws(() => withKey("not-a-key-at-all", () => seal("x", "a")), (e: Error & { code: string }) => e.code === "secret-key-invalid" && !e.message.includes("not-a-key-at-all"));
});

/** A Taiga with three accounts, that records who logged in and who wrote. */
async function startTaiga(tasks: () => unknown[]) {
  const passwords: Record<string, string> = { helper: "connectorpass", claude: "agentpass" };
  const seen = { auths: [] as string[], patches: [] as { user: string; body: Record<string, unknown> }[] };
  const http = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const json = (status: number, value: unknown) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value));
    const url = new URL(req.url!, "http://x");
    const user = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1] ?? "";
    if (url.pathname === "/api/v1/auth") {
      const { username, password } = JSON.parse(body);
      if (passwords[username] !== password) return json(401, { detail: "no" });
      seen.auths.push(username);
      return json(200, { auth_token: username, refresh: "r" });
    }
    if (url.pathname === "/api/v1/users/me") return json(200, { id: 7, username: user });
    if (url.pathname === "/api/v1/tasks" && req.method === "GET") return json(200, tasks());
    if (url.pathname === "/api/v1/users") return json(200, ["owner", "helper", "claude"].map((username, id) => ({ id: id + 1, username })));
    if (req.method === "PATCH") { seen.patches.push({ user, body: JSON.parse(body) }); return json(200, { status: JSON.parse(body).status }); }
    return json(200, []);
  });
  await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
  return { seen, passwords, url: `http://127.0.0.1:${(http.address() as AddressInfo).port}`, close: () => { http.close(); http.closeAllConnections(); } };
}

test("an agent login is saved after Taiga accepts it, encrypted for that agent, and never comes back", needsDatabase, () => withDatabase(async (pool) => {
  process.env.NOMOS_SECRET_KEY = KEY;
  await migrate(pool);
  const taiga = await startTaiga(() => []);
  try {
    const checked: string[] = [];
    const source = { ...taigaProjectSource(async () => { throw new Error("unused"); }), check: async (login: { url: string; username: string; password: string }) => { checked.push(`${login.url} ${login.username}`); if (login.password !== "agentpass") throw Object.assign(new Error("no"), { status: 401 }); } };
    const use = createUseCases(pool, source);
    const { id } = await use.agents.create({ name: "Claude" });
    const other = await use.agents.create({ name: "Other" });
    await assert.rejects(use.agents.setLogin(id, { username: "claude", password: "agentpass" }), { code: "connector-not-connected" });
    await use.system.connect({ url: `${taiga.url}/`, username: "helper", password: "agentpass" });
    await assert.rejects(use.agents.setLogin("00000000-0000-7000-8000-000000000000", { username: "claude", password: "agentpass" }), { code: "agent-not-found" });
    for (const bad of [{ username: "claude", password: "wrongpass" }, { username: "", password: "wrongpass" }, { username: "claude" }]) {
      await assert.rejects(use.agents.setLogin(id, bad), (e: Error & { code: string }) => !e.message.includes("wrongpass") && /^(agent-login-refused|invalid-agent-login)$/.test(e.code));
    }
    assert.equal((await use.agents.list()).find((a) => a.id === id)?.account, null);

    const saved = await use.agents.setLogin(id, { username: "claude", password: "agentpass" });
    assert.equal(saved.account, "claude");
    assert.equal(checked.at(-1), `${taiga.url} claude`, "the address is the one of the Connector");
    const { rows } = await pool.query("SELECT secret FROM agent_logins");
    assert.ok(!rows[0].secret.includes("agentpass"));
    assert.ok(!JSON.stringify([await use.agents.list(), saved, (await pool.query("SELECT * FROM audit_events")).rows]).includes("agentpass"));

    // The same bytes under another agent do not open.
    await pool.query("INSERT INTO agent_logins (agent_id, username, secret) VALUES ($1, 'claude', $2)", [other.id, rows[0].secret]);
    await assert.rejects(createAgentLogins(pool).read(other.id), { code: "secret-unreadable", message: /Connector login of Other.*does not fall back/ });
    assert.equal((await createAgentLogins(pool).read(id))?.password, "agentpass");

    assert.equal((await use.agents.removeLogin(id)).account, null);
    assert.equal(await createAgentLogins(pool).read(id), null);
    await use.agents.revoke(other.id);
    assert.equal((await pool.query("SELECT 1 FROM agent_logins")).rowCount, 0);
  } finally {
    taiga.close();
  }
}));

test("the session shares the Connector client, replaces a client when its login changes, and says why a login fails", needsDatabase, () => withDatabase(async (pool) => {
  process.env.NOMOS_SECRET_KEY = KEY;
  await migrate(pool);
  const taiga = await startTaiga(() => []);
  try {
    const settings = createConnectorSettings(pool, "taiga");
    const logins = createAgentLogins(pool);
    const use = createUseCases(pool, taigaProjectSource(async () => { throw new Error("unused"); }), settings, logins);
    const { id } = await use.agents.create({ name: "Claude" });
    const loose = (await use.agents.create({ name: "Loose" })).id;
    await settings.save({ url: taiga.url, username: "helper", password: "connectorpass" });
    const session = taigaSession(settings, logins);

    const connector = await session();
    assert.equal(await session(loose), connector, "an agent without a login uses the client of the Connector");
    assert.equal(await session(loose), connector);
    await connector.authenticatedUsername();
    assert.deepEqual(taiga.seen.auths, ["helper"], "one Taiga session, not one per request");

    await logins.save(id, "claude", seal("agentpass", id));
    const own = await session(id, true);
    assert.notEqual(own, connector);
    assert.equal(await session(id), own);
    assert.equal(await own.authenticatedUsername(), "claude");
    await logins.save(id, "claude", seal("changed-pw", id));
    assert.notEqual(await session(id), own, "a changed login replaces the client");
    await assert.rejects(session(id, true), { code: "agent-login-failed", message: /not accepted|did not accept the login saved for Claude.*Nothing was written/ });
    await logins.remove(id);
    assert.equal(await session(id), connector, "without its login it is the Connector again");

    await logins.save(id, "claude", seal("agentpass", id));
    taiga.close();
    await assert.rejects(session(id, true), { code: "agent-login-unchecked", message: /did not answer while checking the login saved for Claude.*Nothing was written/ });
  } finally {
    taiga.close();
  }
}));

const fill = (id: string): ArtifactInput => ({ model: "claude-test", effort: "High", sections: Object.fromEntries(DEFAULT_TEMPLATE.artifacts.find((a) => a.id === id)!.sections.map((s) => [s, `text of ${s}`])) });

test("over MCP an agent writes in Taiga with its own login, and a login that cannot be opened refuses without falling back or breaking the rest", needsDatabase, () => withDatabase(async (pool, db) => {
  process.env.NOMOS_SECRET_KEY = KEY;
  await migrate(pool);
  // The project is born in a Taiga that remembers; afterwards NOMOS reaches a Taiga over HTTP that shows the same Tasks.
  const { tables, client: memory } = memoryTaiga();
  const born = createUseCases(pool, taigaProjectSource(async () => memory));
  const { id: projectId } = await born.projects.create({ name: "Shop", start: "template" }, "k", "test");
  await born.activations.activate(projectId, 1, 1, "a", "test");
  const todo = tables["task-statuses"].find((s) => s.name === "To Do")!.id;
  const tasks = [1, 2, 3].map((ref) => ({ id: ref + 1000, ref, version: 1, project: tables.projects[0].id, subject: `Task ${ref}`, status: todo, assigned_to_extra_info: { username: "owner" } }));
  const taiga = await startTaiga(() => tasks);
  const { mcpServer, useCases, pool: composed } = await composeNomos(db.url);
  const http = await startNomosHttpServer(parseNomosHttpConfig({ NOMOS_HTTP_PORT: "0", DATABASE_URL: db.url }), mcpServer, undefined, useCases);
  const connect = async (token: string) => {
    const client = new Client({ name: "test", version: "1" });
    await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${(http.address() as AddressInfo).port}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
    return async (name: string, args: Record<string, unknown> = {}) => {
      const answer = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: { text: string }[] };
      return { isError: answer.isError, text: answer.content[0].text };
    };
  };
  try {
    await useCases!.system.connect({ url: taiga.url, username: "helper", password: "connectorpass" });
    const { token, id } = await useCases!.agents.create({ name: "Claude" });
    await useCases!.agents.setLogin(id, { username: "claude", password: "agentpass" });
    const move = (call: Awaited<ReturnType<typeof connect>>, item: number, key: string) => call("nomos_execute_transition", { project_id: projectId, item, to: "In Progress", idempotency_key: key, artifact: fill("implementation-blueprint") });

    const call = await connect(token);
    assert.equal(JSON.parse((await move(call, 1, "m1")).text).decision, "ALLOW");
    assert.equal(taiga.seen.patches.at(-1)?.user, "claude", "Taiga records the move in the name of the agent");
    // Reading the transitions needs no actor with an own token; another name is refused like in the other tools.
    assert.equal((await call("nomos_get_transitions", { project_id: projectId, item: 2 })).isError, undefined);
    const other = await call("nomos_get_transitions", { project_id: projectId, item: 2, actor: "Somebody Else" });
    assert.ok(other.isError, other.text);

    // Without a login of its own the agent acts as the account of the Connector.
    await useCases!.agents.removeLogin(id);
    assert.equal(JSON.parse((await move(await connect(token), 2, "m2")).text).decision, "ALLOW");
    assert.equal(taiga.seen.patches.at(-1)?.user, "helper");
    await useCases!.agents.setLogin(id, { username: "claude", password: "agentpass" });

    // A key that does not open the saved login.
    process.env.NOMOS_SECRET_KEY = otherKey;
    const broken = await connect(token);
    assert.equal((await broken("nomos_list_projects")).isError, undefined);
    assert.ok((await broken("taiga_tasks_list", { project: tables.projects[0].id })).isError);
    assert.equal((await useCases!.system.status()).connector.status, "down");
    // The login of the Connector is typed again with the new key: now only the one of the agent does not open.
    await useCases!.system.connect({ url: taiga.url, username: "helper", password: "connectorpass" });
    const direct = await broken("taiga_tasks_list", { project: tables.projects[0].id });
    assert.ok(direct.isError && /Connector login of Claude/.test(direct.text) && /does not fall back/.test(direct.text), direct.text);
    const before = taiga.seen.patches.length;
    const refused = await move(broken, 3, "m3");
    const answer = JSON.parse(refused.text);
    assert.equal(answer.decision, "DENY");
    assert.match(answer.reason, /Connector login of Claude/);
    assert.equal(taiga.seen.patches.length, before, "nothing was written, with no login at all");
    assert.deepEqual((await pool.query("SELECT status FROM transition_executions WHERE idempotency_key = 'm3'")).rows, [{ status: "FAILED" }]);
  } finally {
    http.close();
    http.closeAllConnections();
    await composed?.end();
    taiga.close();
  }
}));
