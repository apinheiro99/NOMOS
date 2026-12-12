#!/usr/bin/env node
import { migrate } from "./db/migrate.js";
import { createPool } from "./db/project-lock.js";
import { mcpEnabled, parseNomosHttpConfig, startNomosHttpServer } from "./http.js";

async function main() {
  const config = parseNomosHttpConfig();
  const pool = config.databaseUrl ? createPool(config.databaseUrl) : undefined;
  if (pool) await migrate(pool);
  await startNomosHttpServer(config, undefined, pool && (() => pool.query("SELECT 1")));
  const base = `http://${config.host}:${config.port}`;
  console.error(`NOMOS ${config.build.build} listening on ${base}`);
  console.error(mcpEnabled(config) ? `NOMOS MCP at ${base}${config.path}` : "NOMOS MCP is off: set NOMOS_MCP_TOKEN to serve it on a non-loopback address");
}

main().catch((error: unknown) => {
  console.error(`NOMOS HTTP fatal error: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
