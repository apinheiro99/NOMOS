import type pg from "pg";
import { assigneeId, assigneeRefusal, type WorkflowDocument } from "@nomos/shared";
import type { createActors } from "../actors/actors.js";
import type { GovernedProperty, NomosConnector } from "../connectors/connector.js";
import { recordEvent } from "../audit/audit.js";
import { withTransaction } from "../db/project-lock.js";
import { Problem } from "../problem.js";
import type { Workflows } from "../workflows/workflows.js";

/** The refusal of a direct call that would change what the active workflow of the project governs, or the arguments NOMOS completed; null when it may run as sent. `caller`: the agent that holds the token. */
export type Admission = (connector: NomosConnector, tool: string, args: Record<string, unknown>, caller?: string) => Promise<Problem | { args: Record<string, unknown> } | null>;

/** Whether the workflow in force owns a property: only what one of its States, Guards or Effects reads or writes. */
function governs({ states, transitions }: WorkflowDocument, property: GovernedProperty): boolean {
  const [type, name] = property.split(".") as ["task" | "story", string];
  // Agents never change who is assigned: that is what the Transitions are for.
  if (name === "owner") return true;
  const own = new Set(states.filter((s) => s.itemType === type).map((s) => s.id));
  const uses = transitions.filter((t) => own.has(t.from)).flatMap((t) => [...t.guards, ...t.effects]).map((u) => u.pill);
  if (name === "status") return type === "task" || own.size > 0;
  if (name === "blocked") return uses.includes("set-blocked");
  // The Task's Story decides when a Story may close.
  return transitions.some((t) => t.guards.some((g) => g.pill === "tasks-closed"));
}

const WORDS: Record<GovernedProperty, string> = {
  "task.status": "the status of its Tasks", "task.owner": "who is assigned to its Tasks", "task.blocked": "whether its Tasks are blocked", "task.parent": "the Story of its Tasks",
  "story.status": "the status of its Stories", "story.blocked": "whether its Stories are blocked",
  "story.owner": "who is assigned to its Stories", "issue.owner": "who is assigned to its Issues", "epic.owner": "who is assigned to its Epics",
};

/** The one door between MCP and the tools of a Connector. A call passes whole or not at all. */
export function createAdmission(pool: pg.Pool, workflows: Workflows, actors: ReturnType<typeof createActors>): Admission {
  async function refuse(project: string, version: number, tool: string, actor: string, code: string, title: string, detail: string): Promise<Problem> {
    const client = await pool.connect();
    try {
      await withTransaction(client, () => recordEvent(client, project, { actor, type: "transition", result: "deny", summary: `Direct call refused: ${tool}`, workflowVersion: version, steps: [{ name: "Admission", outcome: "fail", detail }] }));
    } finally {
      client.release();
    }
    return new Problem(403, code, title, detail);
  }
  return async (connector, tool, args, caller) => {
    const declaration = connector.mutates[tool];
    // Fail closed: a tool that nobody described may write anything.
    if (!declaration) return connector.reads.has(tool) ? null : new Problem(403, "undeclared-tool", "Unknown tool", `${tool} does not say what it changes, so NOMOS does not run it.`);
    const change = await declaration(args);
    if (!change || (change.properties.length === 0 && !change.comment && !change.creates)) return null;
    const { rows } = await pool.query<{ id: string; name: string; version: number }>(
      `SELECT p.id, p.name, v.number AS version FROM projects p JOIN connector_bindings b ON b.project_id = p.id JOIN workflow_versions v ON v.project_id = p.id AND v.status = 'active'
       WHERE b.connector = $1 AND b.connector_project = $2`, [connector.id, change.project]);
    if (rows.length === 0) return null;
    const { id, name, version } = rows[0];
    const document = (await workflows.get(id, version)).document;
    const { states } = document;
    // A Story comment is governed only when the workflow has Stories.
    if (change.comment && (change.comment.kind === "task" || states.some((s) => s.itemType === "story"))) {
      const directory = await actors.get(id);
      const me = directory.actors.find((a) => a.name === caller);
      const why = me ? assigneeRefusal(directory, assigneeId(directory, change.comment.owner, me.id), me.id, "comments on") : "Only the assignee comments on a card, and a call without your own token does not say who you are.";
      if (why) return refuse(id, version, tool, me?.name ?? "MCP", "not-the-assignee", "Not your card", why);
    }
    const initial = states.find((s) => s.initial && s.itemType === "task");
    // A Task born in the initial State changes no status.
    const born = change.bornIn !== undefined && change.bornIn !== null && change.bornIn === initial?.connectorStatus;
    const governed = change.properties.filter((p) => governs(document, p) && !(born && p === "task.status"));
    if (governed.length > 0) {
      const detail = governed.every((p) => p === "story.status")
        ? `The workflow of "${name}" governs the status of its Stories, so ${tool} cannot change it. NOMOS moves a Story with nomos_execute_transition (item_type story) and takes it to its readiness State by itself when the last Task closes. Other fields can be sent without the status.`
        : governed.includes("task.status") && change.bornIn !== undefined
        ? `The workflow of "${name}" starts every Task in ${initial?.name ?? "its initial State"}. Create it there, then move it with nomos_execute_transition.`
        : change.creates
        ? `The workflow of "${name}" governs who is assigned: a new card goes to who creates its type, set in Actors. Send ${tool} without an assignee.`
        : `The workflow of "${name}" governs ${governed.map((p) => WORDS[p]).join(" and ")}, so ${tool} cannot change it. Use nomos_execute_transition to move the item. Other fields can be sent without it.`;
      return refuse(id, version, tool, "MCP", "governed-property", "The workflow governs this", detail);
    }
    if (!change.creates) return null;
    // Who creates each type of item is its first assignee.
    const { kind, assign } = change.creates;
    const directory = await actors.get(id);
    const creator = directory.actors.find((a) => a.id === directory.defaults[kind]);
    if (!creator) return null;
    const completed = await assign?.(creator.account);
    if (completed) return { args: completed };
    const why = assign ? `${creator.name} creates this type of item, but the account "${creator.account}" is not a member of the Connector project. Add it there, or change the account in Actors.`
      : `${creator.name} creates this type of item and is its first assignee, which ${tool} cannot name. Create them one at a time.`;
    return refuse(id, version, tool, caller ?? "MCP", "no-first-assignee", "Nobody would own it", why);
  };
}
