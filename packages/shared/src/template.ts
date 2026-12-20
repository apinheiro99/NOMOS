import { z } from "zod";
import { PROJECT_SEED, WORKFLOW_SEED } from "./catalog.ts";
import { Actor, ExecutionType, ItemType, type ActorDirectory, type ConnectorStatus, cumulative } from "./project.ts";
import { WorkflowDocument, type WorkflowState } from "./workflow.ts";

// What a new project is born with, apart from its workflow: provisioning facts only. States, transitions, artifacts and card sections belong to the
// workflow and to nothing else. The template is data: the copy in the database is the one in force, DEFAULT_TEMPLATE, from templates/, only fills an empty one.

const Item = z.object({ id: z.string().min(1), name: z.string().trim().min(1, "Give it a name").max(60), color: z.string().regex(/^#[0-9a-f]{6}$/i, "Choose a color") });
const Status = Item.extend({ closed: z.boolean() });
const unique = <T extends z.ZodType<{ name: string }>>(item: T) =>
  z.array(item).min(1, "Keep at least one").refine((list) => new Set(list.map((x) => x.name.trim().toLowerCase())).size === list.length, "Two items have the same name");

export const ProjectTemplate = z.object({
  /** Parts of the Connector project that are turned on. */
  modules: z.object({ backlog: z.boolean(), kanban: z.boolean(), epics: z.boolean(), issues: z.boolean(), wiki: z.boolean() }),
  epicStatuses: unique(Status),
  issueStatuses: unique(Status),
  issueTypes: unique(Item),
  priorities: unique(Item),
  severities: unique(Item),
  /** With an account, the actor also becomes a member of the Connector project. Without one, it acts through the account that creates the project. */
  actors: z.array(Actor.extend({ account: Actor.shape.account.nullable() })),
  defaultActor: z.string().nullable(),
  /** The actor of each Execution Type a new project starts with. A type left out starts with the default actor. */
  executionDefaults: z.partialRecord(ExecutionType, z.string().nullable()).optional(),
})
  .refine((t) => t.defaultActor === null || t.actors.some((a) => a.id === t.defaultActor), { path: ["defaultActor"], message: "The default actor is not in the list" })
  .refine((t) => Object.values(t.executionDefaults ?? {}).every((id) => id == null || t.actors.some((a) => a.id === id)), { path: ["executionDefaults"], message: "An Execution Type default actor is not in the list" });
export type ProjectTemplate = z.infer<typeof ProjectTemplate>;

export const StoredTemplate = z.object({ revision: z.number().int().positive(), template: ProjectTemplate });
export type StoredTemplate = z.infer<typeof StoredTemplate>;

export const DEFAULT_TEMPLATE: ProjectTemplate = ProjectTemplate.parse(PROJECT_SEED);

/** The workflow a new project is born with while no version was chosen as the default. */
export const DEFAULT_WORKFLOW: WorkflowDocument = WorkflowDocument.parse(WORKFLOW_SEED);

/** A copy of a workflow with each State tied to the Connector status of the same name; a status the project does not have stays untied. */
export function bindStates(document: WorkflowDocument, statuses: readonly ConnectorStatus[] = [], storyStatuses: readonly ConnectorStatus[] = []): WorkflowDocument {
  const find = (s: WorkflowState) => (s.itemType === "story" ? storyStatuses : statuses).find((c) => c.name === s.name)?.id ?? null;
  return { ...structuredClone(document), states: document.states.map((s) => ({ ...s, connectorStatus: find(s) })) };
}

export const templateDirectory = ({ actors, defaultActor, executionDefaults = {} }: ProjectTemplate, account: string): ActorDirectory => ({
  revision: 1, actors: actors.map((a) => ({ ...a, account: a.account ?? account, permissions: cumulative(a.permissions) })), defaults: Object.fromEntries([...ItemType.options, "epic"].map((t) => [t, defaultActor])) as ActorDirectory["defaults"],
  executionDefaults: Object.fromEntries(ExecutionType.options.map((t) => [t, executionDefaults[t] === undefined ? defaultActor : executionDefaults[t]])) as ActorDirectory["executionDefaults"],
});

/** A workflow with Tasks and no Stories flow gets the one of DEFAULT_WORKFLOW; any other comes back as it is. */
export function withStoryFlow(document: WorkflowDocument, storyStatuses: readonly ConnectorStatus[] = []): WorkflowDocument {
  const of = new Set(document.states.map((s) => s.itemType));
  if (!of.has("task") || of.has("story")) return document;
  const states = bindStates(DEFAULT_WORKFLOW, [], storyStatuses).states.filter((s) => s.itemType === "story");
  const ids = new Set(states.map((s) => s.id));
  const transitions = DEFAULT_WORKFLOW.transitions.filter((t) => ids.has(t.from));
  const asked = new Set(transitions.flatMap((t) => [...t.guards, ...t.effects]).map((u) => u.params.artifact));
  const artifacts = DEFAULT_WORKFLOW.artifacts.filter((a) => asked.has(a.id) && !document.artifacts.some((x) => x.id === a.id));
  return structuredClone({ ...document, states: [...document.states, ...states], transitions: [...document.transitions, ...transitions], artifacts: [...document.artifacts, ...artifacts] });
}
