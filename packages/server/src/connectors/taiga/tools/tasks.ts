import { z } from "zod";
import { withUuid } from "../identity.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { TaigaClient } from "../client.js";
import { listPage, pageArg } from "./pagination.js";
import { badDescription, bulkRefused, descriptionField, type CardContracts } from "./description.js";
import { descriptionContract } from "@nomos/shared";
import { canonicalizeText, projectResolver, projectTypeResolver } from "../references.js";

export function registerTaskTools(server: McpServer, client: TaigaClient, contracts: CardContracts = {}) {
  const sections = contracts.task === undefined ? descriptionContract("task") : contracts.task;
  server.tool(
    "taiga_tasks_list",
    "List tasks with optional filters. Pages of 30: when the answer is {results, has_more, next_page}, ask again with page = next_page.",
    {
      page: pageArg,
      project: z.number().optional().describe("Project ID"),
      status: z.number().optional().describe("Status ID"),
      tags: z.string().optional().describe("Comma-separated tags"),
      user_story: z.number().optional().describe("User Story ID"),
      role: z.number().optional().describe("Role ID"),
      owner: z.number().optional().describe("Owner user ID"),
      milestone: z.number().optional().describe("Milestone ID"),
      watchers: z.number().optional().describe("Watcher user ID"),
      assigned_to: z.number().optional().describe("Assigned user ID"),
      status__is_closed: z.boolean().optional(),
      exclude_status: z.number().optional(),
      exclude_tags: z.string().optional(),
      exclude_assigned_to: z.number().optional(),
      exclude_role: z.number().optional(),
      exclude_owner: z.number().optional(),
      order_by: z.string().optional(),
    },
    async (params) => {
      const data = await listPage(client, "/tasks", params);
      return {
        content: [
          { type: "text" as const, text: JSON.stringify(data) },
        ],
      };
    },
  );

  server.tool(
    "taiga_tasks_create",
    "Create a new task. A task linked to a user_story inherits that story's Sprint; milestone is otherwise available for standalone tasks.",
    {
      project: z.number().describe("Project ID"),
      subject: z.string().describe("Task subject"),
      description: descriptionField("The card description, required.", sections),
      assigned_to: z.number().optional(),
      blocked_note: z.string().optional(),
      is_blocked: z.boolean().optional(),
      is_closed: z.boolean().optional(),
      is_iocaine: z.boolean().optional(),
      milestone: z.number().optional().describe("Sprint ID, standalone tasks only. With user_story the Sprint is inherited from the story: a different value is rejected"),
      status: z.number().optional(),
      user_story: z.number().optional().describe("User Story ID"),
      tags: z.array(z.string()).optional(),
      watchers: z.array(z.number()).optional(),
    },
    async (params) => {
      const invalid = badDescription("task", params.description, sections);
      if (invalid) return invalid;
      // Taiga ignores a milestone that differs from the parent story's (live probe, Issue #67): refuse instead of lying.
      if (params.user_story !== undefined && params.milestone !== undefined) {
        const story = (await client.get(`/userstories/${params.user_story}`)) as { milestone?: number | null };
        if ((story.milestone ?? null) !== params.milestone) {
          return {
            isError: true,
            content: [{ type: "text" as const, text: `milestone ${params.milestone} conflicts with user story ${params.user_story} (milestone ${story.milestone ?? "none"}): a linked task inherits the story's Sprint. Update the story's milestone first, or omit milestone.` }],
          };
        }
      }
      const body = { ...params, description: await canonicalizeText(params.description, projectResolver(client, params.project), projectTypeResolver(client, params.project)) };
      const data = await withUuid(client, "task", await client.post("/tasks", body));
      return {
        content: [
          { type: "text" as const, text: JSON.stringify(data) },
        ],
      };
    },
  );

  server.tool(
    "taiga_tasks_get",
    "Get a task by ID.",
    { id: z.number().describe("Task ID") },
    async ({ id }) => {
      const data = await client.get(`/tasks/${id}`);
      return {
        content: [
          { type: "text" as const, text: JSON.stringify(data) },
        ],
      };
    },
  );

  server.tool(
    "taiga_tasks_get_by_ref",
    "Get a task by ref and project.",
    {
      ref: z.number().describe("Task ref number"),
      project: z.number().describe("Project ID"),
    },
    async (params) => {
      const data = await client.get(
        "/tasks/by_ref",
        params as Record<string, unknown>,
      );
      return {
        content: [
          { type: "text" as const, text: JSON.stringify(data) },
        ],
      };
    },
  );

  server.tool(
    "taiga_tasks_update",
    "Update a task (partial).",
    {
      id: z.number().describe("Task ID"),
      subject: z.string().optional(),
      description: descriptionField("Send it only to change it; the new text is checked as a whole.", sections).optional(),
      assigned_to: z.number().optional(),
      status: z.number().optional(),
      milestone: z.number().optional().describe("Sprint ID, standalone tasks only. A task linked to a user story inherits the story's Sprint: a different value is rejected"),
      user_story: z.number().optional(),
      tags: z.array(z.string()).optional(),
      is_blocked: z.boolean().optional(),
      blocked_note: z.string().optional(),
      is_closed: z.boolean().optional(),
      is_iocaine: z.boolean().optional(),
      taskboard_order: z.number().optional().describe("Position in the taskboard column"),
      version: z.number().describe("Current version for conflict check"),
    },
    async ({ id, ...body }) => {
      if (body.description !== undefined) {
        const invalid = badDescription("task", body.description, sections);
        if (invalid) return invalid;
      }
      // Same contract as create (Issue #67, #190): Taiga silently ignores a milestone that differs from the linked story's.
      if (body.milestone !== undefined) {
        const storyId = body.user_story ?? ((await client.get(`/tasks/${id}`)) as { user_story?: number | null }).user_story;
        if (storyId != null) {
          const story = (await client.get(`/userstories/${storyId}`)) as { milestone?: number | null };
          if ((story.milestone ?? null) !== body.milestone) {
            return {
              isError: true,
              content: [{ type: "text" as const, text: `milestone ${body.milestone} conflicts with user story ${storyId} (milestone ${story.milestone ?? "none"}): a linked task inherits the story's Sprint. Update the story's milestone first, or omit milestone.` }],
            };
          }
        }
      }
      if (body.description !== undefined) {
        const current = (await client.get(`/tasks/${id}`)) as { project: number };
        body.description = await canonicalizeText(body.description, projectResolver(client, current.project), projectTypeResolver(client, current.project));
      }
      const data = await client.patch(`/tasks/${id}`, body);
      return {
        content: [
          { type: "text" as const, text: JSON.stringify(data) },
        ],
      };
    },
  );

  server.tool(
    "taiga_tasks_delete",
    "Delete a task.",
    { id: z.number().describe("Task ID") },
    async ({ id }) => {
      await client.delete(`/tasks/${id}`);
      return { content: [{ type: "text" as const, text: "Task deleted." }] };
    },
  );

  // This Taiga deployment rejects [[id, order]] pairs with 400 and wants [{task_id, order}] objects,
  // so the pairs the other bulk-order tools take are converted here, keeping the caller's sequence.
  const bulkTaskOrder = (name: string, endpoint: string, description: string, extra: z.ZodRawShape) => {
    server.tool(
      name,
      description,
      {
        project_id: z.number().describe("Project ID"),
        bulk_tasks: z.array(z.array(z.number())).describe("Array of [task_id, order] pairs"),
        user_story_id: z.number().optional().describe("User Story ID"),
        ...extra,
      },
      async ({ bulk_tasks, ...rest }: { bulk_tasks: number[][] } & Record<string, unknown>) => {
        const data = await client.post(`/tasks/${endpoint}`, {
          ...rest,
          bulk_tasks: bulk_tasks.map(([task_id, order]) => ({ task_id, order })),
        });
        return { content: [{ type: "text" as const, text: JSON.stringify(data) }] };
      },
    );
  };
  bulkTaskOrder(
    "taiga_tasks_bulk_update_taskboard_order",
    "bulk_update_taskboard_order",
    "Bulk update the order of tasks in the taskboard (taskboard_order).",
    { status_id: z.number().optional(), milestone_id: z.number().optional() },
  );

  server.tool(
    "taiga_tasks_bulk_create",
    "Not available: Taiga bulk creation carries subjects only and every Task needs a description. Use taiga_tasks_create.",
    {
      project_id: z.number().describe("Project ID"),
      bulk_tasks: z.string().describe("Newline-separated task subjects"),
      us_id: z.number().optional().describe("User Story ID"),
      sprint_id: z.number().optional().describe("Sprint/Milestone ID"),
      status_id: z.number().optional(),
    },
    async () => bulkRefused("task", "taiga_tasks_create"),
  );

  server.tool(
    "taiga_tasks_filters_data",
    "Get filters data for tasks in a project.",
    { project: z.number().describe("Project ID") },
    async (params) => {
      const data = await client.get(
        "/tasks/filters_data",
        params as Record<string, unknown>,
      );
      return {
        content: [
          { type: "text" as const, text: JSON.stringify(data) },
        ],
      };
    },
  );

  // Voting
  server.tool(
    "taiga_tasks_upvote",
    "Upvote a task.",
    { id: z.number().describe("Task ID") },
    async ({ id }) => {
      await client.post(`/tasks/${id}/upvote`);
      return { content: [{ type: "text" as const, text: "Task upvoted." }] };
    },
  );

  server.tool(
    "taiga_tasks_downvote",
    "Remove vote from a task.",
    { id: z.number().describe("Task ID") },
    async ({ id }) => {
      await client.post(`/tasks/${id}/downvote`);
      return { content: [{ type: "text" as const, text: "Vote removed." }] };
    },
  );

  server.tool(
    "taiga_tasks_voters",
    "List voters of a task.",
    { id: z.number().describe("Task ID") },
    async ({ id }) => {
      const data = await client.get(`/tasks/${id}/voters`);
      return {
        content: [
          { type: "text" as const, text: JSON.stringify(data) },
        ],
      };
    },
  );

  // Watching
  server.tool(
    "taiga_tasks_watch",
    "Watch a task.",
    { id: z.number().describe("Task ID") },
    async ({ id }) => {
      await client.post(`/tasks/${id}/watch`);
      return {
        content: [{ type: "text" as const, text: "Now watching task." }],
      };
    },
  );

  server.tool(
    "taiga_tasks_unwatch",
    "Stop watching a task.",
    { id: z.number().describe("Task ID") },
    async ({ id }) => {
      await client.post(`/tasks/${id}/unwatch`);
      return {
        content: [{ type: "text" as const, text: "Stopped watching task." }],
      };
    },
  );

  server.tool(
    "taiga_tasks_watchers",
    "List watchers of a task.",
    { id: z.number().describe("Task ID") },
    async ({ id }) => {
      const data = await client.get(`/tasks/${id}/watchers`);
      return {
        content: [
          { type: "text" as const, text: JSON.stringify(data) },
        ],
      };
    },
  );

  // Attachments
  server.tool(
    "taiga_tasks_attachments_list",
    "List attachments of a task.",
    {
      project: z.number().describe("Project ID"),
      object_id: z.number().describe("Task ID"),
    },
    async (params) => {
      const data = await client.get(
        "/tasks/attachments",
        params as Record<string, unknown>,
      );
      return {
        content: [
          { type: "text" as const, text: JSON.stringify(data) },
        ],
      };
    },
  );

  server.tool(
    "taiga_tasks_attachment_get",
    "Get a specific task attachment.",
    { id: z.number().describe("Attachment ID") },
    async ({ id }) => {
      const data = await client.get(`/tasks/attachments/${id}`);
      return {
        content: [
          { type: "text" as const, text: JSON.stringify(data) },
        ],
      };
    },
  );
}
