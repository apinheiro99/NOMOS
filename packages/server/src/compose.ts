import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type pg from "pg";
import { createAgentLogins } from "./agents/logins.js";
import { createConnectorSettings, sealConnectorLogins } from "./connectors/settings.js";
import { createTaigaConnector } from "./connectors/taiga/connector.js";
import { taigaProjectSource } from "./connectors/taiga/projects.js";
import { Problem } from "./problem.js";
import { refusingClient, taigaSession } from "./connectors/taiga/session.js";
import { migrate } from "./db/migrate.js";
import { createPool } from "./db/project-lock.js";
import { createNomosServer } from "./server.js";
import { createUseCases, type UseCases } from "./use-cases.js";

export type Nomos = { mcpServer: (caller?: string, agent?: string) => Promise<McpServer>; pool?: pg.Pool; useCases?: UseCases };

/** NOMOS with everything wired, the same over HTTP and stdio. The login of the Connector lives in the database, so without one there is no Connector. */
export async function composeNomos(databaseUrl: string | undefined): Promise<Nomos> {
  if (!databaseUrl) return { mcpServer: async () => createNomosServer() };
  const pool = createPool(databaseUrl);
  await migrate(pool);
  await sealConnectorLogins(pool);
  const settings = createConnectorSettings(pool, "taiga");
  const logins = createAgentLogins(pool);
  const taiga = taigaSession(settings, logins);
  const useCases = createUseCases(pool, taigaProjectSource(taiga), settings, logins);
  await useCases.templates.get(); // the database is born with the template
  // Erases what was deleted longer ago than the retention days.
  await useCases.retention.purge();
  setInterval(() => void useCases.retention.purge().catch((e: Error) => process.stderr.write(`nomos retention: ${e.message}\n`)), 3_600_000).unref();
  await useCases.workflows.addStoryFlows((id) => useCases.projects.liveStoryStatuses(id));
  // Without a login there is nothing to offer: the Taiga tools appear once it is connected.
  // The Taiga tools act with the login of the caller. When a saved login cannot be used they refuse, and the rest of NOMOS still answers.
  const clientOf = (agent?: string) => taiga(agent).catch((error) => { if (error instanceof Problem) return refusingClient(error); throw error; });
  const connected = () => settings.read().then(Boolean, (error) => { if (error instanceof Problem) return true; throw error; });
  const mcpServer = async (caller?: string, agent?: string) => createNomosServer((await connected()) ? [createTaigaConnector(await clientOf(agent), await useCases.templates.cardContracts())] : [], useCases, caller, agent);
  return { mcpServer, pool, useCases };
}
