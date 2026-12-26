import type {
  ActivationPlan, ActorDirectory, Retention, TemplateUse, CardTemplates, NewTemplate, TemplateChanges, TemplateLibrary, TemplateVersion, AgentLogin, AgentToken, ApiProblem, AuditEvent, AuditFilter, AuditPage, BuildInfo, ConnectorLogin, ConnectorProject, ConnectorStatus, CreatedAgentToken, CreatedNotifierToken, DefaultWorkflow, Drift, Execution, ItemTransitions, NewProject, Project,
  NotificationSettings, StoredTemplate, SystemStatus, Wake, WorkflowDocument, WorkflowVersion,
} from "@nomos/shared";

/** The only door between the screens and the backend. Every method rejects with ApiError. */
export type Replacement = { id: string; version: string };

export interface NomosApi {
  usage: { list(): Promise<TemplateUse[]> };
  /** What an agent is woken with, and the wakes that clients reported. The texts are the same for every project. */
  notifications: {
    settings(): Promise<NotificationSettings>;
    /** Rejects with 422 when a text uses a variable that does not exist. */
    saveSettings(settings: NotificationSettings): Promise<NotificationSettings>;
    /** Newest first. */
    wakes(): Promise<Wake[]>;
    /** Sends the fixed test message to every agent with a notifier token. It shows in the wakes, with card 0, when a client delivers it. */
    test(agentId: string): Promise<void>;
  };
  /** What was deleted and can still come back. */
  retention: {
    get(): Promise<Retention>;
    setDays(days: number): Promise<void>;
    restore(key: string): Promise<void>;
  };
  projects: {
    list(): Promise<Project[]>;
    /** What the Connector has right now. Rejects with 502 when it does not answer: never an empty list. */
    statuses(projectId: string): Promise<ConnectorStatus[]>;
    /** Story statuses the Connector has right now. */
    storyStatuses(projectId: string): Promise<ConnectorStatus[]>;
    /** Connector projects that are not under NOMOS yet. */
    available(): Promise<ConnectorProject[]>;
    create(input: NewProject, idempotencyKey: string): Promise<Project>;
  };
  /** What a new project is born with. Changing it never changes a project that exists. */
  template: {
    get(): Promise<StoredTemplate>;
    /** Rejects with 412 when the template changed since it was read. */
    save(template: StoredTemplate): Promise<StoredTemplate>;
  };
  /** The texts agents fill in. A published version never changes. */
  library: {
    /** The name belongs to the template, not to a version: every version changes and no number moves. `from`: the name the person saw. */
    rename(id: string, name: string, from: string): Promise<TemplateLibrary>;
    get(): Promise<TemplateLibrary>;
    /** A new template or a copy: NOMOS gives the id, the number and a free name. */
    create(input: NewTemplate): Promise<TemplateVersion>;
    /** One new version of the changes. Rejects with 409 when a newer version exists or the number is not above the latest. */
    /** What the changes would publish, calculated by NOMOS. Writes nothing. */
    preview(id: string, changes: TemplateChanges): Promise<{ version: string; level: NonNullable<TemplateChanges["level"]> }>;
    revise(id: string, changes: TemplateChanges): Promise<TemplateVersion>;
    setStartsRound(id: string, startsRound: boolean): Promise<TemplateLibrary>;
    setCards(cards: CardTemplates): Promise<TemplateLibrary>;
    /** One version, or the whole template. */
    /** `replacement` takes the place of what is deleted wherever it is used. */
    remove(id: string, version?: string, replacement?: Replacement): Promise<TemplateLibrary>;
  };
  workflows: {
    /** Gives a draft its number X.Y.Z, higher than any before. It can no longer change. */
    publish(projectId: string, number: number, release: string, revision: number): Promise<WorkflowVersion>;
    /** Newest first. */
    versions(projectId: string): Promise<WorkflowVersion[]>;
    /** Rejects with 412 when `revision` is not the current one. */
    saveDraft(projectId: string, number: number, document: WorkflowDocument, revision: number): Promise<WorkflowVersion>;
    /** Changes the version in force in place, under the checks of an activation. */
    saveInForce(projectId: string, number: number, document: WorkflowDocument, revision: number): Promise<WorkflowVersion>;
    createDraft(projectId: string, document: WorkflowDocument, basedOn: number | null): Promise<WorkflowVersion>;
    /** Any version, in force or not. Blank: no name. */
    rename(projectId: string, number: number, name: string): Promise<WorkflowVersion>;
    /** The version whose copy new projects are born with. Null: the workflow that ships with NOMOS. */
    getDefault(): Promise<DefaultWorkflow>;
    /** Rejects with 409 for a draft. Projects that exist do not change. */
    setDefault(projectId: string, number: number): Promise<DefaultWorkflow>;
    clearDefault(): Promise<DefaultWorkflow>;
    /** Rejects with 409 when the version is or was in force, or is the only one. */
    deleteVersion(projectId: string, number: number): Promise<WorkflowVersion>;
  };
  actors: {
    get(projectId: string): Promise<ActorDirectory>;
    /** Rejects with 412 when the directory changed since it was read. */
    save(projectId: string, directory: ActorDirectory): Promise<ActorDirectory>;
  };
  /** The agents that may call MCP, each with its own token. */
  agents: {
    list(): Promise<AgentToken[]>;
    /** The only answer that carries the token. Rejects with 409 when the agent already has one. With `join`, the agent also becomes an actor of that project in the same step: all of it is saved or none (412 when the actors changed since they were read). */
    create(name: string, password: string, join?: { projectId: string; revision: number }): Promise<CreatedAgentToken>;
    revoke(id: string): Promise<AgentToken>;
    /** The actor leaves the project and the token is revoked in one step: both or neither (412 when the actors changed since they were read, 422 when the actor is not that agent). */
    leave(id: string, input: { projectId: string; actorId: string; revision: number; revoke?: boolean }): Promise<AgentToken>;
    /** The read-only credential of the wake clients, apart from the MCP token. The only answer that carries it; it replaces the previous one. */
    createNotifier(id: string): Promise<CreatedNotifierToken>;
    revokeNotifier(id: string): Promise<AgentToken>;
    /** The account the agent acts with in the Connector, at the address of the Connector. Tested first: rejects with 422, saving nothing, when the Connector does not accept it. 409 when the Connector is not connected. */
    setLogin(id: string, login: AgentLogin): Promise<AgentToken>;
    /** The agent goes back to the account of the Connector. */
    removeLogin(id: string): Promise<AgentToken>;
  };
  activations: {
    plan(projectId: string, number: number): Promise<ActivationPlan>;
    activate(projectId: string, plan: Pick<ActivationPlan, "version" | "revision">, idempotencyKey: string): Promise<WorkflowVersion>;
    drift(projectId: string): Promise<Drift | null>;
  };
  audit: {
    list(projectId: string, filter: AuditFilter): Promise<AuditPage>;
    resolve(projectId: string, eventId: string, outcome: "succeeded" | "failed", note: string, idempotencyKey: string): Promise<AuditEvent>;
  };
  /** A person moves a Task through NOMOS. The server decides who the person is; nothing here names an actor. */
  executions: {
    /** Where the Task can go now, for that person. */
    transitions(projectId: string, item: number): Promise<ItemTransitions>;
    /** `sections`: text of each section of the artifact the destination asks for. Repeat the same key only when retrying. UNCERTAIN: never repeat it with a new key. */
    execute(projectId: string, item: number, to: string, sections: Record<string, string> | undefined, idempotencyKey: string): Promise<Execution>;
  };
  system: {
    build(): Promise<BuildInfo>;
    status(): Promise<SystemStatus>;
    /** Tests the login first. Rejects with 422, and keeps the previous one, when the Connector does not accept it. */
    connect(login: ConnectorLogin): Promise<SystemStatus>;
  };
}

export class ApiError extends Error {
  readonly problem: ApiProblem;
  constructor(problem: ApiProblem) {
    super(problem.detail);
    this.name = "ApiError";
    this.problem = problem;
  }
}

/** Days a deleted item is kept in the demo data. */
export const RETENTION_DAYS = 5;
export const isConflict = (error: unknown): error is ApiError => error instanceof ApiError && error.problem.status === 412;
