import { z } from "zod";
import { CARD_SECTIONS, type ArtifactModel } from "./artifacts.ts";
import { Actor, ItemType, type ActorDirectory, type ConnectorStatus } from "./project.ts";
import { DEFAULT_ACTOR } from "./pills.ts";
import { emptyWorkflow, type PillUse, type WorkflowDocument, type WorkflowState } from "./workflow.ts";

// What a new project is born with, apart from its workflow: provisioning facts only. States, transitions, artifacts and card sections belong to the
// workflow and to nothing else. The template is data: the copy in the database is the one in force, DEFAULT_TEMPLATE only fills an empty one.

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
})
  .refine((t) => t.defaultActor === null || t.actors.some((a) => a.id === t.defaultActor), { path: ["defaultActor"], message: "The default actor is not in the list" });
export type ProjectTemplate = z.infer<typeof ProjectTemplate>;

export const StoredTemplate = z.object({ revision: z.number().int().positive(), template: ProjectTemplate });
export type StoredTemplate = z.infer<typeof StoredTemplate>;

const item = (name: string, color: string) => ({ id: name.toLowerCase().replaceAll(" ", "-"), name, color });
const open = (name: string, color: string) => ({ ...item(name, color), closed: false });
const closed = (name: string, color: string) => ({ ...item(name, color), closed: true });
export const DEFAULT_TEMPLATE: ProjectTemplate = {
  modules: { backlog: true, kanban: true, epics: true, issues: true, wiki: true },
  epicStatuses: [open("Proposed", "#59636F"), open("Active", "#4A90D9"), open("Blocked", "#E44057"), closed("Completed", "#27AE60"), closed("Archived", "#70728F")],
  issueStatuses: [
    open("New", "#94A3B8"), open("In progress", "#2563EB"), open("Ready for test", "#8B5CF6"), closed("Closed", "#16A34A"), open("Needs Info", "#F59E0B"), closed("Rejected", "#6B7280"), open("Postponed", "#64748B"),
  ],
  issueTypes: [item("Bug", "#E35D66"), item("Question", "#8064C8"), item("Enhancement", "#199C92")],
  priorities: [item("Low", "#64748B"), item("Normal", "#EAB308"), item("High", "#DC2626")],
  severities: [item("Minor", "#94A3B8"), item("Normal", "#3B82F6"), item("Important", "#EA580C"), item("Critical", "#B91C1C")],
  actors: [
    { id: "owner", name: "Product Owner", kind: "person", account: null, permissions: ["read", "execute", "administrator"] },
    { id: "claude", name: "Claude", kind: "agent", account: null, permissions: ["read", "execute"] },
    { id: "gpt", name: "GPT", kind: "agent", account: null, permissions: ["read", "execute"] },
  ],
  defaultActor: "claude",
};

type Move = { from: string; to: string; ownerRequired: boolean; artifact: string | null; receiver: string | null; actor?: string; blocked?: boolean; recipient?: string; returnsTo?: string; tasksClosed?: boolean };
const moves = (from: string, targets: Record<string, string | null>) => Object.entries(targets).map(([to, artifact]) => ({ from, to, ownerRequired: ["in-progress", "validation", "done"].includes(to), artifact, receiver: to === "human-decision" ? "owner" : ["done", "cancelled"].includes(to) ? null : DEFAULT_ACTOR }));
/** Moves out of Human Decision: only the Product Owner takes them, and the card is no longer blocked. */
const decided = <T extends object>(list: T[]) => list.map((m) => ({ ...m, actor: "owner", blocked: false }));
const artifact = (name: string, version: string, sections: string[], answers: string[] = [], startsRound = false): ArtifactModel => ({ id: name.toLowerCase().replaceAll(" ", "-"), name, version, startsRound, answers, sections });
/** Moves of a Story: nobody owns it, no card is handed over, and closing it needs every Task closed. */
const storyMoves = (from: string, targets: Record<string, string | null>) => Object.entries(targets).map(([to, artifact]) => ({ from, to, ownerRequired: false, artifact, receiver: null, ...(["validation", "done"].includes(to) && from !== "human-decision" ? { tasksClosed: true } : {}) }));
/** A request names its recipient; whoever answers it sends the card back to whoever asked. */
const routed = (list: ReturnType<typeof moves>, to: string, route: { recipient: string } | { returnsTo: string }) => list.map((m) => (m.to === to ? { ...m, receiver: null, ...route } : m));
const BLUEPRINTS = ["implementation-blueprint", "correction-blueprint"];

/** The id of a Story State in the workflow document: a Story and a Task State may share a name. */
const storyState = (name: string) => `story-${slug(name)}`;
const slug = (name: string) => name.toLowerCase().replaceAll(" ", "-");

const state = (itemType: "task" | "story", name: string, color: string, x: number, y: number, flags: { initial?: boolean; active?: boolean; terminal?: boolean } = {}): WorkflowState => ({
  id: itemType === "task" ? slug(name) : storyState(name), itemType, name, color, initial: false, terminal: false, active: false, ...flags, connectorStatus: null, x, y,
});

const toTransitions = (list: Move[], id: (status: string) => string) => list.map(({ from, to, ownerRequired, artifact, receiver, actor, blocked, recipient, returnsTo, tasksClosed }) => ({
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

/** The workflow a new project is born with while no version was chosen as the default. */
export const DEFAULT_WORKFLOW: WorkflowDocument = {
  ...emptyWorkflow(),
  states: [
    state("task", "To Do", "#8B9DC3", 40, 120, { initial: true }), state("task", "In Progress", "#F5A623", 340, 120, { active: true }), state("task", "Request", "#2D9CDB", 340, 360),
    state("task", "Validation", "#8E6CCF", 640, 120), state("task", "Human Decision", "#D0021B", 640, 360),
    state("task", "Done", "#27AE60", 940, 120, { terminal: true }), state("task", "Cancelled", "#95A5A6", 940, 360, { terminal: true }),
    state("story", "Ready", "#4A90D9", 40, 600, { initial: true }), state("story", "In Progress", "#F5A623", 340, 600, { active: true }), state("story", "Validation", "#8E6CCF", 640, 600),
    state("story", "Human Decision", "#D0021B", 640, 840), state("story", "Done", "#27AE60", 940, 600, { terminal: true }), state("story", "Cancelled", "#95A5A6", 940, 840, { terminal: true }),
  ],
  transitions: [
    ...toTransitions([
    ...moves("to-do", { "in-progress": "implementation-blueprint", "human-decision": "human-decision-request", cancelled: null }),
    ...routed(moves("in-progress", { validation: "execution-handoff", request: "workflow-request", "human-decision": "human-decision-request", "to-do": "blocker-report", cancelled: null }), "request", { recipient: "workflow-request" }),
    ...routed(moves("request", { "in-progress": "request-resume", "human-decision": "human-decision-request", cancelled: null }), "in-progress", { returnsTo: "workflow-request" }),
    ...moves("validation", { done: "validation-approval", "in-progress": "correction-blueprint", "human-decision": "human-decision-request", "to-do": "blocker-report", cancelled: null }),
    ...decided(moves("human-decision", { validation: "human-decision-resolution", cancelled: "human-decision-resolution" })),
    ], (id) => id),
    // Story Start, Story Readiness Promotion (taken by NOMOS when the last Task closes) and Story Validation Approval, as in the previous Taiga MCP.
    ...toTransitions([
    ...storyMoves("ready", { "in-progress": null, "human-decision": "human-decision-request", cancelled: null }),
    ...storyMoves("in-progress", { validation: "story-readiness", "human-decision": "human-decision-request", cancelled: null }),
    ...storyMoves("validation", { done: "validation-approval", "in-progress": "correction-blueprint", "human-decision": "human-decision-request", cancelled: null }),
    ...decided(storyMoves("human-decision", { validation: "human-decision-resolution", cancelled: "human-decision-resolution" })),
    ], (id) => `story-${id}`),
  ],
  artifacts: [
    artifact("Implementation Blueprint", "1.3.0", ["Objective", "Verified baseline", "Execution context", "Problem model", "Binding contracts", "Architecture / owners", "Files / interfaces", "Invariants", "Risks / traps", "TDD knowledge check", "TDD test plan", "External proof plan", "Evidence expected at handoff", "Operational steps and gates", "Prohibited actions", "Stop condition", "Open questions"], [], true),
    artifact("Execution Handoff", "1.2.0", ["Branch", "Commits", "Implementation", "Files changed", "TDD RED", "TDD GREEN", "TDD REFACTOR", "Final verification", "Typecheck", "Knowledge sources consulted", "Runtime / migration evidence", "External proof results", "Migrations / service actions", "Deviations", "Known limits", "Bug hunt", "Unrelated findings", "Prohibited actions not performed", "Working tree notes"], BLUEPRINTS),
    artifact("Validation Approval", "1.0.0", ["Commits validated", "Cumulative diff review", "Contracts rechecked", "Owners rechecked", "Tests verified", "Runtime evidence verified", "Regression hunt", "Issues created", "Known limits", "PO gates not run", "Verdict"], [...BLUEPRINTS, "execution-handoff"]),
    artifact("Correction Blueprint", "1.2.0", ["Objective", "Verified baseline", "Execution context", "Problem model", "Cumulative audit scope", "Binding contracts", "Architecture / owners", "Implementation scope", "Files / interfaces", "Invariants", "Unchanged verified invariants", "Risks / traps", "TDD knowledge check", "TDD test plan", "Cumulative revalidation matrix", "Evidence expected at handoff", "Operational steps and gates", "Prohibited actions", "Stop condition", "Open questions"], [...BLUEPRINTS, "execution-handoff"], true),
    artifact("Workflow Request", "1.1.0", ["Recipient actor", "Question", "Context / evidence"], BLUEPRINTS),
    artifact("Request Resume", "1.0.0", ["Applied answer", "Blueprint deviation"], ["workflow-request"]),
    artifact("Human Decision Request", "1.0.0", ["Decision needed", "Context / evidence", "Options"], BLUEPRINTS),
    artifact("Human Decision Resolution", "1.0.0", ["Decision", "Rationale"], ["human-decision-request"]),
    // The only fact NOMOS writes by itself: no model, no effort, no test or acceptance claim.
    artifact("Story Readiness", "1.0.0", ["Story", "Tasks"]),
    artifact("Blocker Report", "1.0.0", ["Finding", "Evidence", "Blocked note", "Issue reference", "Required predecessor work"], [...BLUEPRINTS, "execution-handoff"]),
  ],
  cardSections: CARD_SECTIONS,
};

/** A copy of a workflow with each State tied to the Connector status of the same name; a status the project does not have stays untied. */
export function bindStates(document: WorkflowDocument, statuses: readonly ConnectorStatus[] = [], storyStatuses: readonly ConnectorStatus[] = []): WorkflowDocument {
  const find = (s: WorkflowState) => (s.itemType === "story" ? storyStatuses : statuses).find((c) => c.name === s.name)?.id ?? null;
  return { ...structuredClone(document), states: document.states.map((s) => ({ ...s, connectorStatus: find(s) })) };
}

export const templateDirectory = ({ actors, defaultActor }: ProjectTemplate, account: string): ActorDirectory => ({
  revision: 1, actors: actors.map((a) => ({ ...a, account: a.account ?? account })), defaults: Object.fromEntries(ItemType.options.map((t) => [t, defaultActor])) as ActorDirectory["defaults"],
});
