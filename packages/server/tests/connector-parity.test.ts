import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createNomosServer } from "../dist/server.js";
import { createTaigaConnector } from "../dist/connectors/taiga/connector.js";

// Every public tool of the legacy Taiga MCP is either still registered or has a disposition in the fixture.
// The fixture is names only, produced by extraction from the legacy source (commit in `source`).
const fixture = JSON.parse(readFileSync(new URL("./fixtures/connector-parity.json", import.meta.url), "utf8"));

async function currentTools() {
  const noop = async () => ({});
  const server = createNomosServer([createTaigaConnector({ get: noop, post: noop, patch: noop, delete: noop } as never)], { admit: noop } as never);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "parity", version: "1" });
  await Promise.all([server.connect(a), client.connect(b)]);
  const { tools } = await client.listTools();
  await client.close();
  return new Set(tools.map((t) => t.name));
}

const accounted = (): Map<string, { kind: string; card?: number; to?: string }> => {
  const out = new Map();
  for (const d of fixture.dispositions) {
    assert.ok(d.reason, "a disposition needs a reason");
    if (d.kind === "deferred") assert.ok(Number.isInteger(d.card), "a deferred disposition names its card");
    for (const [name, to] of Object.entries<string>(d.to ?? {})) out.set(name, { kind: d.kind, to });
    for (const name of d.tools ?? []) out.set(name, { kind: d.kind, card: d.card });
  }
  return out;
};

test("every legacy tool exists or has a disposition", async () => {
  const current = await currentTools();
  const dispositions = accounted();
  const unexplained = fixture.legacyTools.filter((n: string) => !current.has(n) && !dispositions.has(n));
  assert.deepEqual(unexplained, [], "legacy tools with no disposition");
});

test("a disposition never names a tool that exists again, or one that is not legacy", async () => {
  const current = await currentTools();
  const legacy = new Set<string>(fixture.legacyTools);
  for (const name of accounted().keys()) {
    assert.ok(legacy.has(name), `${name} is not a legacy tool`);
    assert.ok(!current.has(name), `${name} exists again: remove its disposition`);
  }
});

test("rename targets exist", async () => {
  const current = await currentTools();
  for (const [name, d] of accounted()) if (d.to) assert.ok(current.has(d.to), `${name} -> ${d.to} does not exist`);
});
