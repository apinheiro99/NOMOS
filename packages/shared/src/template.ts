import { z } from "zod";
import { ArtifactModels, CardSections, CARD_SECTIONS, type ArtifactModel } from "./artifacts.ts";
import { Actor, ItemType, type ActorDirectory, type ConnectorStatus } from "./project.ts";
import { DEFAULT_ACTOR } from "./pills.ts";
import { emptyWorkflow, type PillUse, type WorkflowDocument } from "./workflow.ts";

// What a new project is born with. It is data: the copy in the database is the one in force, DEFAULT_TEMPLATE only fills an empty one. A project
// receives its own copy, so changing the template never changes a project that exists.

const Item = z.object({ id: z.string().min(1), name: z.string().trim().min(1, "Give it a name").max(60), color: z.string().regex(/^#[0-9a-f]{6}$/i, "Choose a color") });
const Status = Item.extend({ closed: z.boolean() });
const unique = <T extends z.ZodType<{ name: string }>>(item: T) =>
  z.array(item).min(1, "Keep at least one").refine((list) => new Set(list.map((x) => x.name.trim().toLowerCase())).size === list.length, "Two items have the same name");

/** Between statuses of one list, by id. `receiver` is who gets the card with the move: an actor id, DEFAULT_ACTOR, or null to keep the assignee. */
const Move = z.object({ from: z.string(), to: z.string(), ownerRequired: z.boolean(), artifact: z.string().nullable(), receiver: z.string().nullable(), /** Actor id that alone may take it. */ actor: z.string().nullable().optional(), /** Blocked state the move leaves the card in; absent keeps it. */ blocked: z.boolean().optional(),
  /** Artifact whose Recipient actor receives the card, by id. Replaces receiver. */ recipient: z.string().optional(),
  /** Artifact model whose latest author receives the card back, by id. Replaces receiver. */ returnsTo: z.string().optional(),
  /** Story moves only: every Task of the Story must be closed (the guard Tasks Closed). */ tasksClosed: z.boolean().optional() });

export const ProjectTemplate = z.object({
  /** Parts of the Connector project that are turned on. */
  modules: z.object({ backlog: z.boolean(), kanban: z.boolean(), epics: z.boolean(), issues: z.boolean(), wiki: z.boolean() }),
  /** The first status of each list is where a new card starts. The task statuses are also the States of the workflow. */
  taskStatuses: unique(Status.extend({ active: z.boolean(), x: z.number(), y: z.number() })),
  /** Like the task statuses, they are States of the workflow: `active` is a Story that has started. */
  storyStatuses: unique(Status.extend({ archived: z.boolean(), active: z.boolean().default(false), x: z.number().default(0), y: z.number().default(0) })),
  epicStatuses: unique(Status),
  issueStatuses: unique(Status),
  issueTypes: unique(Item),
  priorities: unique(Item),
  severities: unique(Item),
  /** Between task statuses. */
  transitions: z.array(Move),
  /** Between story statuses. Templates saved before Stories were governed have none. */
  storyTransitions: z.array(Move).default([]),
  /** What an agent writes to make a move. A transition names the one it asks for, by id. */
  artifacts: ArtifactModels,
  /** The sections of the description of every card (the Card Contract). A new project starts with these. */
  cardSections: CardSections,
  /** With an account, the actor also becomes a member of the Connector project. Without one, it acts through the account that creates the project. */
  actors: z.array(Actor.extend({ account: Actor.shape.account.nullable() })),
  defaultActor: z.string().nullable(),
}).refine((t) => t.transitions.every((x) => [x.from, x.to].every((id) => t.taskStatuses.some((s) => s.id === id))) && t.storyTransitions.every((x) => [x.from, x.to].every((id) => t.storyStatuses.some((s) => s.id === id))), { path: ["transitions"], message: "A transition points to a status that is not in the list" })
  .refine((t) => [...t.transitions, ...t.storyTransitions].every((x) => x.artifact === null || t.artifacts.some((a) => a.id === x.artifact)), { path: ["artifacts"], message: "A transition asks for an artifact that is not in the list" })
  .refine((t) => [...t.transitions, ...t.storyTransitions].every((x) => [x.recipient, x.returnsTo].every((id) => id === undefined || t.artifacts.some((a) => a.id === id))), { path: ["artifacts"], message: "A transition routes the card by an artifact that is not in the list" })
  .refine((t) => [...t.transitions, ...t.storyTransitions].every((x) => x.receiver === null || x.receiver === DEFAULT_ACTOR || t.actors.some((a) => a.id === x.receiver)), { path: ["transitions"], message: "A transition hands the card to an actor that is not in the list" })
  .refine((t) => [...t.transitions, ...t.storyTransitions].every((x) => x.actor == null || x.actor === DEFAULT_ACTOR || t.actors.some((a) => a.id === x.actor)), { path: ["transitions"], message: "A transition is reserved to an actor that is not in the list" })
  .refine((t) => t.defaultActor === null || t.actors.some((a) => a.id === t.defaultActor), { path: ["defaultActor"], message: "The default actor is not in the list" });
export type ProjectTemplate = z.infer<typeof ProjectTemplate>;

export const StoredTemplate = z.object({ revision: z.number().int().positive(), template: ProjectTemplate });
export type StoredTemplate = z.infer<typeof StoredTemplate>;

const item = (name: string, color: string) => ({ id: name.toLowerCase().replaceAll(" ", "-"), name, color });
const open = (name: string, color: string) => ({ ...item(name, color), closed: false });
const closed = (name: string, color: string) => ({ ...item(name, color), closed: true });
const at = (x: number, y: number, active = false) => ({ x, y, active });
const moves = (from: string, targets: Record<string, string | null>) => Object.entries(targets).map(([to, artifact]) => ({ from, to, ownerRequired: ["in-progress", "validation", "done"].includes(to), artifact, receiver: to === "human-decision" ? "owner" : ["done", "cancelled"].includes(to) ? null : DEFAULT_ACTOR }));
/** Moves out of Human Decision: only the Product Owner takes them, and the card is no longer blocked. */
const decided = <T extends object>(list: T[]) => list.map((m) => ({ ...m, actor: "owner", blocked: false }));
const artifact = (name: string, version: string, sections: string[], answers: string[] = [], startsRound = false): ArtifactModel => ({ id: name.toLowerCase().replaceAll(" ", "-"), name, version, startsRound, answers, sections });
/** Moves of a Story: nobody owns it, no card is handed over, and closing it needs every Task closed. */
const storyMoves = (from: string, targets: Record<string, string | null>) => Object.entries(targets).map(([to, artifact]) => ({ from, to, ownerRequired: false, artifact, receiver: null, ...(["validation", "done"].includes(to) && from !== "human-decision" ? { tasksClosed: true } : {}) }));
/** A request names its recipient; whoever answers it sends the card back to whoever asked. */
const routed = (list: ReturnType<typeof moves>, to: string, route: { recipient: string } | { returnsTo: string }) => list.map((m) => (m.to === to ? { ...m, receiver: null, ...route } : m));
const BLUEPRINTS = ["implementation-blueprint", "correction-blueprint"];

export const DEFAULT_TEMPLATE: ProjectTemplate = {
  modules: { backlog: true, kanban: true, epics: true, issues: true, wiki: true },
  taskStatuses: [
    { ...open("To Do", "#8B9DC3"), ...at(40, 120) }, { ...open("In Progress", "#F5A623"), ...at(340, 120, true) }, { ...open("Request", "#2D9CDB"), ...at(340, 360) },
    { ...open("Validation", "#8E6CCF"), ...at(640, 120) }, { ...open("Human Decision", "#D0021B"), ...at(640, 360) },
    { ...closed("Done", "#27AE60"), ...at(940, 120) }, { ...closed("Cancelled", "#95A5A6"), ...at(940, 360) },
  ],
  storyStatuses: [
    { ...open("Ready", "#4A90D9"), ...at(40, 600) }, { ...open("In Progress", "#F5A623"), ...at(340, 600, true) }, { ...open("Validation", "#8E6CCF"), ...at(640, 600) },
    { ...open("Human Decision", "#D0021B"), ...at(640, 840) }, { ...closed("Done", "#27AE60"), ...at(940, 600) }, { ...closed("Cancelled", "#95A5A6"), ...at(940, 840) },
  ].map((s) => ({ ...s, archived: s.id === "done" })),
  epicStatuses: [open("Proposed", "#59636F"), open("Active", "#4A90D9"), open("Blocked", "#E44057"), closed("Completed", "#27AE60"), closed("Archived", "#70728F")],
  issueStatuses: [
    open("New", "#94A3B8"), open("In progress", "#2563EB"), open("Ready for test", "#8B5CF6"), closed("Closed", "#16A34A"), open("Needs Info", "#F59E0B"), closed("Rejected", "#6B7280"), open("Postponed", "#64748B"),
  ],
  issueTypes: [item("Bug", "#E35D66"), item("Question", "#8064C8"), item("Enhancement", "#199C92")],
  priorities: [item("Low", "#64748B"), item("Normal", "#EAB308"), item("High", "#DC2626")],
  severities: [item("Minor", "#94A3B8"), item("Normal", "#3B82F6"), item("Important", "#EA580C"), item("Critical", "#B91C1C")],
  transitions: [
    ...moves("to-do", { "in-progress": "implementation-blueprint", "human-decision": "human-decision-request", cancelled: null }),
    ...routed(moves("in-progress", { validation: "execution-handoff", request: "workflow-request", "human-decision": "human-decision-request", "to-do": "blocker-report", cancelled: null }), "request", { recipient: "workflow-request" }),
    ...routed(moves("request", { "in-progress": "request-resume", "human-decision": "human-decision-request", cancelled: null }), "in-progress", { returnsTo: "workflow-request" }),
    ...moves("validation", { done: "validation-approval", "in-progress": "correction-blueprint", "human-decision": "human-decision-request", "to-do": "blocker-report", cancelled: null }),
    ...decided(moves("human-decision", { validation: "human-decision-resolution", cancelled: "human-decision-resolution" })),
  ],
  // Story Start, Story Readiness Promotion (taken by NOMOS when the last Task closes) and Story Validation Approval, as in the previous Taiga MCP.
  storyTransitions: [
    ...storyMoves("ready", { "in-progress": null, "human-decision": "human-decision-request", cancelled: null }),
    ...storyMoves("in-progress", { validation: "story-readiness", "human-decision": "human-decision-request", cancelled: null }),
    ...storyMoves("validation", { done: "validation-approval", "in-progress": "correction-blueprint", "human-decision": "human-decision-request", cancelled: null }),
    ...decided(storyMoves("human-decision", { validation: "human-decision-resolution", cancelled: "human-decision-resolution" })),
  ],
  cardSections: CARD_SECTIONS,
  artifacts: [
    artifact("Implementation Blueprint", "1.2.0", ["Objective", "Verified baseline", "Execution context", "Problem model", "Binding contracts", "Architecture / owners", "Files / interfaces", "Invariants", "Risks / traps", "Focused test matrix", "External proof plan", "Evidence expected at handoff", "Operational steps and gates", "Prohibited actions", "Stop condition", "Open questions"], [], true),
    artifact("Execution Handoff", "1.1.0", ["Branch", "Commits", "Implementation", "Files changed", "Focused tests", "Typecheck", "Knowledge sources consulted", "Runtime / migration evidence", "External proof results", "Migrations / service actions", "Deviations", "Known limits", "Bug hunt", "Unrelated findings", "Prohibited actions not performed", "Working tree notes"], BLUEPRINTS),
    artifact("Validation Approval", "1.0.0", ["Commits validated", "Cumulative diff review", "Contracts rechecked", "Owners rechecked", "Tests verified", "Runtime evidence verified", "Regression hunt", "Issues created", "Known limits", "PO gates not run", "Verdict"], [...BLUEPRINTS, "execution-handoff"]),
    artifact("Correction Blueprint", "1.1.0", ["Objective", "Verified baseline", "Execution context", "Problem model", "Cumulative audit scope", "Binding contracts", "Architecture / owners", "Implementation scope", "Files / interfaces", "Invariants", "Unchanged verified invariants", "Risks / traps", "Focused test matrix", "Cumulative revalidation matrix", "Evidence expected at handoff", "Operational steps and gates", "Prohibited actions", "Stop condition", "Open questions"], [...BLUEPRINTS, "execution-handoff"], true),
    artifact("Workflow Request", "1.1.0", ["Recipient actor", "Question", "Context / evidence"], BLUEPRINTS),
    artifact("Request Resume", "1.0.0", ["Applied answer", "Blueprint deviation"], ["workflow-request"]),
    artifact("Human Decision Request", "1.0.0", ["Decision needed", "Context / evidence", "Options"], BLUEPRINTS),
    artifact("Human Decision Resolution", "1.0.0", ["Decision", "Rationale"], ["human-decision-request"]),
    // The only fact NOMOS writes by itself: no model, no effort, no test or acceptance claim.
    artifact("Story Readiness", "1.0.0", ["Story", "Tasks"]),
    artifact("Blocker Report", "1.0.0", ["Finding", "Evidence", "Blocked note", "Issue reference", "Required predecessor work"], [...BLUEPRINTS, "execution-handoff"]),
  ],
  actors: [
    { id: "owner", name: "Product Owner", kind: "person", account: null, permissions: ["read", "execute", "administrator"] },
    { id: "claude", name: "Claude", kind: "agent", account: null, permissions: ["read", "execute"] },
    { id: "gpt", name: "GPT", kind: "agent", account: null, permissions: ["read", "execute"] },
  ],
  defaultActor: "claude",
};

/** The id of a Story State in the workflow document: a Story status and a task status may share an id in the template. */
const storyState = (id: string) => `story-${id}`;

/** The first draft of a project created from the template, tied to the statuses the Connector really has. */
export function templateWorkflow(template: ProjectTemplate, statuses: readonly ConnectorStatus[], storyStatuses: readonly ConnectorStatus[] = []): WorkflowDocument {
  const transitions = (list: ProjectTemplate["transitions"], id: (status: string) => string) => list.map(({ from, to, ownerRequired, artifact, receiver, actor, blocked, recipient, returnsTo, tasksClosed }) => ({
    id: `${id(from)}--${id(to)}`, from: id(from), to: id(to),
    effects: [
      receiver !== null && { id: `${id(from)}--${id(to)}--receiver`, pill: "assign-actor", version: 1, params: { actor: receiver } as PillUse["params"] },
      recipient !== undefined && { id: `${id(from)}--${id(to)}--recipient`, pill: "assign-recipient", version: 1, params: { artifact: recipient } as PillUse["params"] },
      returnsTo !== undefined && { id: `${id(from)}--${id(to)}--author`, pill: "assign-author", version: 1, params: { artifact: returnsTo } as PillUse["params"] },
      blocked !== undefined && { id: `${id(from)}--${id(to)}--blocked`, pill: "set-blocked", version: 1, params: { value: String(blocked) } as PillUse["params"] },
    ].filter((e) => e !== false),
    guards: [
      ownerRequired && { id: `${id(from)}--${id(to)}--owner`, pill: "owner-required", version: 1, params: {} as PillUse["params"] },
      actor != null && { id: `${id(from)}--${id(to)}--actor`, pill: "actor-required", version: 1, params: { actor } as PillUse["params"] },
      tasksClosed === true && { id: `${id(from)}--${id(to)}--tasks`, pill: "tasks-closed", version: 1, params: {} as PillUse["params"] },
      artifact !== null && { id: `${id(from)}--${id(to)}--artifact`, pill: "artifact-required", version: 1, params: { artifact } as PillUse["params"] },
    ].filter((g) => g !== false),
  }));
  return {
    ...emptyWorkflow(),
    states: [
      ...template.taskStatuses.map((s, i) => ({
        id: s.id, itemType: "task" as const, name: s.name, initial: i === 0, terminal: s.closed, active: s.active, x: s.x, y: s.y, connectorStatus: statuses.find((c) => c.name === s.name)?.id ?? null,
      })),
      ...template.storyStatuses.map((s, i) => ({
        id: storyState(s.id), itemType: "story" as const, name: s.name, initial: i === 0, terminal: s.closed, active: s.active, x: s.x, y: s.y, connectorStatus: storyStatuses.find((c) => c.name === s.name)?.id ?? null,
      })),
    ],
    transitions: [...transitions(template.transitions, (id) => id), ...transitions(template.storyTransitions, storyState)],
    artifacts: template.artifacts,
    cardSections: template.cardSections,
  };
}

export const templateDirectory = ({ actors, defaultActor }: ProjectTemplate, account: string): ActorDirectory => ({
  revision: 1, actors: actors.map((a) => ({ ...a, account: a.account ?? account })), defaults: Object.fromEntries(ItemType.options.map((t) => [t, defaultActor])) as ActorDirectory["defaults"],
});
