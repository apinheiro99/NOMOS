import type { Declaration, GovernedProperty } from "../connector.js";
import type { TaigaClient } from "./client.js";

const names = (table: Record<string, string>) => Object.entries(table).flatMap(([prefix, actions]) => actions.split(" ").map((action) => (action === "" ? prefix : `${prefix}_${action}`)));

/** Every tool that only reads. A new tool is refused until it is listed here or says what it changes. */
export const TAIGA_READS: ReadonlySet<string> = new Set(names({
  taiga_search: "", taiga_resolver: "project userstory issue task milestone wiki epic", taiga_users: "list get me stats liked voted watched contacts",
  taiga_wiki: "list get get_by_slug watchers attachments_list links_list links_get history", taiga_timeline: "user profile project", taiga_project: "export",
  taiga_webhooks: "list get", taiga_webhooklogs: "list get", taiga_roles: "list get", taiga_memberships: "list get", taiga_milestones: "list get stats watchers",
  ...Object.fromEntries(["userstory_statuses", "task_statuses", "issue_statuses", "issue_types", "priorities", "severities", "points"].map((list) => [`taiga_${list}`, "list get"])),
  ...Object.fromEntries(["epic", "userstory", "task", "issue"].map((kind) => [`taiga_${kind}_custom_attributes`, "list get values_get"])),
  ...Object.fromEntries(["userstory", "task", "issue"].map((kind) => [`taiga_${kind}`, "history"])),
  taiga_uuid: "resolve", taiga_projects: "list get get_by_slug stats member_stats issues_stats fans watchers",
  taiga_epics: "list get get_by_ref filters_data related_userstories_list voters watchers attachments_list attachment_get",
  // Bulk creation of Tasks and Stories is refused (Taiga carries subjects only, a card needs its description), so it writes nothing.
  ...Object.fromEntries(["userstories", "tasks", "issues"].map((kind) => [`taiga_${kind}`, `list get get_by_ref filters_data voters watchers attachments_list attachment_get${kind === "issues" ? "" : " bulk_create"}`])),
}));

const nothing: Declaration = async () => null;
const LIST = "create update delete bulk_update_order", FOLLOW = "watch unwatch", VOTE = "upvote downvote";

// Every tool that writes and cannot change the status of a Task: tool prefix, then what it does. Deleting a Task or a project removes it whole and moves nothing.
const UNGOVERNED: Record<string, string> = {
  taiga_wiki: `create update delete ${FOLLOW} links_create links_update links_delete`, taiga_webhooks: "create update delete test", taiga_webhooklogs: "resend",
  taiga_roles: "create update delete", taiga_memberships: "create update delete bulk_create", taiga_milestones: `create update delete ${FOLLOW}`,
  taiga_project: "import", taiga_projects: `create update delete create_tag edit_tag delete_tag like unlike ${FOLLOW}`,
  taiga_userstory_statuses: LIST, taiga_issue_statuses: LIST, taiga_issue_types: LIST, taiga_priorities: LIST, taiga_severities: LIST, taiga_points: LIST, taiga_task_statuses: "create update bulk_update_order",
  ...Object.fromEntries(["epic", "userstory", "task", "issue"].map((kind) => [`taiga_${kind}_custom_attributes`, "create update delete values_update"])),
  ...Object.fromEntries(["issue", "wiki"].map((kind) => [`taiga_${kind}_comment`, "create delete"])),
  taiga_epics: `delete related_userstories_update_order related_userstories_add related_userstories_remove ${VOTE} ${FOLLOW}`,
  taiga_userstories: `delete bulk_update_sprint_order ${VOTE} ${FOLLOW}`, taiga_userstory: "move_to_backlog",
  taiga_issues: `delete promote_to_userstory ${VOTE} ${FOLLOW}`, taiga_issue: "move_to_backlog",
  // UUIDs are custom attributes: they move nothing.
  taiga_uuid: "initialize_project backfill",
  // In the order of the taskboard, status_id only says which column the Tasks are in.
  taiga_tasks: `delete bulk_update_taskboard_order ${VOTE} ${FOLLOW}`, taiga: "move",
};

/** What each tool of the Taiga Connector that writes would change, in the words of a workflow. */
export function taigaMutations(client: TaigaClient): Record<string, Declaration> {
  const projectOf = async (path: string) => String(((await client.get(path)) as { project: number }).project);
  /** A creation: it may not name an assignee, and NOMOS can give it one unless it creates many at once. */
  const born = (kind: "story" | "task" | "issue" | "epic", args: Record<string, unknown>, { bulk = false } = {}) => {
    const project = String(args[bulk ? "project_id" : "project"]);
    const assign = async (account: string) => {
      const user = ((await client.getAll("/users", { project })) as { id: number; username: string }[]).find((u) => u.username === account);
      return user ? { ...args, assigned_to: user.id } : null;
    };
    const chosen = args.assigned_to !== undefined || args.assigned_users !== undefined;
    return { project, properties: (chosen ? [`${kind}.owner`] : []) as GovernedProperty[], creates: { kind, ...(!bulk && { assign }) } };
  };
  const creates = (kind: "story" | "issue" | "epic", options?: { bulk: boolean }): Declaration => async (args) => born(kind, args, options);
  const createsTask: Declaration = async (args) => {
    const change = born("task", args);
    const status = args.status ?? ((await client.get(`/projects/${change.project}`)) as { default_task_status: number | null }).default_task_status;
    // Closed is a consequence of the status: a creation that also asks for it is not born in a plain status.
    return { ...change, properties: ["task.status", ...change.properties], bornIn: args.is_closed === undefined && status !== null ? String(status) : null };
  };
  /** A partial update changes what its arguments name. */
  const updates = (path: string, fields: Record<string, GovernedProperty>): Declaration => async (args) => {
    const properties = [...new Set(Object.entries(fields).filter(([field]) => args[field] !== undefined).map(([, property]) => property))];
    return properties.length === 0 ? null : { project: await projectOf(`/${path}/${args.id}`), properties };
  };
  const comments = (kind: "task" | "story", path: string): Declaration => async ({ id }) => {
    const item = (await client.get(`/${path}/${id}`)) as { project: number; assigned_to_extra_info?: { username: string } | null };
    return { project: String(item.project), properties: [], comment: { kind, owner: item.assigned_to_extra_info?.username ?? null } };
  };
  return {
    ...Object.fromEntries(names(UNGOVERNED).map((tool) => [tool, nothing])),
    taiga_task_comment_create: comments("task", "tasks"),
    taiga_task_comment_delete: comments("task", "tasks"),
    taiga_userstory_comment_create: comments("story", "userstories"),
    taiga_userstory_comment_delete: comments("story", "userstories"),
    taiga_userstories_update: updates("userstories", { status: "story.status", is_closed: "story.status", is_blocked: "story.blocked", blocked_note: "story.blocked", assigned_to: "story.owner", assigned_users: "story.owner" }),
    taiga_issues_update: updates("issues", { assigned_to: "issue.owner" }),
    taiga_epics_update: updates("epics", { assigned_to: "epic.owner" }),
    taiga_tasks_create: createsTask,
    taiga_userstories_create: creates("story"),
    taiga_issues_create: creates("issue"),
    taiga_epics_create: creates("epic"),
    taiga_issues_bulk_create: creates("issue", { bulk: true }),
    taiga_epics_bulk_create: creates("epic", { bulk: true }),
    taiga_epics_related_userstories_bulk_create: creates("story", { bulk: true }),
    taiga_tasks_update: updates("tasks", { status: "task.status", is_closed: "task.status", assigned_to: "task.owner", is_blocked: "task.blocked", blocked_note: "task.blocked", user_story: "task.parent" }),
    // Taiga moves the Tasks of a deleted status to another one, or leaves them without any.
    taiga_task_statuses_delete: async ({ id }) => ({ project: await projectOf(`/task-statuses/${id}`), properties: ["task.status"] }),
  };
}
