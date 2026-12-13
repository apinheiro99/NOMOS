import type pg from "pg";
import { AuditEvent, DEFAULT_ACTOR, requiredArtifact, simulate, writeArtifact, type Actor, type ArtifactInput, type ActorDirectory, type Simulation, type WorkflowDocument, type WrittenArtifact, type WorkflowState } from "@nomos/shared";
import type { createActors } from "../actors/actors.js";
import { recordEvent, toEvent } from "../audit/audit.js";
import { ProjectLockBusyError, withProjectLock, withTransaction } from "../db/project-lock.js";
import { Problem, idempotencyKeyRequired, parseInput, pick } from "../problem.js";
import type { ConnectorTask, ProjectSource, createProjects } from "../projects/projects.js";
import type { Workflows } from "../workflows/workflows.js";

type Deps = { projects: ReturnType<typeof createProjects>; workflows: Workflows; actors: ReturnType<typeof createActors> };
type Request = { item: number; to: string; actor: string; artifact?: ArtifactInput };
/** UNCERTAIN: the Connector did not say whether it wrote. It must not be repeated. */
export type ExecutionAnswer = Omit<Simulation, "decision" | "steps"> & { decision: "ALLOW" | "DENY" | "UNCERTAIN"; item: number; from: string; to: string; workflowVersion: number; destinations: string[]; artifact?: WrittenArtifact; steps: { name: string; outcome: "pass" | "fail" | "done" | "uncertain"; detail: string }[] };
type Open = { id: string; item_ref: number; item_version: number; from_state: string; to_state: string; to_status: string; answer: ExecutionAnswer; status: "PENDING" | "UNCERTAIN" };

/** Longer than the limit of one request in the Connector client: a login that hangs ends there as a refusal, and only a lost write is UNCERTAIN. */
const WRITE_LIMIT_MS = 45_000;
const Settlement = AuditEvent.shape.resolution.unwrap().pick({ outcome: true, note: true });

const destinationsOf = ({ states, transitions }: WorkflowDocument, from: string) => transitions.filter((t) => t.from === from).flatMap((t) => states.filter((s) => s.id === t.to));

/** Moves work items in the Connector under the active workflow. Everything that decides is read again under the project lock. */
export function createExecutions(pool: pg.Pool, source: ProjectSource, { projects, workflows, actors }: Deps, writeLimitMs = WRITE_LIMIT_MS) {
  async function load(projectId: string) {
    const project = await projects.get(projectId);
    if (project.activeVersion === null) throw new Problem(409, "no-active-workflow", "No workflow in force", "Activate a workflow of this project first.");
    const [{ document, number }, directory, tasks] = await Promise.all([workflows.get(projectId, project.activeVersion), actors.get(projectId), projects.liveTasks(project.connectorProject)]);
    return { project, document, number, directory, tasks };
  }
  const find = (tasks: ConnectorTask[], ref: number) => {
    const task = tasks.find((t) => t.ref === ref);
    if (!task) throw new Problem(404, "item-not-found", "Work item not found", `There is no Task #${ref} in the Connector project.`);
    return task;
  };
  const stateOf = (document: WorkflowDocument, task: ConnectorTask): WorkflowState => {
    const state = document.states.find((s) => s.connectorStatus === task.status);
    if (!state) throw new Problem(409, "unknown-state", "The item is outside the workflow", `Task #${task.ref} is in a status that no State of the active workflow maps to. Move it in the Connector, or map the status.`);
    return state;
  };
  const judge = (document: WorkflowDocument, directory: ActorDirectory, task: ConnectorTask, from: WorkflowState, to: WorkflowState, actor: Actor, artifact?: ArtifactInput | null) =>
    simulate(document, directory, { stateId: from.id, toId: to.id, actorId: actor.id, itemType: "task", ownerId: task.owner === null ? null : directory.actors.find((a) => a.account === task.owner)?.id ?? task.owner, artifact });

  /** The Tasks that count against the limit: those the Connector shows in an active State, plus moves into one that are not settled yet. */
  function activeRefs(document: WorkflowDocument, tasks: ConnectorTask[], open: Open[]): number[] {
    const active = new Set(document.states.filter((s) => s.active).map((s) => s.connectorStatus));
    const now = tasks.filter((t) => active.has(t.status)).map((t) => t.ref);
    return [...now, ...open.filter((o) => active.has(o.to_status) && !now.includes(o.item_ref)).map((o) => o.item_ref)];
  }

  /** Null when the move keeps the limit. A limit already broken from outside may stay as it is, never get worse. */
  function overLimit(document: WorkflowDocument, tasks: ConnectorTask[], open: Open[], from: WorkflowState, to: WorkflowState): string | null {
    const max = document.settings.maxActiveTasks;
    if (max === null || !to.active || from.active) return null;
    const all = activeRefs(document, tasks, open);
    return all.length + 1 <= max ? null : `At most ${max} active Task${max === 1 ? "" : "s"}: ${all.map((r) => `#${r}`).join(", ")} already ${all.length === 1 ? "is" : "are"}. Finish or move ${all.length === 1 ? "it" : "one"} first.`;
  }

  async function settle(client: pg.PoolClient, projectId: string, id: string, status: "SUCCEEDED" | "FAILED" | "UNCERTAIN", answer: ExecutionAnswer, actor: string): Promise<void> {
    await withTransaction(client, async () => {
      await client.query("UPDATE transition_executions SET status = $2, answer = $3, finished_at = now() WHERE id = $1", [id, status, JSON.stringify(answer)]);
      await recordEvent(client, projectId, {
        actor, type: "transition", summary: `Task #${answer.item}: ${answer.from} → ${answer.to}`, workflowVersion: answer.workflowVersion, steps: answer.steps,
        result: ({ SUCCEEDED: "allow", FAILED: "deny", UNCERTAIN: "uncertain" } as const)[status], executionId: id,
      });
    });
  }

  /** Writes whose end nobody saw: what the Connector shows now proves those it can. A write still not shown may land later, so it waits as UNCERTAIN for a person. */
  async function reconcile(client: pg.PoolClient, projectId: string, tasks: ConnectorTask[]): Promise<Open[]> {
    const { rows } = await client.query<Open>("SELECT id, item_ref, item_version, from_state, to_state, to_status, answer, status FROM transition_executions WHERE project_id = $1 AND status IN ('PENDING', 'UNCERTAIN') ORDER BY id", [projectId]);
    const left: Open[] = [];
    for (const open of rows) {
      if (tasks.find((t) => t.ref === open.item_ref)?.status === open.to_status) {
        const detail = "The Connector shows the item in the new State.";
        await settle(client, projectId, open.id, "SUCCEEDED", { ...open.answer, decision: "ALLOW", reason: detail, steps: [...open.answer.steps, { name: "Reconciliation", outcome: "done", detail }] }, "NOMOS");
        await client.query("UPDATE audit_events SET resolution = $2 WHERE execution_id = $1 AND result = 'uncertain'", [open.id, JSON.stringify({ outcome: "succeeded", note: detail, at: new Date().toISOString() })]);
      } else {
        left.push(open);
        if (open.status === "PENDING") await settle(client, projectId, open.id, "UNCERTAIN", open.answer, "NOMOS");
      }
    }
    return left;
  }

  return {
    /** A person settles an uncertain move, once. It reads the Connector but never writes in it. */
    async resolve(projectId: string, eventId: string, body: unknown, key: string | undefined) {
      if (!key || key.length > 200) throw idempotencyKeyRequired();
      const { outcome, note } = parseInput(Settlement, body, "resolution");
      const { id, connectorProject } = await projects.get(projectId);
      try {
        return await withProjectLock(pool, id, async (client) => {
          const { rows: [row] } = await client.query(`SELECT * FROM audit_events WHERE project_id = $1 AND id = $2`, [id, /^\d{1,18}$/.test(eventId) ? eventId : "0"]);
          if (!row) throw new Problem(404, "event-not-found", "Event not found", "The event does not exist in this project.");
          if (row.resolution) {
            if (row.resolution.key === key) return toEvent(row);
            throw new Problem(409, "already-settled", "Nothing to resolve", "This effect is already settled.");
          }
          if (row.result !== "uncertain" || row.execution_id === null) throw new Problem(409, "not-settleable", "Nothing to resolve", "Only an uncertain move recorded by this version of NOMOS can be settled.");
          const { rows: [run] } = await client.query<Open>("SELECT id, item_ref, to_status, answer, status FROM transition_executions WHERE id = $1 AND status = 'UNCERTAIN'", [row.execution_id]);
          if (!run) throw new Problem(409, "already-settled", "Nothing to resolve", "The Connector already settled this move.");
          const shown = (await projects.liveTasks(connectorProject)).find((t) => t.ref === run.item_ref)?.status === run.to_status;
          if (outcome === "failed" && shown) throw new Problem(409, "connector-shows-it", "The move happened", `The Connector shows Task #${run.item_ref} in the new State, so it cannot be settled as failed. Settle it as succeeded.`);
          const detail = `Settled by a person as ${outcome}: ${note}`;
          const answer = { ...run.answer, decision: outcome === "succeeded" ? "ALLOW" : "DENY", reason: detail, steps: [...run.answer.steps, { name: "Settlement", outcome: outcome === "succeeded" ? "done" : "fail", detail }] };
          return await withTransaction(client, async () => {
            await client.query("UPDATE transition_executions SET status = $2, answer = $3, finished_at = now() WHERE id = $1", [run.id, outcome === "succeeded" ? "SUCCEEDED" : "FAILED", JSON.stringify(answer)]);
            const { rows: [event] } = await client.query("UPDATE audit_events SET resolution = $2 WHERE id = $1 RETURNING *", [row.id, JSON.stringify({ outcome, note, at: new Date().toISOString(), key })]);
            return toEvent(event);
          });
        });
      } catch (error) {
        if (error instanceof ProjectLockBusyError) throw new Problem(409, "busy", "Another move is running", "NOMOS moves one item of a project at a time. Repeat the same request in a moment.");
        throw error;
      }
    },

    /** The Task to start next, read from the Connector now and never stored. It writes nothing and reserves nothing: moving it revalidates everything. */
    async next(projectId: string) {
      const { project, document, number, tasks } = await load(projectId);
      const { rows: open } = await pool.query<Open>("SELECT id, item_ref, item_version, from_state, to_state, to_status, answer, status FROM transition_executions WHERE project_id = $1 AND status IN ('PENDING', 'UNCERTAIN') ORDER BY id", [projectId]);
      const { maxActiveTasks: max, taskSelection: policy } = document.settings;
      const base = { workflowVersion: number, policy, maxActiveTasks: max };
      const active = activeRefs(document, tasks, open);
      if (max !== null && active.length >= max) return { ...base, item: null, reason: `The limit of ${max} active Task${max === 1 ? "" : "s"} is full: ${active.map((r) => `#${r}`).join(", ")}. Finish or move one first.` };
      const initial = new Set(document.states.filter((s) => s.initial && !s.active && !s.terminal).map((s) => s.connectorStatus));
      const busy = new Set(open.map((o) => o.item_ref));
      // Only the Sprints still open, in the order the Connector gives them. A Task outside every open Sprint is not planned work.
      const plan = await projects.livePlan(project.connectorProject);
      const sprints = new Map(plan.sprints.filter((m) => !m.closed).map((m) => [m.id, m]));
      const stories = new Map(plan.stories.map((u) => [u.id, u]));
      // Sprint, then Story position in that Sprint, then position on the board, then the Task number so two reads of the same board agree.
      // A Task without a Story comes after the Stories of its Sprint. Board positions are only compared inside one Story.
      const key = (t: ConnectorTask) => [sprints.get(t.sprint!)!.order, Number(t.sprint), t.story !== null && stories.has(t.story) ? stories.get(t.story)!.order : Infinity, Number(t.story), t.order, t.ref];
      const eligible = tasks.filter((t) => t.sprint !== null && sprints.has(t.sprint) && initial.has(t.status) && !busy.has(t.ref)).sort((a, b) => { const x = key(a), y = key(b); const i = x.findIndex((v, n) => v !== y[n]); return i < 0 ? 0 : x[i] < y[i] ? -1 : 1; });
      const task = policy === "FIRST" ? eligible[0] : eligible.at(-1);
      if (!task) return { ...base, item: null, reason: "No Task of an open Sprint is waiting in an initial State of the workflow." };
      return { ...base, item: task.ref, subject: task.subject, owner: task.owner, reason: `Task #${task.ref} is the ${policy === "FIRST" ? "first" : "last"} of ${eligible.length} waiting in Sprint, Story and board order.`, eligible: eligible.map((t) => t.ref) };
    },

    /** Where an item can go now, for this actor. It writes nothing. */
    async transitions(projectId: string, { item, actor }: Omit<Request, "to">) {
      const { document, number, directory, tasks } = await load(projectId);
      const task = find(tasks, item), from = stateOf(document, task), who = pick(directory.actors, actor, "actor");
      return {
        item, subject: task.subject, state: from.name, owner: task.owner, workflowVersion: number,
        transitions: destinationsOf(document, from.id).map((to) => {
          const { decision, reason } = judge(document, directory, task, from, to, who);
          const full = decision === "ALLOW" ? overLimit(document, tasks, [], from, to) : null;
          const model = requiredArtifact(document, document.transitions.find((t) => t.from === from.id && t.to === to.id)!);
          return { to: to.name, ...(full ? { decision: "DENY", reason: full } : { decision, reason }), ...(model && { artifact: { name: model.name, version: model.version, sections: model.sections } }) };
        }),
      };
    },

    async execute(projectId: string, { item, to: wanted, actor, artifact }: Request, key: string | undefined, agent?: string): Promise<ExecutionAnswer> {
      if (!key || key.length > 200) throw idempotencyKeyRequired();
      const { id } = await projects.get(projectId);
      try {
        return await withProjectLock(pool, id, async (client) => {
          const { project, document, number, directory, tasks } = await load(id);
          const open = await reconcile(client, id, tasks);
          const repeated = (await client.query<{ answer: ExecutionAnswer }>("SELECT answer FROM transition_executions WHERE project_id = $1 AND idempotency_key = $2", [id, key])).rows[0];
          if (repeated) return repeated.answer;

          const task = find(tasks, item), from = stateOf(document, task);
          const to = pick(document.states, wanted, "state"), who = pick(directory.actors, actor, "actor");
          const verdict = judge(document, directory, task, from, to, who, artifact ?? null);
          const answer = (decision: ExecutionAnswer["decision"], reason: string, steps: ExecutionAnswer["steps"]): ExecutionAnswer =>
            ({ decision, reason, item, from: from.name, to: to.name, workflowVersion: number, destinations: destinationsOf(document, from.id).map((s) => s.name), steps });
          const passed = verdict.steps.filter((s) => s.outcome !== "planned") as ExecutionAnswer["steps"];
          const pending = open.find((o) => o.item_ref === item);
          const full = overLimit(document, tasks, open, from, to);
          const refusal = verdict.decision === "DENY" ? answer("DENY", verdict.reason, passed)
            : pending ? answer("DENY", "The result of the previous move of this item is still unknown. Look at it in Audit before moving it again.", [...passed, { name: "Previous move", outcome: "fail", detail: `${pending.from_state} → ${pending.to_state} is not settled.` }])
            : full ? answer("DENY", full, [...passed, { name: "Active limit", outcome: "fail", detail: full }]) : null;
          if (refusal) {
            await withTransaction(client, () => recordEvent(client, id, { actor: who.name, type: "transition", result: "deny", summary: `Task #${item}: ${from.name} → ${to.name}`, workflowVersion: number, steps: refusal.steps }));
            return refusal;
          }

          const transition = document.transitions.find((t) => t.from === from.id && t.to === to.id)!;
          const assignee = transition.effects.filter((e) => e.pill === "assign-actor").map((e) => (e.params.actor === DEFAULT_ACTOR ? directory.defaults.task : e.params.actor)).map((a) => directory.actors.find((x) => x.id === a)!).at(-1);
          const blocked = transition.effects.find((e) => e.pill === "set-blocked")?.params.value;
          const model = requiredArtifact(document, transition);
          let written: ReturnType<typeof writeArtifact> | undefined;
          if (model) {
            // The ones the item already has, oldest first. A reconciled write counts too: its row kept the reference.
            const before = (await client.query<{ artifact: WrittenArtifact }>("SELECT artifact FROM transition_executions WHERE project_id = $1 AND item_ref = $2 AND status = 'SUCCEEDED' AND artifact IS NOT NULL ORDER BY id", [id, item])).rows.map((r) => r.artifact);
            const { rows: [{ uuid }] } = await client.query<{ uuid: string }>("SELECT uuidv7() AS uuid");
            written = writeArtifact(model, artifact!, { id: uuid, from: from.name, to: to.name, author: who.name, written: before });
          }
          const unknown = answer("UNCERTAIN", "NOMOS stopped before seeing the result. Do not repeat it: the next move reads the Connector, and what it cannot prove a person settles in Audit.", [...passed, { name: "Connector", outcome: "uncertain", detail: "The write started and its end was not seen." }]);
          const { rows } = await client.query<{ id: string }>(
            `INSERT INTO transition_executions (project_id, idempotency_key, workflow_version, actor, item_ref, item_version, from_state, to_state, to_status, answer, artifact)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
            [id, key, number, who.name, item, task.version, from.name, to.name, to.connectorStatus, JSON.stringify(unknown), written && JSON.stringify(written.artifact)]);

          let timer: NodeJS.Timeout | undefined;
          const limit = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("no answer in time")), writeLimitMs); });
          try {
            await Promise.race([source.moveTask(project.connectorProject, task, { status: to.connectorStatus!, owner: assignee?.account, comment: written?.text, isBlocked: blocked === undefined ? undefined : blocked === "true" }, agent), limit]);
          } catch (error) {
            const { status = 0, message } = error as Error & { status?: number };
            process.stderr.write(`nomos executions: ${source.name} did not move #${item}: ${message}\n`);
            // Only an answer that refuses the request proves that nothing was written.
            // A login that failed before the write (Problem) proves it too.
            const refused = error instanceof Problem || (status >= 400 && status < 500);
            const detail = error instanceof Problem ? message : refused ? `${source.name} refused the change. The item probably changed a moment ago: read it and try again.` : `${source.name} did not say whether it moved the item.`;
            const failed = refused ? answer("DENY", detail, [...passed, { name: "Connector", outcome: "fail", detail }]) : { ...unknown, reason: `${detail} Do not repeat it: the next move reads the Connector, and what it cannot prove a person settles in Audit.` };
            await settle(client, id, rows[0].id, refused ? "FAILED" : "UNCERTAIN", failed, who.name);
            return failed;
          } finally {
            clearTimeout(timer);
          }
          const done = { ...answer("ALLOW", verdict.reason, [...passed, { name: "Connector", outcome: "done", detail: `${source.name} moved the item to ${to.name}.` }, ...(assignee ? [{ name: "Assign Actor", outcome: "done" as const, detail: `Assigned to ${assignee.name}.` }] : []), ...(blocked === undefined ? [] : [{ name: "Set Blocked", outcome: "done" as const, detail: blocked === "true" ? "The item is blocked." : "The item is not blocked." }])]), ...(written && { artifact: written.artifact }) };
          await settle(client, id, rows[0].id, "SUCCEEDED", { ...done, destinations: destinationsOf(document, to.id).map((s) => s.name) }, who.name);
          return { ...done, destinations: destinationsOf(document, to.id).map((s) => s.name) };
        });
      } catch (error) {
        if (error instanceof ProjectLockBusyError) throw new Problem(409, "busy", "Another move is running", "NOMOS moves one item of a project at a time. Repeat the same request in a moment.");
        throw error;
      }
    },
  };
}
