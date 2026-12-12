import { randomUUID } from "node:crypto";
import type pg from "pg";
import { WorkflowDocument, WorkflowVersion, emptyWorkflow, type ConnectorStatus } from "@nomos/shared";
import { withTransaction } from "../db/project-lock.js";
import { Problem, parseInput } from "../problem.js";

const COLUMNS = "number, status, revision, based_on, author, updated_at, activated_at, document";
const toVersion = (row: Record<string, unknown>): WorkflowVersion => WorkflowVersion.parse({
  number: row.number, status: row.status, revision: row.revision, basedOn: row.based_on, author: row.author, document: row.document,
  updatedAt: (row.updated_at as Date).toISOString(), activatedAt: (row.activated_at as Date | null)?.toISOString() ?? null,
});
const projectNotFound = () => new Problem(404, "project-not-found", "Project not found", "The project does not exist. Choose another one.");
const versionNotFound = (number: number) => new Problem(404, "version-not-found", "Version not found", `There is no version ${number} in this project.`);

/** The first draft of a project: one State per imported status, side by side, or nothing. */
export function firstDocument(start: "import" | "blank", statuses: readonly ConnectorStatus[]): WorkflowDocument {
  const states = start === "blank" ? [] : statuses.map((s, i) => ({
    id: randomUUID(), name: s.name, initial: i === 0, terminal: s.closed, active: false, connectorStatus: s.id, x: 40 + i * 240, y: 160,
  }));
  return { ...emptyWorkflow(), states };
}

/** Adds a draft with the next number. The caller holds the project row, so two drafts never get the same one. */
export async function insertDraft(client: pg.PoolClient, projectId: string, document: WorkflowDocument, basedOn: number | null, author: string): Promise<WorkflowVersion> {
  const { rows } = await client.query(
    `INSERT INTO workflow_versions (project_id, number, status, based_on, author, document)
     SELECT $1, coalesce(max(number), 0) + 1, 'draft', $2, $3, $4 FROM workflow_versions WHERE project_id = $1 RETURNING ${COLUMNS}`,
    [projectId, basedOn, author, JSON.stringify(document)],
  );
  return toVersion(rows[0]);
}

/** The use cases of workflow versions, shared by the API and MCP. A draft may be incomplete: only its shape is checked here, its rules on activation. */
export function createWorkflows(pool: pg.Pool) {
  return {
    /** Newest first. */
    async versions(projectId: string): Promise<WorkflowVersion[]> {
      const { rows } = await pool.query(`SELECT ${COLUMNS} FROM workflow_versions WHERE project_id::text = $1 ORDER BY number DESC`, [projectId]);
      // Every project is born with a version, so none means no project.
      if (rows.length === 0) throw projectNotFound();
      return rows.map(toVersion);
    },

    /** One version; without a number, the newest. */
    async get(projectId: string, number?: number): Promise<WorkflowVersion> {
      const all = await this.versions(projectId);
      const found = number === undefined ? all[0] : all.find((v) => v.number === number);
      if (!found) throw versionNotFound(number!);
      return found;
    },

    async createDraft(projectId: string, input: unknown, basedOn: number | null, author: string): Promise<WorkflowVersion> {
      const document = parseInput(WorkflowDocument, input, "workflow");
      const client = await pool.connect();
      try {
        return await withTransaction(client, async () => {
          const { rowCount } = await client.query("SELECT 1 FROM projects WHERE id::text = $1 FOR UPDATE", [projectId]);
          if (rowCount === 0) throw projectNotFound();
          if (basedOn !== null && (await client.query("SELECT 1 FROM workflow_versions WHERE project_id = $1 AND number = $2", [projectId, basedOn])).rowCount === 0) throw versionNotFound(basedOn);
          return insertDraft(client, projectId, document, basedOn, author);
        });
      } finally {
        client.release();
      }
    },

    async saveDraft(projectId: string, number: number, input: unknown, revision: number, author: string): Promise<WorkflowVersion> {
      const document = parseInput(WorkflowDocument, input, "workflow");
      // One statement checks and writes, so of two people saving the same revision exactly one wins.
      const { rows } = await pool.query(
        `UPDATE workflow_versions SET document = $4, author = $5, revision = revision + 1, updated_at = now()
         WHERE project_id::text = $1 AND number = $2 AND revision = $3 AND status = 'draft' RETURNING ${COLUMNS}`,
        [projectId, number, revision, JSON.stringify(document), author],
      );
      if (rows.length > 0) return toVersion(rows[0]);
      const current = await this.get(projectId, number);
      if (current.status !== "draft") throw new Problem(409, "version-immutable", "This version cannot change", "Only drafts can be edited. Create a new draft from it.");
      throw new Problem(412, "revision-conflict", "Changed by someone else", "This was saved elsewhere after you opened it. Reload it, or keep your work as a new draft.", current.revision);
    },
  };
}
export type Workflows = ReturnType<typeof createWorkflows>;
