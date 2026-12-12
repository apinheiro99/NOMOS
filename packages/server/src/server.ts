import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { NomosConnector } from "./connectors/connector.js";

export function createNomosServer(connectors: readonly NomosConnector[] = []): McpServer {
  const server = new McpServer({
    name: "nomos",
    version: "0.1.0",
  });

  server.tool("nomos_info", "Return the NOMOS runtime identity and registered connector ids.", {}, async () => ({
    content: [{ type: "text" as const, text: JSON.stringify({ product: "NOMOS", connectors: connectors.map((connector) => connector.id) }) }],
  }));

  for (const connector of connectors) connector.register(server);
  return server;
}
