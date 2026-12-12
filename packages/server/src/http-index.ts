#!/usr/bin/env node
import { TaigaClient } from "./connectors/taiga/client.js";
import { createTaigaConnector } from "./connectors/taiga/connector.js";
import { taigaProjectSource } from "./connectors/taiga/projects.js";
import { migrate } from "./db/migrate.js";
import { createPool } from "./db/project-lock.js";
import { mcpEnabled, parseNomosHttpConfig, startNomosHttpServer } from "./http.js";
import { createProjects } from "./projects/projects.js";
import { createNomosServer } from "./server.js";

async function main() {
  const config = parseNomosHttpConfig();
  const pool = config.databaseUrl ? createPool(config.databaseUrl) : undefined;
  if (pool) await migrate(pool);
  // Created on first use: the server also starts without Taiga credentials.
  let client: TaigaClient | undefined;
  const taiga = () => (client ??= new TaigaClient());
  const projects = pool && createProjects(pool, taigaProjectSource(taiga));
  await startNomosHttpServer(config, () => createNomosServer([createTaigaConnector(taiga())], projects), pool && (() => pool.query("SELECT 1")), projects);
  const base = `http://${config.host}:${config.port}`;
  console.error(`NOMOS ${config.build.build} listening on ${base}`);
  console.error(mcpEnabled(config) ? `NOMOS MCP at ${base}${config.path}` : "NOMOS MCP is off: set NOMOS_MCP_TOKEN to serve it on a non-loopback address");
}

main().catch((error: unknown) => {
  console.error(`NOMOS HTTP fatal error: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
