import type pg from "pg";
import type { NomosConnector } from "../connectors/connector.js";
import { recordEvent } from "../audit/audit.js";
import { withTransaction } from "../db/project-lock.js";
import { Problem } from "../problem.js";
import type { Workflows } from "../workflows/workflows.js";

/** The refusal of a direct call that would change what the active workflow of the project governs; null when it may run. */
export type Admission = (connector: NomosConnector, tool: string, args: Record<string, unknown>) => Promise<Problem | null>;

/** The one door between MCP and the tools of a Connector. A call passes whole or not at all. */
export function createAdmission(pool: pg.Pool, workflows: Workflows): Admission {
  return async (connector, tool, args) => {
    const change = await connector.mutates[tool]?.(args);
    if (!change || change.properties.length === 0) return null;
    const { rows } = await pool.query<{ id: string; name: string; version: number }>(
      `SELECT p.id, p.name, v.number AS version FROM projects p JOIN connector_bindings b ON b.project_id = p.id JOIN workflow_versions v ON v.project_id = p.id AND v.status = 'active'
       WHERE b.connector = $1 AND b.connector_project = $2`, [connector.id, change.project]);
    if (rows.length === 0) return null;
    const { id, name, version } = rows[0];
    const { states } = (await workflows.get(id, version)).document;
    // The status of a Story is governed only when the workflow has States for Stories.
    if (change.properties.every((p) => p === "story.status") && !states.some((s) => s.itemType === "story")) return null;
    const initial = states.find((s) => s.initial && s.itemType === "task");
    if (change.bornIn !== undefined && change.bornIn !== null && change.bornIn === initial?.connectorStatus) return null;

    const detail = change.properties.every((p) => p === "story.status")
      ? `The workflow of "${name}" governs the status of its Stories, so ${tool} cannot change it. NOMOS moves a Story with nomos_execute_transition (item_type story) and takes it to its readiness State by itself when the last Task closes. Other fields can be sent without the status.`
      : change.bornIn !== undefined
      ? `The workflow of "${name}" starts every Task in ${initial?.name ?? "its initial State"}. Create it there, then move it with nomos_execute_transition.`
      : `The workflow of "${name}" governs the status of its Tasks, so ${tool} cannot change it. Use nomos_execute_transition to move a Task. Other fields can be sent without the status.`;
    const client = await pool.connect();
    try {
      await withTransaction(client, () => recordEvent(client, id, { actor: "MCP", type: "transition", result: "deny", summary: `Direct call refused: ${tool}`, workflowVersion: version, steps: [{ name: "Admission", outcome: "fail", detail }] }));
    } finally {
      client.release();
    }
    return new Problem(403, "governed-property", "The workflow governs this", detail);
  };
}
