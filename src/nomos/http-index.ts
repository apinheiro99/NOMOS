#!/usr/bin/env node
import { parseNomosHttpConfig, startNomosHttpServer } from "./http.js";

async function main() {
  const config = parseNomosHttpConfig();
  await startNomosHttpServer(config);
  console.error(`NOMOS MCP listening on http://${config.host}:${config.port}${config.path}`);
}

main().catch((error: unknown) => {
  console.error(`NOMOS HTTP fatal error: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
