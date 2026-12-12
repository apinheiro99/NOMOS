#!/usr/bin/env node
import { createConnectorSettings } from "./connectors/settings.js";
import { createTaigaConnector } from "./connectors/taiga/connector.js";
import { taigaProjectSource } from "./connectors/taiga/projects.js";
import { taigaSession } from "./connectors/taiga/session.js";
import { migrate } from "./db/migrate.js";
import { createPool } from "./db/project-lock.js";
import { mcpEnabled, parseNomosHttpConfig, startNomosHttpServer } from "./http.js";
import { createNomosServer } from "./server.js";
import { createUseCases } from "./use-cases.js";

async function main() {
  const config = parseNomosHttpConfig();
  const pool = config.databaseUrl ? createPool(config.databaseUrl) : undefined;
  if (pool) await migrate(pool);
  const { TAIGA_URL: url, TAIGA_USERNAME: username, TAIGA_PASSWORD: password } = process.env;
  const settings = createConnectorSettings(pool, "taiga", url && username && password ? { url, username, password } : null);
  const taiga = taigaSession(settings);
  const useCases = pool && createUseCases(pool, taigaProjectSource(taiga), settings);
  // Without a login there is nothing to offer: the Taiga tools appear once it is connected.
  const mcpServer = async () => createNomosServer((await settings.read()) ? [createTaigaConnector(await taiga())] : [], useCases);
  await startNomosHttpServer(config, mcpServer, pool && (() => pool.query("SELECT 1")), useCases);
  const base = `http://${config.host}:${config.port}`;
  console.error(`NOMOS ${config.build.build} listening on ${base}`);
  console.error(mcpEnabled(config) ? `NOMOS MCP at ${base}${config.path}` : "NOMOS MCP is off: set NOMOS_MCP_TOKEN to serve it on a non-loopback address");
}

main().catch((error: unknown) => {
  console.error(`NOMOS HTTP fatal error: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
