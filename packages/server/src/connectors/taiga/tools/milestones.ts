import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { TaigaClient } from "../client.js";
import { listPage, pageArg } from "./pagination.js";

export function registerMilestoneTools(server: McpServer, client: TaigaClient) {
  server.tool("taiga_milestones_list", "List milestones/sprints. Filter by project. Pages of 30: when the answer is {results, has_more, next_page}, ask again with page = next_page.", {
      page: pageArg,
    project: z.number().optional(), closed: z.boolean().optional(),
  }, async (params) => ({ content: [{ type: "text" as const, text: JSON.stringify(await listPage(client, "/milestones", params)) }] }));

  server.tool("taiga_milestones_create", "Create a milestone/sprint.", {
    project: z.number(), name: z.string(), estimated_start: z.string(), estimated_finish: z.string(),
    disponibility: z.number().optional(), slug: z.string().optional(), order: z.number().optional(), watchers: z.array(z.number()).optional(),
  }, async (params) => ({ content: [{ type: "text" as const, text: JSON.stringify(await client.post("/milestones", params)) }] }));

  server.tool("taiga_milestones_get", "Get a milestone/sprint by ID.", { id: z.number() },
    async ({ id }) => ({ content: [{ type: "text" as const, text: JSON.stringify(await client.get(`/milestones/${id}`)) }] }));

  server.tool("taiga_milestones_update", "Update a milestone/sprint. Governance of fields such as closed belongs to NOMOS admission, not the Connector.", {
    id: z.number(), name: z.string().optional(), estimated_start: z.string().optional(), estimated_finish: z.string().optional(),
    disponibility: z.number().optional(), closed: z.boolean().optional(), order: z.number().optional(),
  }, async ({ id, ...body }) => ({ content: [{ type: "text" as const, text: JSON.stringify(await client.patch(`/milestones/${id}`, body)) }] }));

  server.tool("taiga_milestones_delete", "Delete a milestone/sprint.", { id: z.number() }, async ({ id }) => {
    await client.delete(`/milestones/${id}`); return { content: [{ type: "text" as const, text: "Milestone deleted." }] };
  });
  server.tool("taiga_milestones_stats", "Get milestone/sprint stats.", { id: z.number() },
    async ({ id }) => ({ content: [{ type: "text" as const, text: JSON.stringify(await client.get(`/milestones/${id}/stats`)) }] }));
  server.tool("taiga_milestones_watch", "Watch a milestone.", { id: z.number() }, async ({ id }) => {
    await client.post(`/milestones/${id}/watch`); return { content: [{ type: "text" as const, text: "Now watching milestone." }] };
  });
  server.tool("taiga_milestones_unwatch", "Stop watching a milestone.", { id: z.number() }, async ({ id }) => {
    await client.post(`/milestones/${id}/unwatch`); return { content: [{ type: "text" as const, text: "Stopped watching milestone." }] };
  });
  server.tool("taiga_milestones_watchers", "List watchers of a milestone.", { id: z.number() },
    async ({ id }) => ({ content: [{ type: "text" as const, text: JSON.stringify(await client.get(`/milestones/${id}/watchers`)) }] }));
}
