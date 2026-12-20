import type pg from "pg";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { NewProject, Project, emptyDirectory, firstWorkflow, bindStates, templateDirectory, withStoryFlow, type ConnectorLogin, type ConnectorProject, type ConnectorStatus, type ProjectTemplate, type WorkflowDocument, type WorkflowState, type ActorDirectory } from "@nomos/shared";
import { recordEvent } from "../audit/audit.js";
import { ProjectLockBusyError, inTransaction, withProjectLock, withTransaction } from "../db/project-lock.js";
import { Problem, idempotencyKeyRequired, parseInput, projectNotFound } from "../problem.js";
import type { Templates } from "../templates/templates.js";
import { defaultDocument, insertDraft } from "../workflows/workflows.js";

export const TemplateRemap = z.record(z.string(), z.record(z.string(), z.string()));
export type TemplateRemap = z.infer<typeof TemplateRemap>;

/** What applying the template to an existing project changes, or would change. */
export interface TemplateReport {
  /** False when something blocks it: then nothing was written. */
  ok: boolean;
  changes: string[];
  /** Values that still hold cards, and how many. Say where the cards go to continue. */
  blockers: { list: string; value: string; cards: number }[];
  failures: string[];
}

/** The Sprint plan as the Connector shows it now. Only the selection of the next work item reads it. */
export type ConnectorPlan = { sprints: { id: string; order: number; closed: boolean }[]; stories: { id: string; sprint: string | null; order: number }[] };
/** A Task as the Connector has it now. `version` goes back with the write, so a change made meanwhile makes it fail. */
export type ConnectorTask = { id: string; ref: number; subject: string; status: string; owner: string | null; version: number;
  /** Sprint and Story of the Task in the Connector, null when it has none. */ sprint: string | null; story: string | null;
  /** Position on the board (taskboard_order): smaller is nearer the top. The Connector owns it, NOMOS never stores it. */ order: number };

/** A Story as the Connector has it now: what NOMOS reads of it to govern it. `version` goes back with the write, like a Task's. */
export type ConnectorStory = { id: string; ref: number; subject: string; status: string; owner: string | null; version: number };

/** What NOMOS needs from a Connector to put one of its projects under governance. */
export interface ProjectSource {
  readonly connector: string;
  /** The name people know it by. */
  readonly name: string;
  readonly capabilities: string[];
  /** Projects the Connector account belongs to, with the statuses they have today. */
  list(): Promise<ConnectorProject[]>;
  statuses(connectorProject: string): Promise<ConnectorStatus[]>;
  /** The statuses of the Stories. */
  storyStatuses(connectorProject: string): Promise<ConnectorStatus[]>;
  /** A new project of the Connector, already like the template, with the statuses of the States. A project of this name that an earlier try
   * left unfinished, and that is not in `governed`, is finished instead (`resumed`). When it fails it deletes what this call created. */
  create(name: string, template: ProjectTemplate, states: readonly WorkflowState[], governed: ReadonlySet<string>): Promise<ConnectorProject & { resumed?: boolean }>;
  /** NOMOS stored the project: it is no longer an unfinished creation. */
  created(connectorProject: string, name: string): Promise<void>;
  /** Brings an existing project to the template. `remap` says, by list and name, where the cards of a value outside the template go. */
  applyTemplate(connectorProject: string, template: ProjectTemplate, options: { dryRun: boolean; remap?: TemplateRemap }): Promise<TemplateReport>;
  tasks(connectorProject: string): Promise<ConnectorTask[]>;
  stories(connectorProject: string): Promise<ConnectorStory[]>;
  plan(connectorProject: string): Promise<ConnectorPlan>;
  /** The description of a Task and its comments, newest first. Read when asked, never stored. */
  taskContext(connectorProject: string, task: ConnectorTask): Promise<{ description: string; comments: string[] }>;
  /** One write, status, owner, comment and blocked state together. `agent`: id of the NOMOS agent that writes; with its own login saved the Connector records it in its name. A Problem means the login failed before anything was written. An HTTP refusal carries its `status`; any other failure leaves the result unknown. */
  moveTask(connectorProject: string, task: ConnectorTask, change: { status: string; owner?: string; comment?: string; isBlocked?: boolean }, agent?: string): Promise<void>;
  /** The same write for a Story, with the same guarantees about what a failure proves. */
  moveStory(connectorProject: string, story: ConnectorStory, change: { status: string; owner?: string; comment?: string; isBlocked?: boolean }, agent?: string): Promise<void>;
  /** Rejects when the external system does not accept this login. An HTTP refusal carries its `status`. */
  check(login: ConnectorLogin): Promise<unknown>;
}

const SELECT = `SELECT p.id, p.name, p.created_at, b.connector, b.connector_project,
  (SELECT number FROM workflow_versions v WHERE v.project_id = p.id AND v.status = 'active') AS active_version
  FROM projects p JOIN connector_bindings b ON b.project_id = p.id`;
const UNIQUE_VIOLATION = "23505";

/** The use cases of projects. The API and MCP are two doors to these same functions. */
export function createProjects(pool: pg.Pool, source: ProjectSource, templates: Templates, account: () => Promise<string | undefined>) {
  const toProject = (row: Record<string, unknown>): Project => Project.parse({
    id: row.id, name: row.name, connector: row.connector, connectorProject: row.connector_project,
    capabilities: source.capabilities, activeVersion: row.active_version, createdAt: (row.created_at as Date).toISOString(),
  });
  const byKey = async (key: string) => (await pool.query(`${SELECT} WHERE p.idempotency_key = $1`, [key])).rows.map(toProject)[0];
  const ask = async <T>(read: () => Promise<T>): Promise<T> => {
    try {
      return await read();
    } catch (error) {
      if (error instanceof Problem) throw error;
      process.stderr.write(`nomos projects: ${source.connector} did not answer: ${(error as Error).message}\n`);
      throw new Problem(502, "connector-unavailable", "The Connector did not answer", `${source.name} did not complete the request. Check its address and account in Connectors and try again.`);
    }
  };

  return {
    list: async (): Promise<Project[]> => (await pool.query(`${SELECT} ORDER BY p.created_at, p.id`)).rows.map(toProject),

    async get(id: string): Promise<Project> {
      const { rows } = await pool.query(`${SELECT} WHERE p.id::text = $1`, [id]);
      if (rows.length === 0) throw projectNotFound();
      return toProject(rows[0]);
    },

    /** The statuses the Connector has right now, not the ones of the last import. */
    async liveStatuses(id: string): Promise<ConnectorStatus[]> {
      const { connectorProject } = await this.get(id);
      return ask(() => source.statuses(connectorProject));
    },
    async liveStoryStatuses(id: string): Promise<ConnectorStatus[]> {
      const { connectorProject } = await this.get(id);
      return ask(() => source.storyStatuses(connectorProject));
    },

    livePlan: (connectorProject: string): Promise<ConnectorPlan> => ask(() => source.plan(connectorProject)),
    liveTasks: (connectorProject: string): Promise<ConnectorTask[]> => ask(() => source.tasks(connectorProject)),
    liveStories: (connectorProject: string): Promise<ConnectorStory[]> => ask(() => source.stories(connectorProject)),
    taskContext: (connectorProject: string, task: ConnectorTask) => ask(() => source.taskContext(connectorProject, task)),

    /** Connector projects that are not under NOMOS yet. */
    async available(): Promise<ConnectorProject[]> {
      const all = await ask(() => source.list());
      const { rows } = await pool.query<{ id: string }>("SELECT connector_project AS id FROM connector_bindings WHERE connector = $1", [source.connector]);
      const taken = new Set(rows.map((r) => r.id));
      return all.filter((p) => !taken.has(p.id));
    },

    /** A dry run only reports. Members and actors stay as they are: they belong to the project.
     * A real run holds the project lock, as every governed move does, and journals its intent before the first write. The Connector is reread on every run,
     * so an interrupted run is finished by running again: what is already done shows as no change. */
    async applyTemplate(id: string, options: { dryRun: boolean; remap?: TemplateRemap }, author: string): Promise<TemplateReport> {
      const { connectorProject } = await this.get(id);
      const { template } = await templates.get();
      if (options.dryRun) return ask(() => source.applyTemplate(connectorProject, template, options));
      try {
        return await withProjectLock(pool, id, async (client) => {
          const plan = await ask(() => source.applyTemplate(connectorProject, template, { ...options, dryRun: true }));
          if (plan.blockers.length > 0) return plan;
          await withTransaction(client, async () => {
            const open = await client.query<{ id: string }>("UPDATE template_applications SET status = 'UNCERTAIN', finished_at = now() WHERE project_id = $1 AND status = 'PENDING' RETURNING id", [id]);
            if (open.rows.length > 0) await recordEvent(client, id, { actor: author, type: "configuration", summary: "Interrupted template application found", workflowVersion: null, steps: [{ name: "Recovery", outcome: "uncertain", detail: `Application ${open.rows.map((r) => r.id).join(", ")} never finished. The Connector was read again and the template is applied from what it has now.` }] });
          });
          const { rows } = await client.query<{ id: string }>("INSERT INTO template_applications (project_id, actor, intent) VALUES ($1, $2, $3) RETURNING id", [id, author, JSON.stringify({ changes: plan.changes })]);
          let report: TemplateReport;
          try {
            report = await ask(() => source.applyTemplate(connectorProject, template, options));
          } catch (error) {
            await client.query("UPDATE template_applications SET status = 'UNCERTAIN', result = $2, finished_at = now() WHERE id = $1", [rows[0].id, JSON.stringify({ error: (error as Error).message })]);
            throw error;
          }
          await withTransaction(client, async () => {
            await client.query("UPDATE template_applications SET status = $2, result = $3, finished_at = now() WHERE id = $1", [rows[0].id, report.ok ? "SUCCEEDED" : "FAILED", JSON.stringify({ changes: report.changes, failures: report.failures })]);
            await recordEvent(client, id, { actor: author, type: "configuration", summary: "Template applied to the Connector project", workflowVersion: null, steps: [{ name: "Connector", outcome: report.ok ? "done" : "fail", detail: [...report.changes, ...report.failures].join(". ") || "Nothing to change." }] });
          });
          return report;
        });
      } catch (error) {
        if (error instanceof ProjectLockBusyError) throw new Problem(409, "busy", "Another change is running", "NOMOS changes one project at a time. Repeat the same request in a moment.");
        throw error;
      }
    },

    async create(input: unknown, idempotencyKey: string | undefined, author: string): Promise<Project> {
      if (!idempotencyKey || idempotencyKey.length > 200) throw idempotencyKeyRequired();
      const { name, connectorProject, start } = parseInput(NewProject, input, "project");
      const repeated = await byKey(idempotencyKey);
      if (repeated) return repeated;
      if (start === "template") return createFromTemplate(name, idempotencyKey, author);
      const found = (await ask(() => source.list())).find((p) => p.id === connectorProject);
      if (!found) throw new Problem(404, "connector-project-not-found", "Connector project not found", "It no longer exists in the Connector. Choose another one.");
      return register(name, idempotencyKey, author, found, firstWorkflow(start, found.statuses, randomUUID, found.storyStatuses), emptyDirectory());
    },
  };

  /** One request at a time per name: two at once would create two projects in the Connector, or both finish the same one. */
  async function createFromTemplate(name: string, key: string, author: string): Promise<Project> {
    try {
      return await withProjectLock(pool, `create:${name}`, async () => {
        const repeated = await byKey(key);
        if (repeated) return repeated;
        const { template } = await templates.get();
        const document = withStoryFlow(await defaultDocument(pool));
        const { rows } = await pool.query<{ id: string }>("SELECT connector_project AS id FROM connector_bindings WHERE connector = $1", [source.connector]);
        const created = await ask(() => source.create(name, template, document.states, new Set(rows.map((r) => r.id))));
        const project = await register(name, key, author, created, bindStates(document, created.statuses, created.storyStatuses), templateDirectory(template, (await account()) ?? "owner"), created.resumed);
        // The project exists on both sides: failing to clear the mark changes nothing, a governed project is never resumed.
        await source.created(created.id, name).catch((e: Error) => process.stderr.write(`nomos projects: project ${created.id} still says it is being created: ${e.message}\n`));
        return project;
      });
    } catch (error) {
      if (error instanceof ProjectLockBusyError) throw new Problem(409, "project-being-created", "Already being created", "This same request is still running. Wait a moment and open Projects.");
      throw error;
    }
  }

  async function register(name: string, key: string, author: string, found: ConnectorProject, document: WorkflowDocument, people: ActorDirectory, resumed = false): Promise<Project> {
    try {
      await inTransaction(pool, async (client) => {
        const { rows } = await client.query<{ id: string }>("INSERT INTO projects (name, idempotency_key) VALUES ($1, $2) RETURNING id", [name, key]);
        await client.query("INSERT INTO connector_bindings (project_id, connector, connector_project) VALUES ($1, $2, $3)", [rows[0].id, source.connector, found.id]);
        const draft = await insertDraft(client, rows[0].id, document, null, author);
        const { revision, ...directory } = people;
        await client.query("INSERT INTO actor_directories (project_id, revision, directory) VALUES ($1, $2, $3)", [rows[0].id, revision, JSON.stringify(directory)]);
        await recordEvent(client, rows[0].id, { actor: author, type: "configuration", summary: `Project ${name} created`, workflowVersion: null, steps: [{ name: "Import", outcome: "done", detail: `${draft.document.states.length} States imported.` }, ...(resumed ? [{ name: "Recovery", outcome: "done" as const, detail: `Finished the Connector project ${found.id} that an earlier try left unfinished.` }] : [])] });
      });
      return (await byKey(key))!;
    } catch (error) {
      if ((error as { code?: string }).code !== UNIQUE_VIOLATION) throw error;
      // Either the same request arrived twice at once, or someone else took the Connector project first.
      const winner = await byKey(key);
      if (winner) return winner;
      throw new Problem(409, "connector-project-taken", "Already under NOMOS", "Another NOMOS project already uses this Connector project. Choose another one.");
    }
  }
}
