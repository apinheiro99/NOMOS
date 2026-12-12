import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createNomosServer } from "../../dist/server.js";
import type { UseCases } from "../../dist/use-cases.js";

/** Calls the tools of a NOMOS server as an agent does, and returns the parsed answer. */
export async function mcpCaller(use: UseCases, caller?: string) {
  const client = new Client({ name: "test", version: "1" });
  const [near, far] = InMemoryTransport.createLinkedPair();
  await Promise.all([createNomosServer([], use, caller).connect(far), client.connect(near)]);
  return async (name: string, args: Record<string, unknown> = {}) => JSON.parse(((await client.callTool({ name, arguments: args })).content as { text: string }[])[0].text);
}
