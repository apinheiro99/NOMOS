import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ActorDirectory, ArtifactInput, GovernedItem, ItemType, NewProject, WorkflowDocument, WorkflowName, type Permission } from "@nomos/shared";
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

export function registerNomosTools(server: McpServer, { projects, workflows, actors, activations, executions, simulate, notifications }: UseCases, caller?: string, agent?: string): void {
  /** The agent that acts: the holder of the token. Only the shared token leaves it to the request. */
  const me = async (projectId: string, named: string | undefined, permission?: Permission) => {
    const name = caller ?? named;
    if (!name) throw new Problem(422, "actor-required", "Who are you?", "The shared token does not say who calls. Send actor with your name, or use your own token.");
    const actor = await actors.agent(projectId, name, permission);
    if (named && (await actors.agent(projectId, named)).id !== actor.id) throw new Problem(403, "not-you", "This is not you", `Your token is the one of ${actor.name}. Leave actor out: you act as ${actor.name}.`);
    return actor;
  };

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
  server.tool("nomos_save_draft", "Replace the document of a workflow draft. It fails if the draft changed after the revision you read: read it again and redo your change.",
    { project_id, actor: acting, version, revision: version.describe("Revision you read"), document: WorkflowDocument }, (a) => answer(async () => workflows.saveDraft(a.project_id, a.version, a.document, a.revision, (await me(a.project_id, a.actor, "administrator")).name)));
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
}
