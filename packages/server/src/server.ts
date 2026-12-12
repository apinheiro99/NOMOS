import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { NomosConnector } from "./connectors/connector.js";
import type { Projects } from "./projects/projects.js";
import { registerProjectsTools } from "./projects/tools.js";

export function createNomosServer(connectors: readonly NomosConnector[] = [], projects?: Projects): McpServer {
  const server = new McpServer({
    name: "nomos",
    version: "0.1.0",
  });

  server.tool("nomos_info", "Return the NOMOS runtime identity and registered connector ids.", {}, async () => ({
    content: [{ type: "text" as const, text: JSON.stringify({ product: "NOMOS", connectors: connectors.map((connector) => connector.id) }) }],
  }));

  if (projects) registerProjectsTools(server, projects);
  for (const connector of connectors) connector.register(server);
  return server;
}
