#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { composeNomos } from "./compose.js";

async function main() {
  const { mcpServer } = await composeNomos(process.env.DATABASE_URL);
  await (await mcpServer()).connect(new StdioServerTransport());
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`NOMOS fatal error: ${message}`);
  process.exit(1);
});
