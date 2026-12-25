import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { ROUTES } from "../dist/api.js";
import { createTaigaConnector } from "../dist/connectors/taiga/connector.js";
import { createNomosServer } from "../dist/server.js";

type Entry = { id: string; source: string; input?: string[]; output?: string; test?: string; route?: string | string[]; tool?: string; disposition: string; access: string; authority?: string; reason?: string };
const root = path.join(import.meta.dirname, "..");
const { capabilities } = JSON.parse(readFileSync(path.join(root, "mcp-capabilities.json"), "utf8")) as { capabilities: Entry[] };
const taiga = createTaigaConnector({} as never);

async function registered() {
  const client = new Client({ name: "test", version: "1" });
  const [near, far] = InMemoryTransport.createLinkedPair();
  await Promise.all([createNomosServer([taiga], {} as never).connect(far), client.connect(near)]);
  const tools: Awaited<ReturnType<Client["listTools"]>>["tools"] = [];
  let cursor: string | undefined;
  do {
    const page = await client.listTools({ cursor });
    tools.push(...page.tools);
    cursor = page.nextCursor;
  } while (cursor);
  return tools;
}

test("the inventory and the registered tools are the same set", async () => {
  // The Connector tools have their own list, which admission already enforces.
  const listed = [...capabilities.flatMap((c) => c.tool ?? []), ...taiga.reads, ...Object.keys(taiga.mutates)];
  assert.deepEqual([...new Set(listed)].length, listed.length, "a tool is listed twice");
  assert.deepEqual(listed.sort(), (await registered()).map((t) => t.name).sort());
});

test("every route of the HTTP API has exactly one disposition", () => {
  const listed = capabilities.flatMap((c) => c.route ?? []);
  for (const route of listed) {
    const [method, url] = route.split(" ");
    const sample = url.replace(/\{[a-z]+\}/g, "1");
    assert.equal(ROUTES.filter(([m, pattern]) => m === method && pattern.test(sample)).length, 1, route);
  }
  for (const [method, pattern] of ROUTES) {
    const covered = listed.filter((route) => route.split(" ")[0] === method && pattern.test(route.split(" ")[1].replace(/\{[a-z]+\}/g, "1")));
    assert.equal(covered.length, 1, `${method} ${pattern.source}`);
  }
});

test("a ready capability names its tool and authority, an excluded one says why and has none", () => {
  for (const c of capabilities) {
    const what = c.tool ?? String(c.route);
    assert.ok(["ready", "excluded"].includes(c.disposition), what);
    assert.ok(["read", "write", "credential"].includes(c.access), what);
    if (c.disposition === "ready") assert.ok(c.tool && c.authority, what);
    else assert.ok(!c.tool && c.reason, what);
    if (c.access === "credential") assert.equal(c.disposition, "excluded", what);
  }
  assert.ok(existsSync(path.join(root, "..", "..", "docs", "mcp-capabilities.md")));
});

test("each capability has an id, its source, and for a tool the contract and the test that are really there", async () => {
  const tools = await registered();
  assert.equal(new Set(capabilities.map((c) => c.id)).size, capabilities.length, "an id is listed twice");
  for (const c of capabilities) {
    const [file, symbol] = c.source.split("#");
    assert.match(readFileSync(path.join(root, file), "utf8"), new RegExp(`\\b${symbol}\\b`), c.id);
    if (!c.tool) continue;
    const schema = tools.find((t) => t.name === c.tool)!.inputSchema;
    assert.deepEqual([...(c.input ?? ["missing"])].sort(), Object.keys(schema.properties ?? {}).sort(), `${c.id}: input`);
    assert.ok(c.output, `${c.id}: output`);
    assert.ok(readFileSync(path.join(root, c.test!), "utf8").includes(c.tool), `${c.id}: test`);
  }
});
