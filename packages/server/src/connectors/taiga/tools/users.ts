import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { TaigaClient } from "../client.js";
import { listPage, pageArg } from "./pagination.js";

export function registerUserTools(server: McpServer, client: TaigaClient) {
  server.tool(
    "taiga_users_list",
    "List users. Filter by project. Pages of 30: when the answer is {results, has_more, next_page}, ask again with page = next_page.",
    { page: pageArg, project: z.number().optional().describe("Project ID") },
    async (params) => {
      const data = await listPage(client, "/users", params);
      return {
        content: [
          { type: "text" as const, text: JSON.stringify(data) },
        ],
      };
    },
  );

  server.tool(
    "taiga_users_get",
    "Get a user by ID.",
    { id: z.number().describe("User ID") },
    async ({ id }) => {
      const data = await client.get(`/users/${id}`);
      return {
        content: [
          { type: "text" as const, text: JSON.stringify(data) },
        ],
      };
    },
  );

  server.tool(
    "taiga_users_me",
    "Get current authenticated user info.",
    {},
    async () => {
      const data = await client.get("/users/me");
      return {
        content: [
          { type: "text" as const, text: JSON.stringify(data) },
        ],
      };
    },
  );

  server.tool(
    "taiga_users_stats",
    "Get user stats.",
    { id: z.number().describe("User ID") },
    async ({ id }) => {
      const data = await client.get(`/users/${id}/stats`);
      return {
        content: [
          { type: "text" as const, text: JSON.stringify(data) },
        ],
      };
    },
  );

  server.tool(
    "taiga_users_liked",
    "List projects liked by a user.",
    { id: z.number().describe("User ID") },
    async ({ id }) => {
      const data = await client.get(`/users/${id}/liked`);
      return {
        content: [
          { type: "text" as const, text: JSON.stringify(data) },
        ],
      };
    },
  );

  server.tool(
    "taiga_users_voted",
    "List items voted by a user.",
    { id: z.number().describe("User ID") },
    async ({ id }) => {
      const data = await client.get(`/users/${id}/voted`);
      return {
        content: [
          { type: "text" as const, text: JSON.stringify(data) },
        ],
      };
    },
  );

  server.tool(
    "taiga_users_watched",
    "List items watched by a user.",
    { id: z.number().describe("User ID") },
    async ({ id }) => {
      const data = await client.get(`/users/${id}/watched`);
      return {
        content: [
          { type: "text" as const, text: JSON.stringify(data) },
        ],
      };
    },
  );

  server.tool(
    "taiga_users_contacts",
    "List contacts of a user.",
    { id: z.number().describe("User ID") },
    async ({ id }) => {
      const data = await client.get(`/users/${id}/contacts`);
      return {
        content: [
          { type: "text" as const, text: JSON.stringify(data) },
        ],
      };
    },
  );
}
