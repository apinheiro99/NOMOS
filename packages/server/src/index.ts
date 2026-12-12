#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createNomosServer } from "./server.js";
import { createTaigaConnector } from "./connectors/taiga/connector.js";

async function main() {
  const server = createNomosServer([createTaigaConnector()]);
  await server.connect(new StdioServerTransport());
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`NOMOS fatal error: ${message}`);
  process.exit(1);
});
