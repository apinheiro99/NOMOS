#!/usr/bin/env node
import { composeNomos } from "./compose.js";
import { mcpEnabled, parseNomosHttpConfig, startNomosHttpServer } from "./http.js";

async function main() {
  const config = parseNomosHttpConfig();
  const { mcpServer, pool, useCases } = await composeNomos(config.databaseUrl);
  await startNomosHttpServer(config, mcpServer, pool && (() => pool.query("SELECT 1")), useCases);
  const base = `http://${config.host}:${config.port}`;
  console.error(`NOMOS ${config.build.build} listening on ${base}`);
  console.error(mcpEnabled(config) ? `NOMOS MCP at ${base}${config.path}` : "NOMOS MCP is off: set NOMOS_MCP_TOKEN to serve it on a non-loopback address");
}

main().catch((error: unknown) => {
  console.error(`NOMOS HTTP fatal error: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
