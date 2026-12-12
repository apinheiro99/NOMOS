import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

/** Minimal pluggable boundary for NOMOS connectors. Governance stays outside connectors. */
export interface NomosConnector {
  readonly id: string;
  register(server: McpServer): void;
}
