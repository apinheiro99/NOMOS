import type { Declaration } from "../connector.js";
import type { TaigaClient } from "./client.js";

const nothing: Declaration = async () => null;
const LIST = "create update delete bulk_update_order", FOLLOW = "watch unwatch", VOTE = "upvote downvote";

// Every tool that writes and cannot change the status of a Task: tool prefix, then what it does. Deleting a Task or a project removes it whole and moves nothing.
const UNGOVERNED: Record<string, string> = {
  taiga_wiki: `create update delete ${FOLLOW} links_create links_update links_delete`, taiga_webhooks: "create update delete test", taiga_webhooklogs: "resend",
  taiga_roles: "create update delete", taiga_memberships: "create update delete bulk_create", taiga_milestones: `create update delete ${FOLLOW}`,
  taiga_project: "import", taiga_projects: `create update delete create_tag edit_tag delete_tag like unlike ${FOLLOW}`,
  taiga_userstory_statuses: LIST, taiga_issue_statuses: LIST, taiga_issue_types: LIST, taiga_priorities: LIST, taiga_severities: LIST, taiga_points: LIST, taiga_task_statuses: "create update bulk_update_order",
  ...Object.fromEntries(["epic", "userstory", "task", "issue"].map((kind) => [`taiga_${kind}_custom_attributes`, "create update delete values_update"])),
  ...Object.fromEntries(["userstory", "task", "issue", "wiki"].map((kind) => [`taiga_${kind}_comment`, "create delete"])),
  taiga_epics: `create update delete bulk_create related_userstories_update_order related_userstories_add related_userstories_remove related_userstories_bulk_create ${VOTE} ${FOLLOW}`,
  taiga_userstories: `create delete bulk_create bulk_update_sprint_order ${VOTE} ${FOLLOW}`, taiga_userstory: "move_to_backlog",
  taiga_issues: `create update delete promote_to_userstory bulk_create ${VOTE} ${FOLLOW}`, taiga_issue: "move_to_backlog",
  // In the order of the taskboard, status_id only says which column the Tasks are in.
  taiga_tasks: `delete bulk_update_taskboard_order ${VOTE} ${FOLLOW}`, taiga: "move",
};

/** What each tool of the Taiga Connector that writes would change, in the words of a workflow. */
export function taigaMutations(client: TaigaClient): Record<string, Declaration> {
  const projectOf = async (path: string) => String(((await client.get(path)) as { project: number }).project);
  const creates = (projectField: string, statusField: string): Declaration => async (args) => {
    const project = String(args[projectField]);
    const status = args[statusField] ?? ((await client.get(`/projects/${project}`)) as { default_task_status: number | null }).default_task_status;
    // Closed is a consequence of the status: a creation that also asks for it is not born in a plain status.
    return { project, properties: ["task.status"], bornIn: args.is_closed === undefined && status !== null ? String(status) : null };
  };
  return {
    ...Object.fromEntries(Object.entries(UNGOVERNED).flatMap(([prefix, actions]) => actions.split(" ").map((action) => [`${prefix}_${action}`, nothing]))),
    taiga_userstories_update: async ({ id, status, is_closed }) => (status === undefined && is_closed === undefined ? null : { project: await projectOf(`/userstories/${id}`), properties: ["story.status"] }),
    taiga_tasks_create: creates("project", "status"),
    taiga_tasks_bulk_create: creates("project_id", "status_id"),
    taiga_tasks_update: async ({ id, status, is_closed }) => (status === undefined && is_closed === undefined ? null : { project: await projectOf(`/tasks/${id}`), properties: ["task.status"] }),
    // Taiga moves the Tasks of a deleted status to another one, or leaves them without any.
    taiga_task_statuses_delete: async ({ id }) => ({ project: await projectOf(`/task-statuses/${id}`), properties: ["task.status"] }),
  };
}
