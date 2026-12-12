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
  const servers = await Promise.all([start({ NOMOS_MCP_TOKEN: "placeholder-token" }), start({})]);
  const status = async (server: number, authorization?: string) => (await fetch(`http://127.0.0.1:${(servers[server].address() as AddressInfo).port}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...(authorization ? { authorization } : {}) },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "x", version: "1" } } }),
  })).status;
  try {
    const { id, token } = await use.agents.create({ name: "Claude" });
    for (const server of [0, 1]) {
      for (const bad of [undefined, "Bearer nope", "Bearer ", token]) assert.equal(await status(server, bad), 401, String(bad === token ? "no scheme" : bad));
      assert.equal(await status(server, `Bearer ${token}`), 200);
    }
    assert.equal(await status(0, "Bearer placeholder-token"), 200);
    assert.equal(await status(1, "Bearer placeholder-token"), 401);
    assert.deepEqual(callers, ["Claude", "Claude", undefined]);

    const { rows } = await pool.query("SELECT agent_tokens::text AS row, digest FROM agent_tokens");
    assert.ok(!rows[0].row.includes(token) && !rows[0].digest.includes(token));
    assert.ok(!JSON.stringify(await use.agents.list()).includes(token));

    await use.agents.revoke(id);
    assert.equal(await status(0, `Bearer ${token}`), 401);
  } finally {
    for (const server of servers) { server.close(); server.closeAllConnections(); }
  }
}));
