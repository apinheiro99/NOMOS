import type pg from "pg";
import { NewProject, Project, type ConnectorProject } from "@nomos/shared";
import { withTransaction } from "../db/project-lock.js";
import { Problem } from "../problem.js";

/** What NOMOS needs from a Connector to put one of its projects under governance. */
export interface ProjectSource {
  readonly connector: string;
  readonly capabilities: string[];
  /** Projects the Connector account belongs to, with the statuses they have today. */
  list(): Promise<ConnectorProject[]>;
}

const SELECT = `SELECT p.id, p.name, p.created_at, b.connector, b.connector_project, b.statuses
  FROM projects p JOIN connector_bindings b ON b.project_id = p.id`;
const UNIQUE_VIOLATION = "23505";

/** The use cases of projects. The API and MCP are two doors to these same functions. */
export function createProjects(pool: pg.Pool, source: ProjectSource) {
  const toProject = (row: Record<string, unknown>): Project => Project.parse({
    id: row.id, name: row.name, connector: row.connector, connectorProject: row.connector_project, statuses: row.statuses,
    capabilities: source.capabilities, activeVersion: null, createdAt: (row.created_at as Date).toISOString(),
  });
  const byKey = async (key: string) => (await pool.query(`${SELECT} WHERE p.idempotency_key = $1`, [key])).rows.map(toProject)[0];
  const readSource = async () => {
    try {
      return await source.list();
    } catch (error) {
      process.stderr.write(`nomos projects: ${source.connector} did not answer: ${(error as Error).message}\n`);
      throw new Problem(502, "connector-unavailable", "The Connector did not answer", `NOMOS could not read ${source.connector}. Check its address and credentials on the server and try again.`);
    }
  };

  return {
    list: async (): Promise<Project[]> => (await pool.query(`${SELECT} ORDER BY p.created_at, p.id`)).rows.map(toProject),

    async get(id: string): Promise<Project> {
      const { rows } = await pool.query(`${SELECT} WHERE p.id::text = $1`, [id]);
      if (rows.length === 0) throw new Problem(404, "project-not-found", "Project not found", "The project does not exist. Choose another one.");
      return toProject(rows[0]);
    },

    /** Connector projects that are not under NOMOS yet. */
    async available(): Promise<ConnectorProject[]> {
      const all = await readSource();
      const { rows } = await pool.query<{ id: string }>("SELECT connector_project AS id FROM connector_bindings WHERE connector = $1", [source.connector]);
      const taken = new Set(rows.map((r) => r.id));
      return all.filter((p) => !taken.has(p.id));
    },

    async create(input: unknown, idempotencyKey: string | undefined): Promise<Project> {
      if (!idempotencyKey || idempotencyKey.length > 200) throw new Problem(400, "idempotency-key-required", "Idempotency-Key is missing", "Send an Idempotency-Key of up to 200 characters, and the same one when repeating this request.");
      const parsed = NewProject.safeParse(input);
      if (!parsed.success) throw new Problem(422, "invalid-project", "The project is not valid", parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join(". "));
      const repeated = await byKey(idempotencyKey);
      if (repeated) return repeated;
      const { name, connectorProject, start } = parsed.data;
      const found = (await readSource()).find((p) => p.id === connectorProject);
      if (!found) throw new Problem(404, "connector-project-not-found", "Connector project not found", "It no longer exists in the Connector. Choose another one.");

      const client = await pool.connect();
      try {
        const id = await withTransaction(client, async () => {
          const { rows } = await client.query<{ id: string }>("INSERT INTO projects (name, idempotency_key) VALUES ($1, $2) RETURNING id", [name, idempotencyKey]);
          await client.query("INSERT INTO connector_bindings (project_id, connector, connector_project, statuses, start) VALUES ($1, $2, $3, $4, $5)", [rows[0].id, source.connector, connectorProject, JSON.stringify(found.statuses), start]);
          return rows[0].id;
        });
        return await this.get(id);
      } catch (error) {
        if ((error as { code?: string }).code !== UNIQUE_VIOLATION) throw error;
        // Either the same request arrived twice at once, or someone else took the Connector project first.
        const winner = await byKey(idempotencyKey);
        if (winner) return winner;
        throw new Problem(409, "connector-project-taken", "Already under NOMOS", "Another NOMOS project already uses this Connector project. Choose another one.");
      } finally {
        client.release();
      }
    },
  };
}
export type Projects = ReturnType<typeof createProjects>;
