import assert from "node:assert/strict";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createNomosServer } from "../dist/nomos/server.js";

async function toolsOf(server) {
  const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "nomos-shell-test", version: "1" });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  const result = await client.listTools();
  await client.close();
  return result.tools.map((tool) => tool.name);
}

test("NOMOS shell starts with no legacy workflow or policy tools", async () => {
  assert.deepEqual(await toolsOf(createNomosServer()), ["nomos_info"]);
});

test("NOMOS shell composes connectors without teaching them about governance", async () => {
  const connector = {
    id: "test",
    register(server) {
      server.tool("test_ping", "test connector", {}, async () => ({
        content: [{ type: "text" as const, text: "pong" }],
      }));
    },
  };

  assert.deepEqual((await toolsOf(createNomosServer([connector]))).sort(), ["nomos_info", "test_ping"]);
});
