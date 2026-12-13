import assert from "node:assert/strict";
import test, { after } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { parseNomosHttpConfig, startNomosHttpServer } from "../dist/http.js";
import { createNomosServer } from "../dist/server.js";
import { createTaigaConnector } from "../dist/connectors/taiga/connector.js";

test("NOMOS HTTP defaults are loopback + /mcp and external bind needs opt-in", () => {
  const { host, port, path } = parseNomosHttpConfig({});
  assert.deepEqual({ host, port, path }, { host: "127.0.0.1", port: 8800, path: "/mcp" });
  assert.throws(() => parseNomosHttpConfig({ NOMOS_HTTP_HOST: "0.0.0.0" }), /non-loopback/);
  assert.equal(parseNomosHttpConfig({ NOMOS_HTTP_HOST: "0.0.0.0", NOMOS_HTTP_ALLOW_NON_LOOPBACK: "1" }).host, "0.0.0.0");
});

const testFactory = () => createNomosServer([createTaigaConnector({})]);
const http = await startNomosHttpServer(parseNomosHttpConfig({ NOMOS_HTTP_PORT: "0" }), testFactory);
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

test("NOMOS HTTP without a database has no agent tokens: a bearer is refused, anonymous preview works on loopback", async () => {
  const server = await startNomosHttpServer(parseNomosHttpConfig({ NOMOS_HTTP_PORT: "0" }), testFactory);
  try {
    const a = server.address(); if (!a || typeof a === "string") throw new Error("unexpected address");
    const url = new URL(`http://127.0.0.1:${a.port}/mcp`);
    const init = { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "x", version: "1" } } }) };
    const headers = { "content-type": "application/json", accept: "application/json, text/event-stream" };
    assert.equal((await fetch(url, { ...init, headers: { ...headers, authorization: "Bearer plainword" } })).status, 401);
    assert.equal((await fetch(url, { ...init, headers })).status, 200);
  } finally { server.close(); }
});
