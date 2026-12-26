import { randomBytes } from "node:crypto";
import type pg from "pg";
import { DEFAULT_WORKFLOW, DefaultWorkflow, Release, WorkflowDocument, WorkflowName, WorkflowVersion, DraftTemplate, attachTemplate, compareReleases, diffWorkflows, hasErrors, planActivation, released, validateWorkflow, withStoryFlow, type AttachedTemplate, type ConnectorStatus, type ValidationContext } from "@nomos/shared";
import { recordEvent } from "../audit/audit.js";
import { ProjectLockBusyError, inTransaction, withProjectLock, withTransaction } from "../db/project-lock.js";
import { Problem, parseInput, projectNotFound, revisionConflict } from "../problem.js";
import { content, dehydrate, fromLibrary, hydrate, libraryRows, type LibraryRow } from "../templates/references.js";
import { keep } from "../templates/retention.js";

const COLUMNS = "number, name, status, release, revision, based_on, author, updated_at, activated_at, document";
const toVersion = (row: Record<string, unknown>, library: LibraryRow[]): WorkflowVersion => WorkflowVersion.parse({
  number: row.number, name: row.name, status: row.status, release: row.release, revision: row.revision, basedOn: row.based_on, author: row.author, document: hydrate(row.document as Record<string, unknown>, library),
  updatedAt: (row.updated_at as Date).toISOString(), activatedAt: (row.activated_at as Date | null)?.toISOString() ?? null,
});
export const versionImmutable = () => new Problem(409, "version-immutable", "This version cannot change", "Only drafts can be edited. Create a new draft from it.");
const versionNotFound = (number: number) => new Problem(404, "version-not-found", "Version not found", `There is no version ${number} in this project.`);

/** Adds a draft with the next number, never one already used, and the name of the version it starts from. The caller holds the project row, so two drafts never get the same one. */
export async function insertDraft(client: pg.PoolClient, projectId: string, document: WorkflowDocument, basedOn: number | null, author: string): Promise<WorkflowVersion> {
  const library = await libraryRows(client);
  const { rows } = await client.query(
    `INSERT INTO workflow_versions (project_id, number, name, status, based_on, author, document)
     SELECT p.id, greatest(p.last_deleted_version, (SELECT coalesce(max(number), 0) FROM workflow_versions WHERE project_id = p.id)) + 1,
       (SELECT name FROM workflow_versions WHERE project_id = p.id AND number = $2), 'draft', $2, $3, $4
     FROM projects p WHERE p.id = $1 RETURNING ${COLUMNS}`,
    [projectId, basedOn, author, JSON.stringify(dehydrate(document, library))],
  );
  return toVersion(rows[0], library);
}

/** The document new projects are born with: the chosen version, or the one that ships with NOMOS. */
export async function defaultDocument(pool: pg.Pool): Promise<WorkflowDocument> {
  const { rows } = await pool.query("SELECT v.document FROM default_workflow d JOIN workflow_versions v USING (project_id, number)");
  const library = await libraryRows(pool);
  return rows.length === 0 ? fromLibrary(DEFAULT_WORKFLOW, library) : hydrate(rows[0].document, library);
}

/** The refusal to publish a document or to put it in force. */
export const workflowInvalid = (document: WorkflowDocument, context: ValidationContext) => {
  const problems = validateWorkflow(document, context);
  if (!hasErrors(problems)) return null;
  return new Problem(422, "workflow-invalid", "The workflow has errors", problems.filter((p) => p.severity === "error").map((p) => p.message).join(" "));
};

/** The refusal to put in force what would need a write in the Connector, so it is never half applied. */
export const connectorUnwritable = (writes: readonly string[]) => writes.length === 0 ? null
  : new Problem(422, "connector-writes-unsupported", "NOMOS cannot change the Connector yet", `Do this in the Connector first, map the States to the result and try again: ${writes.join("; ")}.`);

/** What a version is checked against before it is in force: read from the Connector now. */
export type Live = { context: ValidationContext; statuses: ConnectorStatus[]; storyStatuses: ConnectorStatus[] };

/** The use cases of workflow versions, shared by the API and MCP. A draft may be incomplete: only its shape is checked here, its rules on activation. */
export function createWorkflows(pool: pg.Pool, liveOf: (projectId: string) => Promise<Live>) {
  /** Runs alone in the project: a draft, an activation and a deletion never happen at once. */
  async function locked<T>(projectId: string, work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    return inTransaction(pool, async (client) => {
      const { rowCount } = await client.query("SELECT 1 FROM projects WHERE id::text = $1 FOR UPDATE", [projectId]);
      if (rowCount === 0) throw projectNotFound();
      return work(client);
    });
  }

  return {
    /** Gives the draft its number. From here on the document never changes; putting it in force is another step. */
    async publish(projectId: string, number: number, input: unknown, revision: number, author: string): Promise<WorkflowVersion> {
      const release = parseInput(Release, input, "release");
      // Read before the lock: it asks the Connector.
      const { context } = await liveOf(projectId);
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
        return toVersion(rows[0], await libraryRows(client));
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
      const library = await libraryRows(db);
      return rows.map((row) => toVersion(row, library));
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

    /** Deletes the row, kept for the retention days; its number is never used again. The audit keeps what it says about it. */
    async deleteVersion(projectId: string, number: number, author: string): Promise<WorkflowVersion> {
      return locked(projectId, async (client) => {
        const all = await this.versions(projectId, client);
        const version = all.find((v) => v.number === number);
        if (!version) throw versionNotFound(number);
        if (version.status === "active") throw new Problem(409, "version-in-force", "This version cannot be deleted", "It is in force. Put another version in force first.");
        if ((await client.query("SELECT 1 FROM default_workflow WHERE project_id = $1 AND number = $2", [projectId, number])).rowCount !== 0) throw new Problem(409, "version-default", "This version cannot be deleted", "It is the default for new projects. Choose another default first.");
        if (all.length === 1) throw new Problem(409, "last-version", "This version cannot be deleted", "It is the only version of the project. Create another one first.");
        const row = (await client.query("DELETE FROM workflow_versions WHERE project_id = $1 AND number = $2 RETURNING to_jsonb(workflow_versions.*) AS data", [projectId, number])).rows[0];
        const project = (await client.query("SELECT name FROM projects WHERE id = $1", [projectId])).rows[0];
        await keep(client, `${project.name} ${version.release ? `v${version.release}` : `draft ${number}`}`, "Workflow version", row.data);
        await client.query("UPDATE projects SET last_deleted_version = greatest(last_deleted_version, $2) WHERE id = $1", [projectId, number]);
        await recordEvent(client, projectId, {
          actor: author, type: "configuration", summary: version.release ? `Workflow ${version.release} deleted` : `Workflow draft v${number} deleted`, workflowVersion: all.find((v) => v.status === "active")?.number ?? null,
          steps: [{ name: "Delete", outcome: "done", detail: version.name ?? "No name" }],
        });
        return version;
      });
    },

    /** Points an artifact of a draft at a library version, adds one, or with `template` null takes one out. The server fills in what the template says. */
    async setDraftTemplate(projectId: string, number: number, input: unknown, author: string): Promise<WorkflowVersion> {
      const { revision, artifactId, template } = parseInput(DraftTemplate, input, "workflow");
      const current = await this.get(projectId, number);
      if (current.status !== "draft") throw versionImmutable();
      if (current.revision !== revision) throw revisionConflict(current.revision);
      let document = current.document;
      const held = document.artifacts.find((a) => a.id === artifactId);
      if (artifactId !== undefined && !held) throw new Problem(404, "artifact-not-found", "Artifact not found", "The draft has no artifact with this id.");
      if (template) {
        const found = (await libraryRows(pool)).find((t) => t.type === "artifact" && t.id === template.id && t.version === template.version);
        if (!found) throw new Problem(422, "template-missing", "The template is not in the library", `There is no artifact template ${template.id} ${template.version}.`);
        document = attachTemplate(document, { id: found.id, version: found.version, ...content(found) } as AttachedTemplate, randomBytes(10).toString("hex"), artifactId).document;
      } else {
        if (!held) throw new Problem(422, "invalid-workflow", "The workflow is not valid", "Say which artifact to take out.");
        const asks = document.transitions.some((t) => [...t.guards, ...t.effects].some((u) => Object.values(u.params).includes(held.id)));
        if (asks) throw new Problem(409, "artifact-in-use", "This artifact is in use", "A rule of a move asks for it. Change the rule first.");
        document = { ...document, artifacts: document.artifacts.filter((a) => a !== held).map((a) => ({ ...a, answers: a.answers.filter((id) => id !== held.id) })) };
      }
      return this.saveDraft(projectId, number, document, revision, author);
    },

    async saveDraft(projectId: string, number: number, input: unknown, revision: number, author: string): Promise<WorkflowVersion> {
      const document = parseInput(WorkflowDocument, input, "workflow");
      const library = await libraryRows(pool);
      // One statement checks and writes, so of two people saving the same revision exactly one wins.
      const { rows } = await pool.query(
        `UPDATE workflow_versions SET document = $4, author = $5, revision = revision + 1, updated_at = now()
         WHERE project_id::text = $1 AND number = $2 AND revision = $3 AND status = 'draft' RETURNING ${COLUMNS}`,
        [projectId, number, revision, JSON.stringify(dehydrate(document, library)), author],
      );
      if (rows.length > 0) return toVersion(rows[0], library);
      const current = await this.get(projectId, number);
      if (current.status !== "draft") throw versionImmutable();
      throw revisionConflict(current.revision);
    },

    /** The version in force changes in place: same number, under the checks of an activation and the lock of the moves, so no move sees half of it.
     *  Apart from saveDraft on purpose: an autosave of a draft that someone just put in force must be refused, never applied. */
    async saveInForce(projectId: string, number: number, input: unknown, revision: number, author: string): Promise<WorkflowVersion> {
      const document = parseInput(WorkflowDocument, input, "workflow");
      const { context, statuses, storyStatuses } = await liveOf(projectId);
      try {
        return await withProjectLock(pool, projectId, (client) => withTransaction(client, async () => {
          await client.query("SELECT 1 FROM projects WHERE id = $1 FOR UPDATE", [projectId]);
          const library = await libraryRows(client);
          const { rows } = await client.query(`SELECT ${COLUMNS} FROM workflow_versions WHERE project_id = $1 AND number = $2`, [projectId, number]);
          if (rows.length === 0) throw versionNotFound(number);
          const before = toVersion(rows[0], library);
          if (before.status !== "active") throw new Problem(409, "version-not-in-force", "This version is not in force", "Only the version in force is changed in place. Read the versions again.");
          if (before.revision !== revision) throw revisionConflict(before.revision);
          const invalid = workflowInvalid(document, context) ?? connectorUnwritable(planActivation({ ...before, document }, before, statuses, storyStatuses).connectorWrites);
          if (invalid) throw invalid;
          const after = await client.query(`UPDATE workflow_versions SET document = $3, author = $4, revision = revision + 1, updated_at = now() WHERE project_id = $1 AND number = $2 RETURNING ${COLUMNS}`,
            [projectId, number, JSON.stringify(dehydrate(document, library)), author]);
          const changes = diffWorkflows(before.document, document);
          await recordEvent(client, projectId, {
            actor: author, type: "configuration", summary: `Workflow ${before.release} edited in force: ${changes.map((c) => c.subject).join(", ") || "layout"}`, workflowVersion: number,
            steps: changes.length === 0 ? [{ name: "Layout", outcome: "done", detail: "Only positions on the canvas." }] : changes.map((c) => ({ name: c.subject, outcome: "done" as const, detail: `${c.kind}: ${c.detail}` })),
          });
          return toVersion(after.rows[0], library);
        }));
      } catch (error) {
        if (error instanceof ProjectLockBusyError) throw new Problem(409, "busy", "A move is running", "NOMOS changes the workflow in force between moves. Repeat the same request in a moment.");
        throw error;
      }
    },
  };
}
export type Workflows = ReturnType<typeof createWorkflows>;
