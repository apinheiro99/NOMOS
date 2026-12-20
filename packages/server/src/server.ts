import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { NomosConnector } from "./connectors/connector.js";
import { Problem } from "./problem.js";
import { registerNomosTools, toolError } from "./tools.js";
import type { UseCases } from "./use-cases.js";

type Handler = (args: Record<string, unknown>, extra: unknown) => unknown;

/** The same server for a Connector to register on, where each call asks for admission before it runs. */
function admitting(server: McpServer, connector: NomosConnector, admit: UseCases["admit"], caller?: string): McpServer {
  const tool = (name: string, description: string, schema: object, handler: Handler) =>
    server.tool(name, description, schema as never, (async (args: Record<string, unknown>, extra: unknown) => {
      const admitted = await admit(connector, name, args, caller);
      return admitted instanceof Problem ? toolError(admitted) : handler(admitted?.args ?? args, extra);
    }) as never);
  return Object.create(server, { tool: { value: tool } }) as McpServer;
}

/** `caller`: name of the agent that holds the token of this request, `agent` its id. */
export function createNomosServer(connectors: readonly NomosConnector[] = [], useCases?: UseCases, caller?: string, agent?: string): McpServer {
  const server = new McpServer({
    name: "nomos",
    version: "0.1.0",
  });

  server.tool("nomos_info", "Return the NOMOS runtime identity and registered connector ids.", {}, async () => ({
    content: [{ type: "text" as const, text: JSON.stringify({ product: "NOMOS", connectors: connectors.map((connector) => connector.id) }) }],
  }));

  if (useCases) registerNomosTools(server, useCases, caller, agent);
  for (const connector of connectors) connector.register(useCases ? admitting(server, connector, useCases.admit, caller) : server);
  return server;
}
