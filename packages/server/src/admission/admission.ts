import type pg from "pg";
import type { WorkflowDocument } from "@nomos/shared";
import type { GovernedProperty, NomosConnector } from "../connectors/connector.js";
import { recordEvent } from "../audit/audit.js";
import { withTransaction } from "../db/project-lock.js";
import { Problem } from "../problem.js";
import type { Workflows } from "../workflows/workflows.js";

/** The refusal of a direct call that would change what the active workflow of the project governs; null when it may run. */
export type Admission = (connector: NomosConnector, tool: string, args: Record<string, unknown>) => Promise<Problem | null>;

/** Whether the workflow in force owns a property: only what one of its States, Guards or Effects reads or writes. */
function governs({ states, transitions }: WorkflowDocument, property: GovernedProperty): boolean {
  const [type, name] = property.split(".") as ["task" | "story", string];
  const own = new Set(states.filter((s) => s.itemType === type).map((s) => s.id));
  const uses = transitions.filter((t) => own.has(t.from)).flatMap((t) => [...t.guards, ...t.effects]).map((u) => u.pill);
  if (name === "status") return type === "task" || own.size > 0;
  if (name === "owner") return uses.some((pill) => pill === "owner-required" || pill.startsWith("assign-"));
  if (name === "blocked") return uses.includes("set-blocked");
  // The Task's Story decides when a Story may close.
  return transitions.some((t) => t.guards.some((g) => g.pill === "tasks-closed"));
}

const WORDS: Record<GovernedProperty, string> = {
  "task.status": "the status of its Tasks", "task.owner": "who owns its Tasks", "task.blocked": "whether its Tasks are blocked", "task.parent": "the Story of its Tasks",
  "story.status": "the status of its Stories", "story.blocked": "whether its Stories are blocked",
};

/** The one door between MCP and the tools of a Connector. A call passes whole or not at all. */
export function createAdmission(pool: pg.Pool, workflows: Workflows): Admission {
  return async (connector, tool, args) => {
    const declaration = connector.mutates[tool];
    // Fail closed: a tool that nobody described may write anything.
    if (!declaration) return connector.reads.has(tool) ? null : new Problem(403, "undeclared-tool", "Unknown tool", `${tool} does not say what it changes, so NOMOS does not run it.`);
    const change = await declaration(args);
    if (!change || change.properties.length === 0) return null;
    const { rows } = await pool.query<{ id: string; name: string; version: number }>(
      `SELECT p.id, p.name, v.number AS version FROM projects p JOIN connector_bindings b ON b.project_id = p.id JOIN workflow_versions v ON v.project_id = p.id AND v.status = 'active'
       WHERE b.connector = $1 AND b.connector_project = $2`, [connector.id, change.project]);
    if (rows.length === 0) return null;
    const { id, name, version } = rows[0];
    const document = (await workflows.get(id, version)).document;
    const { states } = document;
    const governed = change.properties.filter((p) => governs(document, p));
    if (governed.length === 0) return null;
    const initial = states.find((s) => s.initial && s.itemType === "task");
    if (change.bornIn !== undefined && change.bornIn !== null && change.bornIn === initial?.connectorStatus) return null;

    const detail = governed.every((p) => p === "story.status")
      ? `The workflow of "${name}" governs the status of its Stories, so ${tool} cannot change it. NOMOS moves a Story with nomos_execute_transition (item_type story) and takes it to its readiness State by itself when the last Task closes. Other fields can be sent without the status.`
      : change.bornIn !== undefined
      ? `The workflow of "${name}" starts every Task in ${initial?.name ?? "its initial State"}. Create it there, then move it with nomos_execute_transition.`
      : `The workflow of "${name}" governs ${governed.map((p) => WORDS[p]).join(" and ")}, so ${tool} cannot change it. Use nomos_execute_transition to move the item. Other fields can be sent without it.`;
    const client = await pool.connect();
    try {
      await withTransaction(client, () => recordEvent(client, id, { actor: "MCP", type: "transition", result: "deny", summary: `Direct call refused: ${tool}`, workflowVersion: version, steps: [{ name: "Admission", outcome: "fail", detail }] }));
    } finally {
      client.release();
    }
    return new Problem(403, "governed-property", "The workflow governs this", detail);
  };
}
