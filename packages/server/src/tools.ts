import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ActorDirectory, ArtifactInput, AuditFilter, CardTemplates, GovernedItem, ItemType, NewProject, NotificationSettings, ProjectTemplate, WorkflowDocument, WorkflowName, NewTemplate, TemplateChanges, DraftTemplate, type Permission } from "@nomos/shared";
import { Problem } from "./problem.js";
import { TemplateRemap } from "./projects/projects.js";
import type { UseCases } from "./use-cases.js";

/** Author of a project being created when the shared token does not say who calls. */
const AUTHOR = "MCP";

export const toolError = ({ code, message: detail, revision }: Problem) => ({ isError: true, content: [{ type: "text" as const, text: JSON.stringify({ code, detail, revision }) }] });

async function answer(work: () => Promise<unknown>) {
  try {
    return { content: [{ type: "text" as const, text: JSON.stringify(await work()) }] };
  } catch (error) {
    if (!(error instanceof Problem)) throw error;
    return toolError(error);
  }
}

const project_id = z.string().describe("NOMOS project id");
const version = z.number().int().positive();
const governed = GovernedItem.default("task").describe("Whether the number is of a Task or of a Story");
const acting = z.string().optional().describe("Who you are: name of an agent of the project. Leave it out when you have your own token");

export function registerNomosTools(server: McpServer, { projects, workflows, actors, activations, executions, simulate, notifications, templates, retention, agents, audit, system }: UseCases, caller?: string, agent?: string): void {
  /** Who calls: the holder of the token. Only the shared token leaves it to the request. */
  const nameOf = (named: string | undefined) => {
    const name = caller ?? named;
    if (!name) throw new Problem(422, "actor-required", "Who are you?", "The shared token does not say who calls. Send actor with your name, or use your own token.");
    return name;
  };
  const me = async (projectId: string, named: string | undefined, permission?: Permission) => {
    const name = nameOf(named);
    const actor = await actors.agent(projectId, name, permission);
    if (named && (await actors.agent(projectId, named)).id !== actor.id) throw new Problem(403, "not-you", "This is not you", `Your token is the one of ${actor.name}. Leave actor out: you act as ${actor.name}.`);
    return actor;
  };
  /** The same for a setting of the whole of NOMOS, which no project owns. */
  const anyAdministrator = async (named: string | undefined) => {
    const name = nameOf(named);
    if (caller && named && named.trim().toLowerCase() !== caller.toLowerCase()) throw new Problem(403, "not-you", "This is not you", `Your token is the one of ${caller}. Leave actor out.`);
    return actors.administrator(name);
  };
  const read = (name: string, description: string, work: () => Promise<unknown>) => server.tool(name, description, {}, () => answer(work));
  const projectRead = (name: string, description: string, work: (projectId: string) => Promise<unknown>) =>
    server.tool(name, description, { project_id, actor: acting }, (a) => answer(async () => { await me(a.project_id, a.actor, "read"); return work(a.project_id); }));
  const setting = <S extends z.ZodRawShape>(name: string, description: string, shape: S, work: (args: z.output<z.ZodObject<S>>) => Promise<unknown>) =>
    server.tool(name, `${description} It belongs to the whole of NOMOS: you need the administrator permission in some project.`, { ...shape, actor: acting } as z.ZodRawShape,
      (a) => answer(async () => { await anyAdministrator(a.actor as string | undefined); return work(a as z.output<z.ZodObject<S>>); }));

  server.tool("nomos_list_projects", "List the projects governed by NOMOS.", {}, () => answer(() => projects.list()));
  server.tool("nomos_get_project", "Get one project governed by NOMOS, with the statuses the Connector has right now.", { project_id }, (a) => answer(async () => ({ ...(await projects.get(a.project_id)), statuses: await projects.liveStatuses(a.project_id) })));
  server.tool("nomos_create_project", "Put a project under NOMOS. With start=template NOMOS also creates it in the Connector, with a copy of the default workflow (its statuses and colors) and the actors and lists of the project template. Nothing is in force until you activate the workflow.",
    { name: z.string(), start: NewProject.shape.start.default("template").describe("template: new Connector project; import: take over an existing one with its statuses; blank: take over one with an empty workflow"), connector_project: z.string().optional().describe("Id in the Connector, for import and blank"), idempotency_key: z.string().min(1).max(200).describe("Repeat the same key when retrying") },
    (a) => answer(() => projects.create({ name: a.name, start: a.start, connectorProject: a.connector_project }, a.idempotency_key, caller ?? AUTHOR)));
  server.tool("nomos_apply_template", "Bring the Connector project of a NOMOS project to the project template: modules, epic and issue lists, colors and UUIDs (Task and Story statuses belong to its workflow). The default is a dry run that only lists the changes. A value that still holds cards blocks everything until remap says where they go.",
    { project_id, actor: acting, dry_run: z.boolean().default(true), remap: TemplateRemap.optional().describe('By list and name, for example {"task-statuses": {"Old name": "Template name"}}') },
    (a) => answer(async () => projects.applyTemplate(a.project_id, { dryRun: a.dry_run, remap: a.remap }, (await me(a.project_id, a.actor, "administrator")).name)));
  server.tool("nomos_get_workflow", "Get one workflow version of a project, with its document and revision.", { project_id, version: version.optional().describe("Default: the newest version") },
    (a) => answer(() => workflows.get(a.project_id, a.version)));
  server.tool("nomos_simulate_transition", "Ask whether a work item could move from one State to another, before moving it. It writes nothing. DENY is a normal answer: it says why and where the item can go instead.",
    {
      project_id, from: z.string().describe("State the item is in, by name"), to: z.string().describe("State you want, by name"), actor: z.string().describe("Who asks: name of an actor of the project"),
      owner: z.string().optional().describe("Owner of the item: name of an actor. Leave it out when the item has no owner"), item_type: ItemType.default("task"), version: version.optional().describe("Default: the active version, or the newest if none is active"),
    }, (a) => answer(() => simulate(a.project_id, { from: a.from, to: a.to, actor: a.actor, owner: a.owner, itemType: a.item_type, version: a.version })));
  server.tool("nomos_get_transitions", "Where a Task can go now under the active workflow, and why not when it cannot. Read it before moving: it shows the artifact each destination asks for, with its sections and their fieldRules (requirement and instructions) in the version in force: write only the values.",
    { project_id, item: z.number().int().positive().describe("Task or Story number in the Connector, without #"), actor: acting, type: governed }, (a) => answer(async () => executions.transitions(a.project_id, { item: a.item, type: a.type, actor: (await me(a.project_id, a.actor)).id })));
  server.tool("nomos_get_card_contract", "The sections every card of the project is written with (the Card Contract). Read it before creating a card.", { project_id }, (a) => answer(() => executions.contract(a.project_id)));
  server.tool("nomos_get_task_context", "Everything needed to act on a Task from a pointer alone: the card (description and its sections), the live State and owner, the artifacts the next moves ask for with their fieldRules, and the latest Execution Packet (the Blueprint that opened the current round). Read it before acting; notifications carry no more than a pointer.",
    { project_id, item: z.number().int().positive().describe("Task number in the Connector, without #"), actor: acting }, (a) => answer(async () => { await me(a.project_id, a.actor, "read"); return executions.context(a.project_id, a); }));
  server.tool("nomos_next_work_item", "Which Task to start next: the first or the last one waiting in the order of the Connector board now (the workflow says which), or none when the active limit is full or nothing waits, with the reason. It writes nothing and reserves nothing: move it with nomos_execute_transition.",
    { project_id, actor: acting }, (a) => answer(async () => { await me(a.project_id, a.actor, "read"); return executions.next(a.project_id); }));
  server.tool("nomos_execute_transition", "Move a Task or a Story to another State. This is the way to change the status of a Task or a Story. NOMOS itself takes a Story to its readiness State when its last Task closes; closing the Story stays an explicit move. ALLOW: it moved. DENY: nothing was written; it says why and where the Task can go. UNCERTAIN: the Connector did not answer; do not repeat. When the destination asks for an artifact, it is written as a comment of the Task in the same write. The error busy can be repeated.",
    {
      project_id, item: z.number().int().positive().describe("Task or Story number in the Connector, without #"), type: governed, to: z.string().describe("State you want, by name"), actor: acting,
      idempotency_key: z.string().min(1).max(200).describe("New for each move. Repeat the same key only when retrying"),
      artifact: ArtifactInput.optional().describe("The artifact the destination asks for, as nomos_get_transitions shows it"),
    }, (a) => answer(async () => executions.execute(a.project_id, { ...a, actor: (await me(a.project_id, a.actor)).id }, a.idempotency_key, agent)));
  server.tool("nomos_get_notifications", "Pointers to Tasks that need you: what moved, never what to do. Read the Task and its Blueprint in NOMOS and the Connector before acting. Listing does not mark them as read.",
    { project_id, actor: acting }, (a) => answer(async () => notifications.pending(a.project_id, (await me(a.project_id, a.actor, "read")).id)));
  server.tool("nomos_read_notifications", "Say that you read these notifications, so they stop being listed. It does not change any Task.",
    { project_id, actor: acting, ids: z.array(z.string()).min(1).max(100) }, (a) => answer(async () => notifications.markRead(a.project_id, (await me(a.project_id, a.actor, "read")).id, a.ids)));
  server.tool("nomos_create_draft", "Open a new workflow draft, to change a workflow that is in force. It starts as a copy of a version; edit it with nomos_save_draft and put it in force with nomos_activate_workflow.",
    { project_id, actor: acting, based_on: version.optional().describe("Version to copy. Default: the newest") }, (a) => answer(async () => {
      const author = (await me(a.project_id, a.actor, "administrator")).name;
      const { number, document } = await workflows.get(a.project_id, a.based_on);
      return workflows.createDraft(a.project_id, document, number, author);
    }));
  server.tool("nomos_save_draft", "Replace the document of a workflow draft, or with in_force true that of the version in force (same number, in force at once: checked as an activation is and recorded in the audit). It fails if the version changed after the revision you read: read it again and redo your change.",
    { project_id, actor: acting, version, revision: version.describe("Revision you read"), document: WorkflowDocument, in_force: z.boolean().optional().describe("true: change the version in force") }, (a) => answer(async () => workflows[a.in_force ? "saveInForce" : "saveDraft"](a.project_id, a.version, a.document, a.revision, (await me(a.project_id, a.actor, "administrator")).name)));
  server.tool("nomos_set_draft_template", "Point an artifact of a workflow draft at a library template version, add one (no artifact_id), or take one out (template null). NOMOS fills in the sections, field rules and Agent Instructions.",
    { project_id, actor: acting, version, revision: version.describe("Revision you read"), artifact_id: z.string().optional(), template: DraftTemplate.shape.template }, (a) => answer(async () => workflows.setDraftTemplate(a.project_id, a.version, { revision: a.revision, artifactId: a.artifact_id, template: a.template }, (await me(a.project_id, a.actor, "administrator")).name)));
  server.tool("nomos_rename_workflow", "Name a workflow version, in force or not. The workflow itself does not change.",
    { project_id, actor: acting, version, name: WorkflowName.shape.name.describe("null: no name") }, (a) => answer(async () => workflows.rename(a.project_id, a.version, { name: a.name }, (await me(a.project_id, a.actor, "administrator")).name)));
  server.tool("nomos_delete_version", "Delete a workflow version for good, draft or published. The version in force and the default for new projects cannot be deleted.",
    { project_id, actor: acting, version }, (a) => answer(async () => workflows.deleteVersion(a.project_id, a.version, (await me(a.project_id, a.actor, "administrator")).name)));
  server.tool("nomos_publish_workflow", "Publish a draft as version X.Y.Z, higher than any before. It can never change after that; it is not in force until you activate it.",
    { project_id, actor: acting, version, revision: version.describe("Revision you read"), release: z.string().describe("X.Y.Z") }, (a) => answer(async () => workflows.publish(a.project_id, a.version, a.release, a.revision, (await me(a.project_id, a.actor, "administrator")).name)));
  server.tool("nomos_activate_workflow", "Put a workflow version in force: a draft, a published one or one that was in force before. It can never change after that.",
    { project_id, actor: acting, version, revision: version.describe("Revision you read"), idempotency_key: z.string().min(1).max(200).describe("Repeat the same key when retrying") }, (a) => answer(async () => activations.activate(a.project_id, a.version, a.revision, a.idempotency_key, (await me(a.project_id, a.actor, "administrator")).name)));
  server.tool("nomos_list_actors", "List the people and agents of a project and what each one may do.", { project_id }, (a) => answer(() => actors.get(a.project_id)));
  server.tool("nomos_save_actors", "Replace the list of people and agents of a project, with their permissions, the default actor of each item type and the default actor of each Task Execution Type. Read it with nomos_list_actors, change what you need and send everything back. It fails if the list changed after the revision you read.",
    { project_id, actor: acting, revision: version.describe("Revision you read"), actors: ActorDirectory.shape.actors, defaults: ActorDirectory.shape.defaults, executionDefaults: ActorDirectory.shape.executionDefaults },
    (a) => answer(async () => actors.save(a.project_id, { actors: a.actors, defaults: a.defaults, executionDefaults: a.executionDefaults }, a.revision, (await me(a.project_id, a.actor, "administrator")).name)));

  read("nomos_list_connector_projects", "List the projects of the Connector, to choose one to put under NOMOS.", () => projects.available());
  read("nomos_get_system_status", "Whether the database and the Connector are working. No password is ever in the answer.", () => system.status());
  read("nomos_list_agents", "List the agents registered in NOMOS and the projects each takes part in. No token or password is ever in the answer.", () => agents.list());
  read("nomos_list_templates", "The template library: every version of every template, and the card types that follow one.", () => templates.library());
  read("nomos_get_template_usage", "Where each template version is used.", () => templates.usage());
  read("nomos_get_retention", "How long deleted items are kept, and the ones that can still be restored.", () => retention.get());
  read("nomos_get_project_template", "The template new projects are created with, and its revision.", () => templates.get());
  read("nomos_get_default_workflow", "The workflow version new projects start with. null: the built-in one.", () => workflows.getDefault());
  read("nomos_get_notification_settings", "The wake texts and intervals.", () => notifications.settings());
  read("nomos_list_wakes", "The latest wakes reported by the clients, newest first.", () => notifications.wakes());
  projectRead("nomos_list_workflow_versions", "Every workflow version of a project, newest first, with status and revision.", (id) => workflows.versions(id));
  projectRead("nomos_list_story_statuses", "The Story statuses the Connector has right now.", (id) => projects.liveStoryStatuses(id));
  projectRead("nomos_get_drift", "How the Connector differs from the workflow in force. null: nothing is in force.", (id) => activations.drift(id));
  server.tool("nomos_get_activation_plan", "What putting a workflow version in force would change and what blocks it. It writes nothing.",
    { project_id, actor: acting, version }, (a) => answer(async () => { await me(a.project_id, a.actor, "read"); return activations.plan(a.project_id, a.version); }));
  server.tool("nomos_list_audit_events", "The history of a project, newest first. cursor: nextCursor of the page before.",
    { project_id, actor: acting, ...AuditFilter.shape }, (a) => answer(async () => {
      await me(a.project_id, a.actor, "read");
      return audit.list(a.project_id, AuditFilter.parse(a));
    }));

  server.tool("nomos_get_template", "Read one template version, to check what it says. Without version, the newest.", { id: z.string(), version: z.string().optional() }, (a) => answer(() => templates.version(a.id, a.version)));
  server.tool("nomos_search_templates", "The newest version of each template whose name, text or Agent Instructions have the words.", { query: z.string().describe("Words to look for; empty lists them all") }, (a) => answer(() => templates.search(a.query)));
  const changes = {
    id: z.string(), base_version: z.string().describe("The newest version, as you read it"), text: z.string().optional().describe("Template Text: each section is a **heading** on its own line with its instructions under it"),
    agent_instructions: TemplateChanges.shape.agentInstructions.describe("Guidance for the agent that writes. Left out: unchanged"),
    requirements: TemplateChanges.shape.requirements.describe("Requirement by heading. Left out: unchanged"),
    level: TemplateChanges.shape.level.describe("Kind of change. Left out: minor when headings changed, else patch"),
    version: TemplateChanges.shape.version.describe("A number chosen by hand, above the newest, in place of the calculated one. Left out: NOMOS calculates it from level"),
  };
  type Changes = z.output<z.ZodObject<typeof changes>>;
  const change = ({ base_version, text, agent_instructions, requirements, level, version }: Changes) => ({ baseVersion: base_version, text, agentInstructions: agent_instructions, requirements, level, version });
  server.tool("nomos_preview_template", "What nomos_revise_template would publish: validates, reconciles the field rules with the headings, says whether anything changed and the version number. It writes nothing.", changes, (a) => answer(() => templates.preview(a.id, change(a))));
  setting("nomos_revise_template", "Publish the changes to the newest version of a template as one new version. NOMOS calculates its number unless one is given. It fails if a newer version exists or nothing changed.", changes, (a) => templates.revise(a.id as string, change(a as Changes)));
  setting("nomos_create_template", "Create a template at version 1.0.0, or duplicate one with from. NOMOS gives it its id and a free name.", NewTemplate.shape, ({ type, name, from }) => templates.create({ type, name, from }));
  setting("nomos_rename_template", "Rename a template, on every version. from: the name you read.", { id: z.string(), name: z.string(), from: z.string() }, ({ id, name, from }) => templates.rename(id as string, { name, from }));
  setting("nomos_set_template_starts_round", "Say whether writing this template starts a new round.", { id: z.string(), starts_round: z.boolean() }, (a) => templates.setStartsRound(a.id as string, { startsRound: a.starts_round }));
  setting("nomos_delete_template", "Delete one version of a template, or the whole template when version is left out. It can be restored while retention keeps it. A template in use needs a replacement.",
    { id: z.string(), version: z.string().optional(), replacement: z.object({ id: z.string(), version: z.string() }).optional() }, (a) => templates.remove(a.id as string, a.version as string | undefined, a.replacement));
  setting("nomos_set_card_templates", "Choose the description template of each card type. null: none.", { cards: CardTemplates }, (a) => templates.setCards(a.cards));
  setting("nomos_save_project_template", "Replace the template new projects are created with. It fails if it changed after the revision you read.",
    { revision: version.describe("Revision you read"), template: ProjectTemplate }, (a) => templates.save(a.template, a.revision as number));
  setting("nomos_set_retention", "Set for how many days deleted items are kept.", { days: z.number().int().min(0).max(3650) }, (a) => retention.setDays({ days: a.days }));
  setting("nomos_restore_deleted_item", "Restore a deleted item, by the key nomos_get_retention lists.", { key: z.string() }, (a) => retention.restore(a.key as string));
  setting("nomos_clear_default_workflow", "New projects start with the built-in workflow again.", {}, () => workflows.clearDefault());
  setting("nomos_save_notification_settings", "Replace the wake texts and intervals.", { settings: NotificationSettings }, (a) => notifications.saveSettings(a.settings));
  setting("nomos_send_test_wake", "Send one test wake to an agent that has a notifier token.", { agent_id: z.string().min(1) }, (a) => notifications.test({ agentId: a.agent_id }));

  server.tool("nomos_set_default_workflow", "Make a workflow version of this project the one new projects start with. It needs the administrator permission in this project.",
    { project_id, actor: acting, version }, (a) => answer(async () => workflows.setDefault(a.project_id, a.version, (await me(a.project_id, a.actor, "administrator")).name)));
  server.tool("nomos_settle_execution", "Settle an UNCERTAIN move after looking at the Connector, once. It never writes in the Connector. It needs the administrator permission in this project.",
    { project_id, actor: acting, event_id: z.string().describe("Id of the audit event with result uncertain"), outcome: z.enum(["succeeded", "failed"]), note: z.string().describe("What you saw"), idempotency_key: z.string().min(1).max(200).describe("Repeat the same key when retrying") },
    (a) => answer(async () => executions.resolve(a.project_id, a.event_id, { outcome: a.outcome, note: a.note }, a.idempotency_key, (await me(a.project_id, a.actor, "administrator")).name)));
}
