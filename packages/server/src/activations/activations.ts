import { createHash } from "node:crypto";
import type pg from "pg";
import { hasErrors, nextRelease, planActivation, validateWorkflow, type ActivationPlan, type Drift, type WorkflowVersion } from "@nomos/shared";
import type { createActors } from "../actors/actors.js";
import { recordEvent } from "../audit/audit.js";
import { withTransaction } from "../db/project-lock.js";
import { Problem, idempotencyKeyRequired, revisionConflict } from "../problem.js";
import type { createProjects } from "../projects/projects.js";
import { type createWorkflows } from "../workflows/workflows.js";

type Deps = { projects: ReturnType<typeof createProjects>; workflows: ReturnType<typeof createWorkflows>; actors: ReturnType<typeof createActors> };

/** Puts a version in force. It does not write in the Connector yet, so a workflow that needs that is refused instead of half applied. */
export function createActivations(pool: pg.Pool, { projects, workflows, actors }: Deps) {
  const read = async (projectId: string, number: number) => {
    const version = await workflows.get(projectId, number);
    const active = (await workflows.versions(projectId)).find((v) => v.status === "active");
    return { version, active, statuses: await projects.liveStatuses(projectId), storyStatuses: await projects.liveStoryStatuses(projectId) };
  };
  return {
    async plan(projectId: string, number: number): Promise<ActivationPlan> {
      const { version, active, statuses, storyStatuses } = await read(projectId, number);
      return planActivation(version, active, statuses, storyStatuses);
    },

    async activate(projectId: string, number: number, revision: number, key: string | undefined, author: string): Promise<WorkflowVersion> {
      if (!key || key.length > 200) throw idempotencyKeyRequired();
      const project = await projects.get(projectId);
      const repeated = async () => (await pool.query("SELECT version FROM workflow_activations WHERE project_id = $1 AND idempotency_key = $2", [project.id, key])).rows[0]?.version as number | undefined;
      const done = await repeated();
      if (done !== undefined) return workflows.get(projectId, done);

      const { statuses, storyStatuses } = await read(projectId, number);
      const context = { capabilities: project.capabilities, statuses: statuses.map((s) => s.id), storyStatuses: storyStatuses.map((s) => s.id), actors: (await actors.get(projectId)).actors.map((a) => a.id) };
      const client = await pool.connect();
      let activated = number;
      try {
        await withTransaction(client, async () => {
          await client.query("SELECT 1 FROM projects WHERE id = $1 FOR UPDATE", [project.id]);
          // Everything is checked again under the lock: only what is read here decides.
          const again = (await client.query("SELECT version FROM workflow_activations WHERE project_id = $1 AND idempotency_key = $2", [project.id, key])).rows[0];
          if (again) return void (activated = again.version);
          const all = await workflows.versions(projectId, client);
          const version = all.find((v) => v.number === number)!;
          const active = all.find((v) => v.status === "active");
          if (version.status === "active") throw new Problem(409, "version-in-force", "This version is in force already", "Choose another version.");
          if (version.revision !== revision) throw revisionConflict(version.revision);
          if (hasErrors(validateWorkflow(version.document, context))) throw new Problem(422, "workflow-invalid", "The workflow has errors", "Open Problems in the editor, fix the errors and try again.");
          const { connectorWrites, replaces } = planActivation(version, active, statuses, storyStatuses);
          if (connectorWrites.length > 0) throw new Problem(422, "connector-writes-unsupported", "NOMOS cannot change the Connector yet", `Do this in the Connector first, map the States to the result and try again: ${connectorWrites.join("; ")}.`);
          await client.query("UPDATE workflow_versions SET status = 'archived' WHERE project_id = $1 AND status = 'active'", [project.id]);
          // A save does not take the project row: naming the revision keeps an unchecked document from slipping in here.
          const { rowCount } = await client.query("UPDATE workflow_versions SET status = 'active', activated_at = now(), release = coalesce(release, $4) WHERE project_id = $1 AND number = $2 AND revision = $3", [project.id, number, revision, nextRelease(all)]);
          if (rowCount === 0) throw revisionConflict((await workflows.get(projectId, number)).revision);
          await client.query("UPDATE connector_bindings SET imported_at = now() WHERE project_id = $1", [project.id]);
          const hash = createHash("sha256").update(JSON.stringify(version.document)).digest("hex");
          await client.query("INSERT INTO workflow_activations (project_id, version, idempotency_key, document_sha256) VALUES ($1, $2, $3, $4)", [project.id, number, key, hash]);
          await recordEvent(client, project.id, { actor: author, type: "activation", summary: `Workflow v${number} activated`, workflowVersion: number, steps: [{ name: "Activation", outcome: "done", detail: replaces ? `v${number} replaced v${replaces}.` : "First active version." }] });
        });
      } finally {
        client.release();
      }
      return workflows.get(projectId, activated);
    },

    /** Compares the version in force with the Connector as it is now. */
    async drift(projectId: string): Promise<Drift | null> {
      const active = (await workflows.versions(projectId)).find((v) => v.status === "active");
      if (!active) return null;
      const [tasks, stories] = [await projects.liveStatuses(projectId), await projects.liveStoryStatuses(projectId)];
      const differences = active.document.states.flatMap((s) => {
        const status = (s.itemType === "story" ? stories : tasks).find((x) => x.id === s.connectorStatus);
        if (!status) return [`Status "${s.name}" no longer exists in the Connector.`];
        return status.name === s.name ? [] : [`Status "${s.name}" was renamed to "${status.name}" in the Connector.`];
      });
      return differences.length > 0 ? { detectedAt: new Date().toISOString(), differences } : null;
    },
  };
}
