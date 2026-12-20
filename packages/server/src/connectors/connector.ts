import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

/** What a workflow can govern. A Connector names its own fields with these words. */
export type GovernedProperty = "task.status" | "task.owner" | "task.blocked" | "task.parent" | "story.status" | "story.blocked" | "story.owner" | "issue.owner" | "epic.owner";
/** What one call would change. `bornIn` is the status of the items it creates: a call that only creates changes no item that exists. */
export type DirectChange = { project: string; properties: GovernedProperty[]; bornIn?: string | null;
  /** The call writes or deletes a comment of this Task or Story; `owner` is the account that holds it now. */
  comment?: { kind: "task" | "story"; owner: string | null };
  /** The call creates items of this kind. `assign` gives its arguments with that account as the assignee, or null when the account is not a member of the project; it is left out when the call cannot name one. */
  creates?: { kind: "story" | "task" | "issue" | "epic"; assign?: (account: string) => Promise<Record<string, unknown> | null> };
};
/** Reads the arguments of a call and says what it would change; null when that is nothing a workflow can govern. It never writes. */
export type Declaration = (args: Record<string, unknown>) => Promise<DirectChange | null>;

/** Minimal pluggable boundary for NOMOS connectors. Governance stays outside connectors. */
export interface NomosConnector {
  readonly id: string;
  /** One entry for each tool that writes. */
  readonly mutates: Readonly<Record<string, Declaration>>;
  /** The tools that only read. A tool in neither list is refused. */
  readonly reads: ReadonlySet<string>;
  register(server: McpServer): void;
}
