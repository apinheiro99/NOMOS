import { z } from "zod";
import { Actor, ItemType, type ActorDirectory, type ConnectorStatus } from "./project.ts";
import { emptyWorkflow, type WorkflowDocument } from "./workflow.ts";

// What a new project is born with. It is data: the copy in the database is the one in force, DEFAULT_TEMPLATE only fills an empty one. A project
// receives its own copy, so changing the template never changes a project that exists.

const Item = z.object({ id: z.string().min(1), name: z.string().trim().min(1, "Give it a name").max(60), color: z.string().regex(/^#[0-9a-f]{6}$/i, "Choose a color") });
const Status = Item.extend({ closed: z.boolean() });
const unique = <T extends z.ZodType<{ name: string }>>(item: T) =>
  z.array(item).min(1, "Keep at least one").refine((list) => new Set(list.map((x) => x.name.trim().toLowerCase())).size === list.length, "Two items have the same name");

export const ProjectTemplate = z.object({
  /** Parts of the Connector project that are turned on. */
  modules: z.object({ backlog: z.boolean(), kanban: z.boolean(), epics: z.boolean(), issues: z.boolean(), wiki: z.boolean() }),
  /** The first status of each list is where a new card starts. The task statuses are also the States of the workflow. */
  taskStatuses: unique(Status.extend({ active: z.boolean(), x: z.number(), y: z.number() })),
  storyStatuses: unique(Status.extend({ archived: z.boolean() })),
  epicStatuses: unique(Status),
  issueStatuses: unique(Status),
  issueTypes: unique(Item),
  priorities: unique(Item),
  severities: unique(Item),
  /** Between task statuses, by id. */
  transitions: z.array(z.object({ from: z.string(), to: z.string(), ownerRequired: z.boolean() })),
  /** With an account, the actor also becomes a member of the Connector project. Without one, it acts through the account that creates the project. */
  actors: z.array(Actor.extend({ account: Actor.shape.account.nullable() })),
  defaultActor: z.string().nullable(),
}).refine((t) => t.transitions.every((x) => [x.from, x.to].every((id) => t.taskStatuses.some((s) => s.id === id))), { path: ["transitions"], message: "A transition points to a status that is not in the list" })
  .refine((t) => t.defaultActor === null || t.actors.some((a) => a.id === t.defaultActor), { path: ["defaultActor"], message: "The default actor is not in the list" });
export type ProjectTemplate = z.infer<typeof ProjectTemplate>;

export const StoredTemplate = z.object({ revision: z.number().int().positive(), template: ProjectTemplate });
export type StoredTemplate = z.infer<typeof StoredTemplate>;

const item = (name: string, color: string) => ({ id: name.toLowerCase().replaceAll(" ", "-"), name, color });
const open = (name: string, color: string) => ({ ...item(name, color), closed: false });
const closed = (name: string, color: string) => ({ ...item(name, color), closed: true });
const at = (x: number, y: number, active = false) => ({ x, y, active });
const moves = (from: string, ...targets: string[]) => targets.map((to) => ({ from, to, ownerRequired: ["in-progress", "validation", "done"].includes(to) }));

export const DEFAULT_TEMPLATE: ProjectTemplate = {
  modules: { backlog: true, kanban: true, epics: true, issues: true, wiki: true },
  taskStatuses: [
    { ...open("To Do", "#8B9DC3"), ...at(40, 120) }, { ...open("In Progress", "#F5A623"), ...at(340, 120, true) }, { ...open("Request", "#2D9CDB"), ...at(340, 360) },
    { ...open("Validation", "#8E6CCF"), ...at(640, 120) }, { ...open("Human Decision", "#D0021B"), ...at(640, 360) },
    { ...closed("Done", "#27AE60"), ...at(940, 120) }, { ...closed("Cancelled", "#95A5A6"), ...at(940, 360) },
  ],
  storyStatuses: [
    open("Ready", "#4A90D9"), open("In Progress", "#F5A623"), open("Validation", "#8E6CCF"), open("Human Decision", "#D0021B"), closed("Done", "#27AE60"), closed("Cancelled", "#95A5A6"),
  ].map((s) => ({ ...s, archived: s.id === "done" })),
  epicStatuses: [open("Proposed", "#59636F"), open("Active", "#4A90D9"), open("Blocked", "#E44057"), closed("Completed", "#27AE60"), closed("Archived", "#70728F")],
  issueStatuses: [
    open("New", "#94A3B8"), open("In progress", "#2563EB"), open("Ready for test", "#8B5CF6"), closed("Closed", "#16A34A"), open("Needs Info", "#F59E0B"), closed("Rejected", "#6B7280"), open("Postponed", "#64748B"),
  ],
  issueTypes: [item("Bug", "#E35D66"), item("Question", "#8064C8"), item("Enhancement", "#199C92")],
  priorities: [item("Low", "#64748B"), item("Normal", "#EAB308"), item("High", "#DC2626")],
  severities: [item("Minor", "#94A3B8"), item("Normal", "#3B82F6"), item("Important", "#EA580C"), item("Critical", "#B91C1C")],
  transitions: [
    ...moves("to-do", "in-progress", "human-decision", "cancelled"),
    ...moves("in-progress", "validation", "request", "human-decision", "to-do", "cancelled"),
    ...moves("request", "in-progress", "human-decision", "cancelled"),
    ...moves("validation", "done", "in-progress", "human-decision", "to-do", "cancelled"),
    ...moves("human-decision", "validation", "cancelled"),
  ],
  actors: [
    { id: "owner", name: "Product Owner", kind: "person", account: null, permissions: ["read", "execute", "administrator"] },
    { id: "claude", name: "Claude", kind: "agent", account: null, permissions: ["read", "execute"] },
    { id: "gpt", name: "GPT", kind: "agent", account: null, permissions: ["read", "execute"] },
  ],
  defaultActor: "claude",
};

/** The first draft of a project created from the template, tied to the statuses the Connector really has. */
export function templateWorkflow(template: ProjectTemplate, statuses: readonly ConnectorStatus[]): WorkflowDocument {
  return {
    ...emptyWorkflow(),
    states: template.taskStatuses.map((s, i) => ({
      id: s.id, name: s.name, initial: i === 0, terminal: s.closed, active: s.active, x: s.x, y: s.y, connectorStatus: statuses.find((c) => c.name === s.name)?.id ?? null,
    })),
    transitions: template.transitions.map(({ from, to, ownerRequired }) => ({
      id: `${from}--${to}`, from, to, effects: [], guards: ownerRequired ? [{ id: `${from}--${to}--owner`, pill: "owner-required", version: 1, params: {} }] : [],
    })),
  };
}

export const templateDirectory = ({ actors, defaultActor }: ProjectTemplate, account: string): ActorDirectory => ({
  revision: 1, actors: actors.map((a) => ({ ...a, account: a.account ?? account })), defaults: Object.fromEntries(ItemType.options.map((t) => [t, defaultActor])) as ActorDirectory["defaults"],
});
