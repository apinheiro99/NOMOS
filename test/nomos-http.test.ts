import assert from "node:assert/strict";
import test, { after } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { parseNomosHttpConfig, startNomosHttpServer } from "../dist/nomos/http.js";
import { createNomosServer } from "../dist/nomos/server.js";
import { createTaigaConnector } from "../dist/nomos/connectors/taiga/connector.js";

test("NOMOS HTTP defaults are loopback + /mcp and external bind needs opt-in", () => {
  assert.deepEqual(parseNomosHttpConfig({}), { host: "127.0.0.1", port: 8787, path: "/mcp", allowNonLoopback: false, allowedOrigins: [] });
  assert.throws(() => parseNomosHttpConfig({ NOMOS_HTTP_HOST: "0.0.0.0" }), /non-loopback/);
  assert.equal(parseNomosHttpConfig({ NOMOS_HTTP_HOST: "0.0.0.0", NOMOS_HTTP_ALLOW_NON_LOOPBACK: "1" }).host, "0.0.0.0");
});

const testFactory = () => createNomosServer([createTaigaConnector({})]);
const http = await startNomosHttpServer({ host: "127.0.0.1", port: 0, path: "/mcp", allowNonLoopback: false, allowedOrigins: [] }, testFactory);
after(() => http.close());
const addr = http.address();
if (!addr || typeof addr === "string") throw new Error("unexpected address");
const base = `http://127.0.0.1:${addr.port}`;

test("NOMOS Streamable HTTP exposes the new 244-tool catalog", async () => {
  const client = new Client({ name: "nomos-http-test", version: "1" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`)));
  const tools = (await client.listTools()).tools;
  assert.equal(tools.length, 244);
  assert.ok(tools.some((tool) => tool.name === "nomos_info"));
  assert.ok(tools.some((tool) => tool.name === "taiga_projects_list"));
  await client.close();
});

test("NOMOS HTTP rejects wrong path/method", async () => {
  assert.equal((await fetch(`${base}/nope`, { method: "POST" })).status, 404);
  assert.equal((await fetch(`${base}/mcp`)).status, 405);
});

test("NOMOS HTTP bearer is optional but enforced when configured", async () => {
  const protectedServer = await startNomosHttpServer({ host: "127.0.0.1", port: 0, path: "/mcp", allowNonLoopback: false, allowedOrigins: [], bearerToken: "placeholder-token" }, testFactory);
  try {
    const a = protectedServer.address(); if (!a || typeof a === "string") throw new Error("unexpected address");
    const url = new URL(`http://127.0.0.1:${a.port}/mcp`);
    const bad = await fetch(url, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "x", version: "1" } } }) });
    assert.equal(bad.status, 401);
    const client = new Client({ name: "nomos-http-auth", version: "1" });
    await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { authorization: "Bearer placeholder-token" } } }));
    assert.equal((await client.listTools()).tools.length, 244);
    await client.close();
  } finally { protectedServer.close(); }
});
