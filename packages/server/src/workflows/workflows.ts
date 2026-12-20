import type pg from "pg";
import { DEFAULT_WORKFLOW, DefaultWorkflow, Release, WorkflowDocument, WorkflowName, WorkflowVersion, compareReleases, hasErrors, released, validateWorkflow, withStoryFlow, type ActorDirectory, type ConnectorStatus, type ValidationContext } from "@nomos/shared";
import { recordEvent } from "../audit/audit.js";
import { withTransaction } from "../db/project-lock.js";
import { Problem, parseInput, projectNotFound, revisionConflict } from "../problem.js";

const COLUMNS = "number, name, status, release, revision, based_on, author, updated_at, activated_at, document";
const toVersion = (row: Record<string, unknown>): WorkflowVersion => WorkflowVersion.parse({
  number: row.number, name: row.name, status: row.status, release: row.release, revision: row.revision, basedOn: row.based_on, author: row.author, document: row.document,
  updatedAt: (row.updated_at as Date).toISOString(), activatedAt: (row.activated_at as Date | null)?.toISOString() ?? null,
});
export const versionImmutable = () => new Problem(409, "version-immutable", "This version cannot change", "Only drafts can be edited. Create a new draft from it.");
const versionNotFound = (number: number) => new Problem(404, "version-not-found", "Version not found", `There is no version ${number} in this project.`);

/** Adds a draft with the next number, never one already used, and the name of the version it starts from. The caller holds the project row, so two drafts never get the same one. */
export async function insertDraft(client: pg.PoolClient, projectId: string, document: WorkflowDocument, basedOn: number | null, author: string): Promise<WorkflowVersion> {
  const { rows } = await client.query(
    `INSERT INTO workflow_versions (project_id, number, name, status, based_on, author, document)
     SELECT p.id, greatest(p.last_deleted_version, (SELECT coalesce(max(number), 0) FROM workflow_versions WHERE project_id = p.id)) + 1,
       (SELECT name FROM workflow_versions WHERE project_id = p.id AND number = $2), 'draft', $2, $3, $4
     FROM projects p WHERE p.id = $1 RETURNING ${COLUMNS}`,
    [projectId, basedOn, author, JSON.stringify(document)],
  );
  return toVersion(rows[0]);
}

/** The document new projects are born with: the chosen version, or the one that ships with NOMOS. */
export async function defaultDocument(pool: pg.Pool): Promise<WorkflowDocument> {
  const { rows } = await pool.query("SELECT v.document FROM default_workflow d JOIN workflow_versions v USING (project_id, number)");
  return rows.length === 0 ? DEFAULT_WORKFLOW : WorkflowDocument.parse(rows[0].document);
}

/** What a document is checked against, to publish it and to put it in force. */
export const validationContext = (capabilities: readonly string[], statuses: ConnectorStatus[], storyStatuses: ConnectorStatus[], directory: ActorDirectory): ValidationContext =>
  ({ capabilities, statuses: statuses.map((s) => s.id), storyStatuses: storyStatuses.map((s) => s.id), actors: directory.actors.map((a) => a.id) });
export const workflowInvalid = (document: WorkflowDocument, context: ValidationContext) => {
  const problems = validateWorkflow(document, context);
  if (!hasErrors(problems)) return null;
  return new Problem(422, "workflow-invalid", "The workflow has errors", problems.filter((p) => p.severity === "error").map((p) => p.message).join(" "));
};

/** The use cases of workflow versions, shared by the API and MCP. A draft may be incomplete: only its shape is checked here, its rules on activation. */
export function createWorkflows(pool: pg.Pool, contextOf: (projectId: string) => Promise<ValidationContext>) {
  /** Runs alone in the project: a draft, an activation and a deletion never happen at once. */
  async function locked<T>(projectId: string, work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try {
      return await withTransaction(client, async () => {
        const { rowCount } = await client.query("SELECT 1 FROM projects WHERE id::text = $1 FOR UPDATE", [projectId]);
        if (rowCount === 0) throw projectNotFound();
        return work(client);
      });
    } finally {
      client.release();
    }
  }

  return {
    /** Gives the draft its number. From here on the document never changes; putting it in force is another step. */
    async publish(projectId: string, number: number, input: unknown, revision: number, author: string): Promise<WorkflowVersion> {
      const release = parseInput(Release, input, "release");
      // Read before the lock: it asks the Connector.
      const context = await contextOf(projectId);
      return locked(projectId, async (client) => {
        const all = await this.versions(projectId, client);
        const version = all.find((v) => v.number === number);
        if (!version) throw versionNotFound(number);
        if (version.status !== "draft") throw versionImmutable();
        const latest = released(all)[0]?.release;
        if (latest && compareReleases(release, latest) <= 0) throw new Problem(422, "release-not-higher", "Use a higher number", `The number must be above ${latest}.`);
        // The revision is checked first, so the document validated is the one published.
        if (version.revision !== revision) throw revisionConflict(version.revision);
        const invalid = workflowInvalid(version.document, context);
        if (invalid) throw invalid;
        // A save does not take the project row: naming the revision keeps an unseen document from being published.
        const { rows } = await client.query(`UPDATE workflow_versions SET status = 'published', release = $3 WHERE project_id = $1 AND number = $2 AND revision = $4 AND status = 'draft' RETURNING ${COLUMNS}`, [projectId, number, release, revision]);
        if (rows.length === 0) throw revisionConflict((await this.get(projectId, number)).revision);
        await recordEvent(client, projectId, {
          actor: author, type: "configuration", summary: `Workflow ${release} published`, workflowVersion: all.find((v) => v.status === "active")?.number ?? null,
          steps: [{ name: "Publish", outcome: "done", detail: `Draft v${number} is version ${release}.` }],
        });
        return toVersion(rows[0]);
      });
    },

    /** Projects that never had a Stories flow get the default one, in a new draft: what is published or in force stays as it is. */
    async addStoryFlows(storyStatuses: (projectId: string) => Promise<ConnectorStatus[]>): Promise<void> {
      const { rows } = await pool.query<{ id: string }>(
        `SELECT id::text FROM projects p WHERE NOT EXISTS (SELECT 1 FROM workflow_versions v WHERE v.project_id = p.id AND v.document->'states' @> '[{"itemType":"story"}]')`);
      for (const { id } of rows) {
        // Without the Connector the States stay unmapped, and the editor says so.
        const statuses = await storyStatuses(id).catch(() => []);
        await locked(id, async (client) => {
          const [newest] = await this.versions(id, client);
          const document = withStoryFlow(newest.document, statuses);
          if (document.states.length === newest.document.states.length) return;
          await insertDraft(client, id, document, newest.number, "NOMOS");
          await recordEvent(client, id, { actor: "NOMOS", type: "configuration", summary: "Stories flow added", workflowVersion: null, steps: [{ name: "Draft", outcome: "done", detail: "The default Stories flow, in a new draft." }] });
        });
      }
    },

    async getDefault(): Promise<DefaultWorkflow> {
      const { rows } = await pool.query("SELECT project_id, number FROM default_workflow");
      return rows.length === 0 ? null : { projectId: rows[0].project_id, number: rows[0].number };
    },

    /** Only a version that was activated: it was validated and it can no longer change. Projects that exist are not touched. */
    async setDefault(projectId: string, number: number, author: string): Promise<DefaultWorkflow> {
      return locked(projectId, async (client) => {
        const all = await this.versions(projectId, client);
        const version = all.find((v) => v.number === number);
        if (!version) throw versionNotFound(number);
        if (version.status === "draft") throw new Problem(409, "version-not-eligible", "A draft cannot be the default", "Activate it first: the default is a version that no longer changes.");
        await client.query("INSERT INTO default_workflow (project_id, number) VALUES ($1, $2) ON CONFLICT (only_one) DO UPDATE SET project_id = $1, number = $2", [projectId, number]);
        await recordEvent(client, projectId, {
          actor: author, type: "configuration", summary: `Workflow v${number} is the default for new projects`, workflowVersion: all.find((v) => v.status === "active")?.number ?? null,
          steps: [{ name: "Default", outcome: "done", detail: version.name ?? "No name" }],
        });
        return { projectId, number };
      });
    },

    /** New projects go back to the workflow that ships with NOMOS. */
    async clearDefault(): Promise<DefaultWorkflow> {
      await pool.query("DELETE FROM default_workflow");
      return null;
    },

    /** Newest first. */
    async versions(projectId: string, db: pg.Pool | pg.PoolClient = pool): Promise<WorkflowVersion[]> {
      const { rows } = await db.query(`SELECT ${COLUMNS} FROM workflow_versions WHERE project_id::text = $1 ORDER BY number DESC`, [projectId]);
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
      return locked(projectId, async (client) => {
        if (basedOn !== null && (await client.query("SELECT 1 FROM workflow_versions WHERE project_id = $1 AND number = $2", [projectId, basedOn])).rowCount === 0) throw versionNotFound(basedOn);
        return insertDraft(client, projectId, document, basedOn, author);
      });
    },

    /** Any version can be renamed. It is not a change of the workflow, so the revision stays. */
    async rename(projectId: string, number: number, input: unknown, author: string): Promise<WorkflowVersion> {
      const { name } = parseInput(WorkflowName, input, "name");
      return locked(projectId, async (client) => {
        const all = await this.versions(projectId, client);
        const version = all.find((v) => v.number === number);
        if (!version) throw versionNotFound(number);
        if (version.name === name) return version;
        await client.query("UPDATE workflow_versions SET name = $3 WHERE project_id = $1 AND number = $2", [projectId, number, name]);
        await recordEvent(client, projectId, {
          actor: author, type: "configuration", summary: `Workflow v${number} renamed`, workflowVersion: all.find((v) => v.status === "active")?.number ?? null,
          steps: [{ name: "Rename", outcome: "done", detail: `${version.name ?? "No name"} → ${name ?? "No name"}` }],
        });
        return { ...version, name };
      });
    },

    /** Only a draft goes away. A version that was in force is history, and its number is never used again. */
    async deleteDraft(projectId: string, number: number, author: string): Promise<WorkflowVersion> {
      return locked(projectId, async (client) => {
        const all = await this.versions(projectId, client);
        const version = all.find((v) => v.number === number);
        if (!version) throw versionNotFound(number);
        if (version.status !== "draft") throw new Problem(409, "version-used", "This version cannot be deleted", "It is or was in force, so it stays in the history. Only drafts can be deleted.");
        if (all.length === 1) throw new Problem(409, "last-version", "This version cannot be deleted", "It is the only version of the project. Create another one first.");
        await client.query("DELETE FROM workflow_versions WHERE project_id = $1 AND number = $2", [projectId, number]);
        await client.query("UPDATE projects SET last_deleted_version = greatest(last_deleted_version, $2) WHERE id = $1", [projectId, number]);
        await recordEvent(client, projectId, {
          actor: author, type: "configuration", summary: `Workflow draft v${number} deleted`, workflowVersion: all.find((v) => v.status === "active")?.number ?? null,
          steps: [{ name: "Delete", outcome: "done", detail: version.name ?? "No name" }],
        });
        return version;
      });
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
      if (current.status !== "draft") throw versionImmutable();
      throw revisionConflict(current.revision);
    },
  };
}
export type Workflows = ReturnType<typeof createWorkflows>;
