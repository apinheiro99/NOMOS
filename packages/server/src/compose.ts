import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type pg from "pg";
import { createConnectorSettings } from "./connectors/settings.js";
import { createTaigaConnector } from "./connectors/taiga/connector.js";
import { taigaProjectSource } from "./connectors/taiga/projects.js";
import { taigaSession } from "./connectors/taiga/session.js";
import { migrate } from "./db/migrate.js";
import { createPool } from "./db/project-lock.js";
import { createNomosServer } from "./server.js";
import { createUseCases, type UseCases } from "./use-cases.js";

export type Nomos = { mcpServer: (caller?: string) => Promise<McpServer>; pool?: pg.Pool; useCases?: UseCases };

/** NOMOS with everything wired, the same over HTTP and stdio. The login of the Connector lives in the database, so without one there is no Connector. */
export async function composeNomos(databaseUrl: string | undefined): Promise<Nomos> {
  if (!databaseUrl) return { mcpServer: async () => createNomosServer() };
  const pool = createPool(databaseUrl);
  await migrate(pool);
  const settings = createConnectorSettings(pool, "taiga");
  const taiga = taigaSession(settings);
  const useCases = createUseCases(pool, taigaProjectSource(taiga), settings);
  await useCases.templates.get(); // the database is born with the template
  // Without a login there is nothing to offer: the Taiga tools appear once it is connected.
  const mcpServer = async (caller?: string) => createNomosServer((await settings.read()) ? [createTaigaConnector(await taiga())] : [], useCases, caller);
  return { mcpServer, pool, useCases };
}
