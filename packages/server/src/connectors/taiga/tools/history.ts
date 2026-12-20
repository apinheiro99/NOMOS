import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { TaigaClient } from "../client.js";
import { listPage, pageArg } from "./pagination.js";

const ENDPOINTS: Record<string, string> = {
  userstory: "userstories",
  task: "tasks",
  issue: "issues",
  wiki: "wiki",
};

export function registerHistoryTools(server: McpServer, client: TaigaClient) {
  const entityTypes = ["userstory", "task", "issue", "wiki"] as const;

  for (const entityType of entityTypes) {
    server.tool(
      `taiga_${entityType}_history`,
      `Get change history for a ${entityType}.`,
      { id: z.number().describe(`${entityType} ID`), page: pageArg },
      async ({ id, page }) => ({
        content: [{ type: "text" as const, text: JSON.stringify(await listPage(client, `/history/${entityType}/${id}`, { page })) }],
      }),
    );

    server.tool(
      `taiga_${entityType}_comment_create`,
      `Add a native Taiga comment to a ${entityType}. NOMOS actor attribution is a higher-layer concern.`,
      {
        id: z.number().describe(`${entityType} ID`),
        comment: z.string().describe("Comment text"),
      },
      async ({ id, comment }) => {
        const path = `/${ENDPOINTS[entityType]}/${id}`;
        const current = (await client.get(path)) as { version: number };
        const data = await client.patch(path, { comment: comment.trimEnd(), version: current.version });
        return { content: [{ type: "text" as const, text: JSON.stringify(data) }] };
      },
    );

    server.tool(
      `taiga_${entityType}_comment_delete`,
      `Delete a comment from a ${entityType}.`,
      { id: z.number(), comment_id: z.string() },
      async ({ id, comment_id }) => {
        await client.post(`/history/${entityType}/${id}/delete_comment?id=${encodeURIComponent(comment_id)}`);
        return { content: [{ type: "text" as const, text: "Comment deleted." }] };
      },
    );
  }
}
