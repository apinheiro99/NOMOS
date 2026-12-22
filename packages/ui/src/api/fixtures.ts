import { STATE_COLOR,
  DEFAULT_ACTOR, emptyDirectory, emptyWorkflow, type ActorDirectory, type AuditEvent, type ConnectorProject, type ConnectorStatus, type Drift, type PillUse,
  type Project, type SystemStatus, type WorkflowDocument, type WorkflowState, type WorkflowVersion, } from "@nomos/shared";

// Example data. Names of people and agents live here only: no logic anywhere depends on them.

export type ProjectData = {
  project: Project;
  /** What the Connector has now. */
  statuses: ConnectorStatus[];
  storyStatuses: ConnectorStatus[];
  versions: WorkflowVersion[];
  lastDeleted?: number;
  directory: ActorDirectory;
  audit: AuditEvent[];
  drift: Drift | null;
};

export const CAPABILITIES = ["work_item.read", "work_item.assign", "work_item.comment", "work_item.block", "workflow.status"];

export const SYSTEM: SystemStatus = {
  database: { status: "ok", detail: "Example data in memory" },
  connector: {
    id: "taiga",
    name: "Taiga",
    status: "ok",
    detail: "Connected",
    url: "https://taiga.example.com",
    username: "nomos",
    capabilities: CAPABILITIES,
  },
};

const status = (id: string, name: string, closed = false): ConnectorStatus => ({ id, name, closed });
const STATUSES = [status("new", "New"), status("doing", "Doing"), status("review", "Review"), status("closed", "Closed", true)];

export const AVAILABLE: ConnectorProject[] = [
  { id: "website", name: "Website redesign", statuses: STATUSES },
  { id: "mobile", name: "Mobile app", statuses: [status("todo", "To Do"), status("progress", "In Progress"), status("done", "Done", true)] },
];

const state = (id: string, name: string, x: number, y: number, flags: Partial<WorkflowState> = {}): WorkflowState => ({
  id, itemType: "task", name, color: STATE_COLOR, x, y, initial: false, terminal: false, active: false, connectorStatus: id, ...flags,
});
const guard = (id: string): PillUse => ({ id, pill: "owner-required", version: 1, params: {} });
const assign = (id: string, actor: string): PillUse => ({ id, pill: "assign-actor", version: 1, params: { actor } });

const DAY = 86_400_000;
const START = Date.parse("2026-12-01T12:00:00Z");
const at = (day: number, minute = 0) => new Date(START + day * DAY + minute * 60_000).toISOString();

const gptOnly: WorkflowDocument = {
  ...emptyWorkflow(),
  artifacts: [{ id: "blueprint", name: "Blueprint", version: "1.0.0", startsRound: true, answers: [], sections: ["Objective"] }],
  states: [
    state("todo", "To Do", 40, 160, { initial: true }),
    state("progress", "In Progress", 280, 160, { active: true }),
    state("validation", "Validation", 520, 160, { active: true }),
    state("done", "Done", 760, 160, { terminal: true }),
  ],
  transitions: [
    { id: "start", from: "todo", to: "progress", guards: [guard("g1")], effects: [] },
    { id: "submit", from: "progress", to: "validation", guards: [guard("g2")], effects: [] },
    { id: "approve", from: "validation", to: "done", guards: [], effects: [] },
    { id: "rework", from: "validation", to: "progress", guards: [], effects: [assign("e1", DEFAULT_ACTOR)] },
  ],
};

const gptClaude: WorkflowDocument = {
  ...gptOnly,
  states: [...gptOnly.states, state("blocked", "Blocked", 280, 330)],
  transitions: [
    ...gptOnly.transitions.map((t) => (t.id === "submit" ? { ...t, effects: [assign("e2", "claude")] } : t)),
    { id: "block", from: "progress", to: "blocked", guards: [], effects: [assign("e3", "owner")] },
    { id: "unblock", from: "blocked", to: "progress", guards: [guard("g3")], effects: [] },
  ],
};

const version = (number: number, status: WorkflowVersion["status"], document: WorkflowDocument, day: number): WorkflowVersion => ({
  number, name: null, status, release: status === "draft" ? null : `1.${number - 1}.0`, document, revision: 1, basedOn: number > 1 ? number - 1 : null, author: "Product Owner",
  updatedAt: at(day), activatedAt: status === "draft" ? null : at(day, 30),
});

const event = (id: number, event: Partial<AuditEvent> & Pick<AuditEvent, "summary">): AuditEvent => ({
  id: `event-${id}`, at: at(9, id * 45), actor: "GPT", type: "transition", result: "allow", workflowVersion: 2, requestId: `req-${1000 + id}`,
  steps: [{ name: "Permission", outcome: "pass", detail: "GPT can execute transitions." }], resolution: null, ...event,
});

const audit = (): AuditEvent[] => [
  ...Array.from({ length: 24 }, (_, i) => event(i + 1, { summary: `Task #${101 + i}: To Do → In Progress` })),
  event(25, {
    summary: "Task #125: To Do → In Progress", result: "deny",
    steps: [
      { name: "Permission", outcome: "pass", detail: "GPT can execute transitions." },
      { name: "Owner Required", outcome: "fail", detail: "The work item has no owner. Assign one and try again." },
    ],
  }),
  event(26, {
    summary: "Task #118: Validation → In Progress", result: "uncertain",
    steps: [
      { name: "Change status", outcome: "done", detail: "Taiga confirmed In Progress." },
      { name: "Assign Actor", outcome: "uncertain", detail: "Taiga did not answer in time. NOMOS does not know if the assignment happened and will not repeat it." },
    ],
  }),
  event(27, { summary: "Workflow v2 activated", type: "activation", actor: "Product Owner", steps: [{ name: "Activation", outcome: "done", detail: "v2 replaced v1." }] }),
].reverse();

const statusesOf = (doc: WorkflowDocument) => doc.states.map((s) => status(s.id, s.name, s.terminal));

const directory = (agents: string[]): ActorDirectory => ({
  ...emptyDirectory(),
  actors: [
    ...emptyDirectory().actors,
    ...agents.map((name) => ({ id: name.toLowerCase(), name, kind: "agent" as const, account: name.toLowerCase(), permissions: ["read" as const, "execute" as const] })),
    { id: "auditor", name: "Auditor", kind: "person", account: "auditor", permissions: ["read"] },
  ],
  defaults: { story: "owner", task: "gpt", issue: "gpt", epic: "owner" },
  executionDefaults: { Implementation: agents.includes("Claude") ? "claude" : "gpt", Investigation: "gpt", Documentation: "gpt", Operation: "gpt" },
});

const project = (id: string, name: string, activeVersion: number | null): Project => ({
  id, name, connector: "taiga", connectorProject: name, capabilities: CAPABILITIES, activeVersion, createdAt: at(0),
});

export const seed = (): ProjectData[] => {
  const before: WorkflowDocument = { ...gptOnly, transitions: gptOnly.transitions.filter((t) => t.id !== "rework") };
  return [
    {
      project: project("gpt-only", "GPT-only delivery", 2),
      statuses: statusesOf(gptOnly),
      storyStatuses: [],
      versions: [version(3, "draft", gptOnly, 10), version(2, "active", gptOnly, 8), version(1, "archived", before, 2)],
      directory: directory(["GPT"]), audit: audit(), drift: null,
    },
    {
      project: project("gpt-claude", "GPT + Claude delivery", 1),
      // Changed in Taiga: the column of Validation is gone and a new one, QA, appeared; the one of In Progress got a new name.
      statuses: statusesOf(gptClaude).map((s) => (s.id === "validation" ? { ...s, id: "qa", name: "QA" } : s.name === "In Progress" ? { ...s, name: "Doing" } : s)),
      storyStatuses: [],
      versions: [version(2, "draft", gptClaude, 10), version(1, "active", gptClaude, 5)],
      directory: directory(["GPT", "Claude"]), audit: [],
      drift: { detectedAt: at(10, 20), differences: ['The column linked to Validation no longer exists in Taiga.'] },
    },
    { project: project("empty", "Empty project", null), statuses: [], storyStatuses: [], versions: [version(1, "draft", emptyWorkflow(), 10)], directory: directory(["GPT"]), audit: [], drift: null },
  ];
};
