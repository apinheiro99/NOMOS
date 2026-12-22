import type pg from "pg";
import { AuditEvent, DEFAULT_ACTOR, assigneeId, defaultActorId, executionTypeOf, goneStates, requiredArtifact, simulate, recipientOf, writeArtifact, type Actor, type ExecutionType, type Notification, type ArtifactInput, type ArtifactModel, type ActorDirectory, type GovernedItem, type Simulation, type WorkflowDocument, type WrittenArtifact, type WorkflowState } from "@nomos/shared";
import type { createActors } from "../actors/actors.js";
import { recordEvent, toEvent } from "../audit/audit.js";
import { ProjectLockBusyError, withProjectLock, withTransaction } from "../db/project-lock.js";
import { Problem, idempotencyKeyRequired, parseInput, pick } from "../problem.js";
import type { ConnectorStory, ConnectorTask, ProjectSource, createProjects } from "../projects/projects.js";
import type { Notifications } from "../notifications/notifications.js";
import type { Templates } from "../templates/templates.js";
import type { Workflows } from "../workflows/workflows.js";

type Deps = { projects: ReturnType<typeof createProjects>; workflows: Workflows; actors: ReturnType<typeof createActors>; notifications: Notifications; templates: Templates };
/** type: the Task or the Story with that number. A Task is the default. */
type Request = { item: number; to: string; actor: string; artifact?: ArtifactInput; type?: GovernedItem };
type Live = ConnectorTask | ConnectorStory;
/** A status change the Connector reported, with statuses by name, as it gives them. */
export type StatusMove = { entity: "task" | "userstory"; ref: number; from: string; to: string; at: string };
/** The identity NOMOS signs with when it moves something by itself. It is not an actor of the project and grants nothing to anybody. */
const SYSTEM = "NOMOS";
/** Who must be told once the move is proved. Kept in the journal until then, so that every path that proves it leaves the same pointer. */
type Handoff = { itemKind: GovernedItem; itemRef: number; fromActor: string; toActor: string; itemTitle?: string; fromState?: string; toState?: string; movedBy?: string };
/** intent: what the idempotency key was used for. The key answers only for that. */
type Journaled = ExecutionAnswer & { handoff?: Handoff; intent?: string };
/** A request that has not started its write after this long writes nothing. */
const DEADLINE_MS = 30_000;
/** UNCERTAIN: the Connector did not say whether it wrote. It must not be repeated. */
export type ExecutionAnswer = Omit<Simulation, "decision" | "steps"> & { decision: "ALLOW" | "DENY" | "UNCERTAIN"; item: number; itemType?: GovernedItem; from: string; to: string; workflowVersion: number; destinations: string[]; artifact?: WrittenArtifact;
  /** Set on the answer of the Task that closed the last Task of its Story: what NOMOS did to the Story. */
  promotion?: { item: number; from: string; to: string; decision: "ALLOW" | "DENY" | "UNCERTAIN" };
  steps: { name: string; outcome: "pass" | "fail" | "done" | "uncertain"; detail: string }[] };
type History = { artifact: WrittenArtifact; actor: string }[];
type Open = { id: string; item_type: GovernedItem; item_ref: number; item_version: number; from_state: string; to_state: string; to_status: string; answer: ExecutionAnswer; status: "PENDING" | "UNCERTAIN" };
const OPEN = "SELECT id, item_type, item_ref, item_version, from_state, to_state, to_status, answer, status FROM transition_executions WHERE project_id = $1 AND status IN ('PENDING', 'UNCERTAIN') ORDER BY id";

/** Longer than the limit of one request in the Connector client: a login that hangs ends there as a refusal, and only a lost write is UNCERTAIN. */
const WRITE_LIMIT_MS = 45_000;
const Settlement = AuditEvent.shape.resolution.unwrap().pick({ outcome: true, note: true });

const transitionOf = ({ transitions }: WorkflowDocument, from: WorkflowState, to: WorkflowState) => transitions.find((t) => t.from === from.id && t.to === to.id);
const destinationsOf = ({ states, transitions }: WorkflowDocument, from: string) => transitions.filter((t) => t.from === from).flatMap((t) => states.filter((s) => s.id === t.to));
const statesOf = (document: WorkflowDocument, type: GovernedItem) => document.states.filter((s) => s.itemType === type);
/** Refs of the Tasks of a Story that are not in a final State. A Task in a status no State maps to is not known to be closed. */
const openTasksOf = (document: WorkflowDocument, tasks: ConnectorTask[], story: ConnectorStory) =>
  tasks.filter((t) => t.story === story.id && !statesOf(document, "task").some((s) => s.terminal && s.connectorStatus === t.status)).map((t) => t.ref);

/** Moves work items in the Connector under the active workflow. Everything that decides is read again under the project lock. */
/** What the version in force asks of the author. */
const asked = ({ name, version, sections, fieldRules }: ArtifactModel) => ({ name, version, sections, fieldRules });

const busy = () => new Problem(409, "busy", "Another move is running", "NOMOS moves one item of a project at a time. Repeat the same request in a moment.");

export function createExecutions(pool: pg.Pool, source: ProjectSource, { projects, workflows, actors, notifications, templates }: Deps, writeLimitMs = WRITE_LIMIT_MS, deadlineMs = DEADLINE_MS, now = Date.now) {
  async function load(projectId: string) {
    const project = await projects.get(projectId);
    if (project.activeVersion === null) throw new Problem(409, "no-active-workflow", "No workflow in force", "Activate a workflow of this project first.");
    const [{ document, number }, directory, tasks] = await Promise.all([workflows.get(projectId, project.activeVersion), actors.get(projectId), projects.liveTasks(project.connectorProject)]);
    // Stories are read only when the workflow governs them.
    const stories = statesOf(document, "story").length > 0 ? await projects.liveStories(project.connectorProject) : [];
    const statuses = await projects.liveStatuses(projectId);
    const storyStatuses = statesOf(document, "story").length > 0 ? await projects.liveStoryStatuses(projectId) : [];
    // A State whose column was deleted stops every move until the workflow is fixed.
    const gone = goneStates(document, statuses, storyStatuses).map((s) => s.name);
    return { project, document, number, directory, tasks, stories, gone };
  }
  type Loaded = Awaited<ReturnType<typeof load>>;
  const find = ({ tasks, stories }: Pick<Loaded, "tasks" | "stories">, type: GovernedItem, ref: number): Live => {
    const found = (type === "story" ? stories : tasks).find((t) => t.ref === ref);
    if (!found) throw new Problem(404, "item-not-found", "Work item not found", `There is no ${type === "story" ? "Story" : "Task"} #${ref} in the Connector project.`);
    return found;
  };
  const stateOf = (document: WorkflowDocument, type: GovernedItem, item: Live): WorkflowState => {
    const state = statesOf(document, type).find((s) => s.connectorStatus === item.status);
    if (!state) throw new Problem(409, "unknown-state", "The item is outside the workflow", `${type === "story" ? "Story" : "Task"} #${item.ref} is in a status that no State of the active workflow maps to. Move it in the Connector, or map the status.`);
    return state;
  };
  const judge = (document: WorkflowDocument, directory: ActorDirectory, type: GovernedItem, item: Live, tasks: ConnectorTask[], from: WorkflowState, to: WorkflowState, actor: Actor, artifact?: ArtifactInput | null, executionType?: ExecutionType | null) =>
    simulate(document, directory, {
      stateId: from.id, toId: to.id, actorId: actor.id, itemType: type, executionType, ownerId: assigneeId(directory, item.owner, actor.id), artifact,
      ...(type === "story" && { openTasks: openTasksOf(document, tasks, item as ConnectorStory) }),
    });

  /** The Execution Type of a Task, read from its card, only when this move asks for the project default actor. Null for a Story, for a move that names its actor, and for a card without one. */
  async function executionTypeFor(project: Pick<Loaded["project"], "connectorProject">, document: WorkflowDocument, type: GovernedItem, item: Live, from: WorkflowState, to: WorkflowState): Promise<ExecutionType | null> {
    const asks = type === "task" && (t => t && [...t.guards, ...t.effects].some((u) => u.pill === "assign-actor" && u.params.actor === DEFAULT_ACTOR))(transitionOf(document, from, to));
    return asks ? executionTypeOf((await projects.taskContext(project.connectorProject, item as ConnectorTask)).description) : null;
  }

  /** Null when the Task may start. A Task starts only under a Story that has started: its State is active. Without Story States in the workflow, or without a Story, nothing is asked. */
  function startRefusal(document: WorkflowDocument, stories: ConnectorStory[], type: GovernedItem, item: Live, from: WorkflowState, to: WorkflowState): string | null {
    const story = type === "task" ? (item as ConnectorTask).story : null;
    if (story === null || !to.active || from.active || statesOf(document, "story").length === 0) return null;
    const parent = stories.find((u) => u.id === story);
    if (!parent) return `The Story of Task #${item.ref} was not found in the Connector. Look at it there first.`;
    const state = statesOf(document, "story").find((s) => s.connectorStatus === parent.status);
    if (!state) return `Story #${parent.ref} is in a status that no Story State maps to, so Task #${item.ref} cannot start. Move the Story in the Connector, or map the status.`;
    return state.active ? null : `Story #${parent.ref} is in ${state.name} and has not started. Start the Story before its Tasks.`;
  }

  /** The Tasks that count against the limit: those the Connector shows in an active State, plus moves into one that are not settled yet. */
  function activeRefs(document: WorkflowDocument, tasks: ConnectorTask[], open: Open[]): number[] {
    const active = new Set(statesOf(document, "task").filter((s) => s.active).map((s) => s.connectorStatus));
    const now = tasks.filter((t) => active.has(t.status)).map((t) => t.ref);
    return [...now, ...open.filter((o) => o.item_type === "task" && active.has(o.to_status) && !now.includes(o.item_ref)).map((o) => o.item_ref)];
  }

  /** Null when the move keeps the limit. A limit already broken from outside may stay as it is, never get worse. Only Tasks count. */
  function overLimit(document: WorkflowDocument, tasks: ConnectorTask[], open: Open[], from: WorkflowState, to: WorkflowState): string | null {
    const max = document.settings.maxActiveTasks;
    if (max === null || to.itemType !== "task" || !to.active || from.active) return null;
    const all = activeRefs(document, tasks, open);
    return all.length + 1 <= max ? null : `At most ${max} active Task${max === 1 ? "" : "s"}: ${all.map((r) => `#${r}`).join(", ")} already ${all.length === 1 ? "is" : "are"}. Finish or move ${all.length === 1 ? "it" : "one"} first.`;
  }

  /** The journal row, and on success the pointer, in one transaction. A row becomes SUCCEEDED once, so the pointer is written once. */
  async function close(client: pg.PoolClient, projectId: string, id: string, status: "SUCCEEDED" | "FAILED" | "UNCERTAIN", { handoff, ...answer }: Journaled): Promise<void> {
    const { rowCount } = await client.query("UPDATE transition_executions SET status = $2, answer = $3, finished_at = now() WHERE id = $1 AND status IN ('PENDING', 'UNCERTAIN')", [id, status, JSON.stringify(status === "UNCERTAIN" ? { ...answer, handoff } : answer)]);
    if (rowCount && status === "SUCCEEDED" && handoff) await notifications.emit(client, projectId, handoff);
  }

  async function settle(client: pg.PoolClient, projectId: string, id: string, status: "SUCCEEDED" | "FAILED" | "UNCERTAIN", answer: Journaled, actor: string): Promise<void> {
    await withTransaction(client, async () => {
      await close(client, projectId, id, status, answer);
      await recordEvent(client, projectId, {
        actor, type: "transition", summary: `${answer.itemType === "story" ? "Story" : "Task"} #${answer.item}: ${answer.from} → ${answer.to}`, workflowVersion: answer.workflowVersion, steps: answer.steps,
        result: ({ SUCCEEDED: "allow", FAILED: "deny", UNCERTAIN: "uncertain" } as const)[status], executionId: id,
      });
    });
  }

  /** The artifacts written on an item by moves that happened, oldest first. */
  const historyOf = async (db: pg.Pool | pg.PoolClient, projectId: string, type: GovernedItem, item: number) =>
    (await db.query<{ artifact: WrittenArtifact; actor: string }>("SELECT artifact, actor FROM transition_executions WHERE project_id = $1 AND item_type = $3 AND item_ref = $2 AND status = 'SUCCEEDED' AND artifact IS NOT NULL ORDER BY id", [projectId, item, type])).rows;

  /** Who wrote the last artifact the move sends the item back to. `returnTo` is undefined when the move sends it back to nobody. */
  function returnedAuthor(document: WorkflowDocument, directory: ActorDirectory, history: History, from: WorkflowState, to: WorkflowState) {
    const returnTo = transitionOf(document, from, to)?.effects.find((e) => e.pill === "assign-author")?.params.artifact;
    const last = returnTo === undefined ? undefined : history.filter((r) => r.artifact.modelId === returnTo).at(-1);
    return { returnTo, returned: last && (directory.actors.find((a) => a.id === last.artifact.author) ?? directory.actors.find((a) => a.name === last.actor)) };
  }

  /** Who the effects of a Transition give the item to: the last one that assigns. Undefined when none does, or when it cannot be named. */
  const assigneeOf = (transition: WorkflowDocument["transitions"][number], directory: ActorDirectory, type: GovernedItem, executionType: ExecutionType | null | undefined, recipient?: Actor, returned?: Actor) =>
    transition.effects.flatMap((e) => e.pill === "assign-actor"
      ? [directory.actors.find((x) => x.id === (e.params.actor === DEFAULT_ACTOR ? defaultActorId(directory, type, executionType) : e.params.actor))]
      : e.pill === "assign-recipient" ? [recipient]
      : e.pill === "assign-author" ? [returned]
      : []).at(-1);

  /** Why a move is refused, or null. The preview and the move both ask here; the preview has no artifact yet. */
  function refusalOf({ document, directory, tasks, stories, gone }: Loaded, open: Open[], history: History, type: GovernedItem, item: Live, from: WorkflowState, to: WorkflowState, verdict: Simulation): { reason: string; step?: { name: string; detail: string } } | null {
    if (gone.length > 0) {
      const reason = `The column linked to ${gone.join(", ")} no longer exists in ${source.name}. Cards cannot be moved until this is fixed.`;
      return { reason, step: { name: "Connector column", detail: reason } };
    }
    if (verdict.decision === "DENY") return { reason: verdict.reason };
    const { returnTo, returned } = returnedAuthor(document, directory, history, from, to);
    if (returnTo !== undefined && !returned) {
      const reason = `No artifact of ${document.artifacts.find((a) => a.id === returnTo)?.name ?? returnTo} by an actor of this project is on the item, so there is nobody to send it back to.`;
      return { reason, step: { name: "Assign Author", detail: reason } };
    }
    const pending = open.find((o) => o.item_type === type && o.item_ref === item.ref);
    if (pending) return { reason: "The result of the previous move of this item is still unknown. Look at it in Audit before moving it again.", step: { name: "Previous move", detail: `${pending.from_state} → ${pending.to_state} is not settled.` } };
    const full = overLimit(document, tasks, open, from, to);
    if (full) return { reason: full, step: { name: "Active limit", detail: full } };
    const notStarted = startRefusal(document, stories, type, item, from, to);
    return notStarted ? { reason: notStarted, step: { name: "Story started", detail: notStarted } } : null;
  }

  /** Writes whose end nobody saw: what the Connector shows now proves those it can. A write still not shown may land later, so it waits as UNCERTAIN for a person. */
  async function reconcile(client: pg.PoolClient, projectId: string, live: Pick<Loaded, "project" | "tasks" | "stories">): Promise<Open[]> {
    const { rows } = await client.query<Open>(OPEN, [projectId]);
    const left: Open[] = [];
    for (const open of rows) {
      const item = (open.item_type === "story" ? live.stories : live.tasks).find((t) => t.ref === open.item_ref);
      // The status alone may be someone else's move. A Task written with an artifact carries its id in the comment of the same write: that is the proof.
      const marker = open.item_type === "task" && item ? (await client.query<{ id: string | null }>("SELECT artifact->>'id' AS id FROM transition_executions WHERE id = $1", [open.id])).rows[0].id : null;
      const ours = !marker || (await projects.taskContext(live.project.connectorProject, item as ConnectorTask)).comments.some((c) => c.includes(`Artifact: ${marker}`));
      if (item?.status === open.to_status && ours) {
        const detail = "The Connector shows the item in the new State.";
        try {
          await settle(client, projectId, open.id, "SUCCEEDED", { ...open.answer, decision: "ALLOW", reason: detail, steps: [...open.answer.steps, { name: "Reconciliation", outcome: "done", detail }] }, SYSTEM);
          await client.query("UPDATE audit_events SET resolution = $2 WHERE execution_id = $1 AND result = 'uncertain'", [open.id, JSON.stringify({ outcome: "succeeded", note: detail, at: new Date().toISOString() })]);
        } catch (error) {
          // Neither settled nor pointed: the next move tries both again.
          process.stderr.write(`nomos executions: #${open.item_ref} was not settled: ${(error as Error).message}\n`);
          left.push(open);
        }
      } else {
        left.push(open);
        if (open.status === "PENDING") await settle(client, projectId, open.id, "UNCERTAIN", open.answer, SYSTEM);
      }
    }
    return left;
  }

  /** What one move needs after it was decided: the same for a person's request and for the promotion NOMOS makes by itself. */
  type Move = {
    id: string; ctx: Pick<Loaded, "project" | "document" | "number" | "directory">; type: GovernedItem; item: Live; from: WorkflowState; to: WorkflowState;
    /** Name in the journal and author of the artifact. */ author: string; key: string; reason: string; passed: ExecutionAnswer["steps"]; executionType?: ExecutionType | null; deadline: number; intent?: string;
    /** Written as a comment of the item. The model and effort are the author's claim: a system artifact has none. */ artifact?: Pick<ArtifactInput, "sections"> & Partial<ArtifactInput>; agent?: string;
  };

  /** Writes the move in the Connector and settles it in the journal. Nothing before this point wrote anything. */
  async function perform(client: pg.PoolClient, { id, ctx: { project, document, number, directory }, type, item, from, to, author, key, reason, passed, executionType, artifact, agent, deadline, intent }: Move): Promise<ExecutionAnswer> {
    const item_ref = item.ref;
    const answer = (decision: ExecutionAnswer["decision"], why: string, steps: ExecutionAnswer["steps"]): ExecutionAnswer =>
      ({ decision, reason: why, item: item_ref, itemType: type, from: from.name, to: to.name, workflowVersion: number, destinations: destinationsOf(document, from.id).map((s) => s.name), steps });
    const transition = document.transitions.find((t) => t.from === from.id && t.to === to.id)!;
    const history = await historyOf(client, id, type, item_ref);
    const before = history.map((r) => r.artifact);
    const recipient = transition.effects.some((e) => e.pill === "assign-recipient") ? recipientOf(directory.actors, artifact as ArtifactInput | undefined) : undefined;
    const { returned } = returnedAuthor(document, directory, history, from, to);
    const assignee = assigneeOf(transition, directory, type, executionType, recipient, returned);
    const blocked = transition.effects.find((e) => e.pill === "set-blocked")?.params.value;
    const model = requiredArtifact(document, transition);
    let written: ReturnType<typeof writeArtifact> | undefined;
    if (model) {
      const { rows: [{ uuid }] } = await client.query<{ uuid: string }>("SELECT uuidv7() AS uuid");
      const authorId = directory.actors.find((a) => a.name === author)?.id;
      written = writeArtifact(model, artifact!, { id: uuid, from: from.name, to: to.name, author, authorId, recipient: recipient?.id, workflowVersion: number, written: before });
    }
    // Decided before the write and journaled with it: whoever proves the move later knows whom to tell.
    const current = directory.actors.find((a) => a.name === author);
    const next = assignee ?? directory.actors.find((a) => a.account === item.owner);
    const fromActor = current?.id ?? (author === SYSTEM ? SYSTEM : undefined);
    const handoff: Handoff | undefined = fromActor && next && next.id !== fromActor ? { itemKind: type, itemRef: item_ref, fromActor, toActor: next.id, itemTitle: item.subject, fromState: from.name, toState: to.name, movedBy: author } : undefined;
    const unknown = answer("UNCERTAIN", "NOMOS stopped before seeing the result. Do not repeat it: the next move reads the Connector, and what it cannot prove a person settles in Audit.", [...passed, { name: "Connector", outcome: "uncertain", detail: "The write started and its end was not seen." }]);
    // Nothing is journaled, so the same key may be used again.
    if (now() >= deadline) {
      const detail = "The request ran out of time before the write. Nothing was written: repeat it.";
      return answer("DENY", detail, [...passed, { name: "Deadline", outcome: "fail", detail }]);
    }
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO transition_executions (project_id, idempotency_key, workflow_version, actor, item_type, item_ref, item_version, from_state, to_state, to_status, answer, artifact)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
      [id, key, number, author, type, item_ref, item.version, from.name, to.name, to.connectorStatus, JSON.stringify({ ...unknown, handoff, intent }), written && JSON.stringify(written.artifact)]);

    let timer: NodeJS.Timeout | undefined;
    const limit = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("no answer in time")), writeLimitMs); });
    try {
      const change = { status: to.connectorStatus!, owner: assignee?.account, comment: written?.text, isBlocked: blocked === undefined ? undefined : blocked === "true" };
      await Promise.race([type === "story" ? source.moveStory(project.connectorProject, item as ConnectorStory, change, agent) : source.moveTask(project.connectorProject, item as ConnectorTask, change, agent), limit]);
    } catch (error) {
      const { status = 0, message } = error as Error & { status?: number };
      process.stderr.write(`nomos executions: ${source.name} did not move #${item_ref}: ${message}\n`);
      // Only an answer that refuses the request proves that nothing was written.
      // A login that failed before the write (Problem) proves it too.
      const refused = error instanceof Problem || (status >= 400 && status < 500);
      const detail = error instanceof Problem ? message : refused ? `${source.name} refused the change. The item probably changed a moment ago: read it and try again.` : `${source.name} did not say whether it moved the item.`;
      const failed = refused ? answer("DENY", detail, [...passed, { name: "Connector", outcome: "fail", detail }]) : { ...unknown, reason: `${detail} Do not repeat it: the next move reads the Connector, and what it cannot prove a person settles in Audit.` };
      await settle(client, id, rows[0].id, refused ? "FAILED" : "UNCERTAIN", { ...failed, handoff, intent }, author);
      return failed;
    } finally {
      clearTimeout(timer);
    }
    const done = { ...answer("ALLOW", reason, [...passed, { name: "Connector", outcome: "done", detail: `${source.name} moved the item to ${to.name}.` }, ...(assignee ? [{ name: "Assign Actor", outcome: "done" as const, detail: `Assigned to ${assignee.name}.` }] : []), ...(blocked === undefined ? [] : [{ name: "Set Blocked", outcome: "done" as const, detail: blocked === "true" ? "The item is blocked." : "The item is not blocked." }])]), ...(written && { artifact: written.artifact }) };
    const settled = { ...done, destinations: destinationsOf(document, to.id).map((s) => s.name) };
    // The Connector confirmed the move. If the journal or the pointer cannot be stored now, the row stays PENDING and the next move settles both.
    await settle(client, id, rows[0].id, "SUCCEEDED", { ...settled, handoff, intent }, author).catch((error: Error) => void process.stderr.write(`nomos executions: move of #${item_ref} was not settled: ${error.message}\n`));
    return settled;
  }

  /** Takes a Story from its active State to the readiness State when none of its Tasks is open, by the same engine and under the same lock. Nothing is stored for it: the Story, its Tasks and the journal of the Task that closed say what is owed.
   *  It reads Tasks and Stories again first, so a retry never repeats a write the Connector already shows. The readiness State is the one the workflow reaches from the active State with the guard Tasks Closed; the Story never gets to a final State by itself. */
  async function promote(client: pg.PoolClient, id: string, ctx: Loaded, storyId: string | number, trigger: { ref: number; state: string; executionKey: string }, deadline: number): Promise<ExecutionAnswer["promotion"]> {
    const { document, project } = ctx;
    if (ctx.gone.length > 0) return undefined;
    const [tasks, stories] = await Promise.all([projects.liveTasks(project.connectorProject), projects.liveStories(project.connectorProject)]);
    const story = stories.find((u) => u.id === storyId);
    const from = story && statesOf(document, "story").find((s) => s.connectorStatus === story.status);
    if (!story || !from?.active || openTasksOf(document, tasks, story).length > 0) return undefined;
    const targets = document.transitions.filter((t) => t.from === from.id && t.guards.some((g) => g.pill === "tasks-closed")).flatMap((t) => statesOf(document, "story").filter((s) => s.id === t.to && !s.terminal));
    // A refused earlier attempt keeps its key: the next one gets its own.
    const earlier = (await client.query<{ n: string }>("SELECT count(*) AS n FROM transition_executions WHERE project_id = $1 AND idempotency_key LIKE $2", [id, `${trigger.executionKey.replace(/[\\%_]/g, "\\$&")}:story-readiness%`])).rows[0].n;
    const key = `${trigger.executionKey}:story-readiness${earlier === "0" ? "" : `:${earlier}`}`;
    const busy = (await client.query("SELECT 1 FROM transition_executions WHERE project_id = $1 AND item_type = 'story' AND item_ref = $2 AND status IN ('PENDING', 'UNCERTAIN')", [id, story.ref])).rowCount;
    if (targets.length !== 1 || busy) return undefined;
    const to = targets[0];
    const transition = document.transitions.find((t) => t.from === from.id && t.to === to.id)!;
    const model = requiredArtifact(document, transition);
    const children = tasks.filter((t) => t.story === story.id);
    const row = (await client.query<{ id: string }>("SELECT id FROM transition_executions WHERE project_id = $1 AND idempotency_key = $2", [id, trigger.executionKey])).rows[0]?.id;
    const detail = `Task #${trigger.ref} moved to ${trigger.state} (execution ${row ?? "unknown"}). Every Task of Story #${story.ref} is in a final State.`;
    const mover = transition.guards.find((g) => g.pill === "tasks-closed")?.params.mover;
    if (mover) {
      await handOver(client, id, ctx, story, mover, row, detail);
      return undefined;
    }
    // Only the fact used for the move: which Story, and which Tasks it has with the State the Connector shows for each now.
    const none = Object.fromEntries((model?.sections ?? []).map((s) => [s, "None"]));
    const answer = await perform(client, {
      id, ctx, deadline, type: "story", item: story, from, to, author: SYSTEM, key, reason: `${detail} Closing the Story stays a decision of a person.`, passed: [{ name: "Tasks Closed", outcome: "done", detail }],
      ...(model && { artifact: { sections: { ...none, Story: `#${story.ref} ${story.subject}`, Tasks: children.map((t) => `#${t.ref} ${statesOf(document, "task").find((s) => s.connectorStatus === t.status)?.name ?? "unknown State"}`).join("\n") } } }),
    });
    return { item: story.ref, from: from.name, to: to.name, decision: answer.decision };
  }

  /** Someone else takes the Story to readiness: it is only given to them, once for each Task that closed it, and a later change of assignee by a person stays. */
  async function handOver(client: pg.PoolClient, id: string, { project, number, directory }: Loaded, story: ConnectorStory, mover: string, executionId: string | undefined, detail: string): Promise<void> {
    const summary = `Story #${story.ref}: waits for its mover`;
    if ((await client.query("SELECT 1 FROM audit_events WHERE project_id = $1 AND execution_id = $2 AND summary = $3 AND result = 'allow'", [id, executionId, summary])).rowCount) return;
    const journal = (result: "allow" | "deny", outcome: "done" | "fail", what: string) => withTransaction(client, () => recordEvent(client, id, {
      actor: SYSTEM, type: "transition", summary, workflowVersion: number, result, executionId, steps: [{ name: "Tasks Closed", outcome: "done", detail }, { name: "Assign Actor", outcome, detail: what }],
    }));
    const actor = directory.actors.find((a) => a.id === mover);
    if (!actor?.account) return journal("deny", "fail", "The actor chosen to move the Story is not in this project.");
    if (story.owner !== actor.account) {
      try {
        await source.moveStory(project.connectorProject, story, { status: story.status, owner: actor.account });
      } catch (error) {
        return journal("deny", "fail", `${source.name} did not confirm the assignment to ${actor.name}: ${(error as Error).message}`);
      }
    }
    await journal("allow", "done", `Assigned to ${actor.name}.`);
  }

  /** Recovery of what a Task that closed still owes its Story. The last Task that closed through NOMOS (SUCCEEDED in the journal) is the cause; a Story still in an active State with every Task closed was not promoted: the write failed, was not seen, or the process stopped before it. Runs under the project lock, before a move and after a person settles one. */
  async function sweep(client: pg.PoolClient, id: string, ctx: Loaded, deadline = now() + deadlineMs): Promise<{ storyId: string | number; promotion: NonNullable<ExecutionAnswer["promotion"]> }[]> {
    const { document, project } = ctx;
    if (statesOf(document, "story").length === 0) return [];
    const [tasks, stories] = await Promise.all([projects.liveTasks(project.connectorProject), projects.liveStories(project.connectorProject)]);
    const owed = stories.filter((u) => statesOf(document, "story").find((s) => s.connectorStatus === u.status)?.active && openTasksOf(document, tasks, u).length === 0 && tasks.some((t) => t.story === u.id));
    if (owed.length === 0) return [];
    const finals = statesOf(document, "task").filter((s) => s.terminal).map((s) => s.connectorStatus);
    const done: Awaited<ReturnType<typeof sweep>> = [];
    for (const story of owed) {
      const refs = tasks.filter((t) => t.story === story.id).map((t) => t.ref);
      const cause = (await client.query<{ item_ref: number; to_state: string; idempotency_key: string }>("SELECT item_ref, to_state, idempotency_key FROM transition_executions WHERE project_id = $1 AND item_type = 'task' AND status = 'SUCCEEDED' AND item_ref = ANY($2) AND to_status = ANY($3) ORDER BY id DESC LIMIT 1", [id, refs, finals])).rows[0];
      if (!cause) continue;
      const promotion = await promote(client, id, ctx, story.id, { ref: cause.item_ref, state: cause.to_state, executionKey: cause.idempotency_key }, deadline);
      if (promotion) done.push({ storyId: story.id, promotion });
    }
    return done;
  }

  /** A status changed in the Connector by hand: the item goes to whoever the Transition gives it to, by the same effects as a governed move. Only the assignee is written, never the status.
   *  What cannot be decided (no Transition, nobody to name, a write that failed) is journalled for a person. */
  async function repair(projectId: string, event: StatusMove): Promise<void> {
    const type: GovernedItem = event.entity === "userstory" ? "story" : "task";
    const { project, document, number, directory } = await load(projectId);
    const statuses = await (type === "story" ? projects.liveStoryStatuses(projectId) : projects.liveStatuses(projectId));
    const stateNamed = (name: string) => statesOf(document, type).find((s) => s.connectorStatus === statuses.find((c) => c.name === name)?.id);
    const from = stateNamed(event.from), to = stateNamed(event.to);
    if (!from || !to) return;
    // The echo of a move NOMOS wrote: it already carried its assignee.
    const echo = await pool.query(`SELECT 1 FROM (SELECT from_state, to_state, status, started_at FROM transition_executions WHERE project_id = $1 AND item_type = $2 AND item_ref = $3 ORDER BY id DESC LIMIT 1) last
      WHERE from_state = $4 AND to_state = $5 AND status <> 'FAILED' AND started_at BETWEEN $6::timestamptz - interval '60 seconds' AND $6::timestamptz + interval '5 seconds'`, [projectId, type, event.ref, from.name, to.name, event.at]);
    if (echo.rowCount) return;
    await withProjectLock(pool, projectId, async (client) => {
      // Read again under the lock. An item that has moved on is the business of the later event.
      const item = (await (type === "story" ? projects.liveStories(project.connectorProject) : projects.liveTasks(project.connectorProject))).find((t) => t.ref === event.ref);
      if (!item || item.status !== to.connectorStatus) return;
      const journal = (outcome: "done" | "fail", detail: string) => withTransaction(client, () => recordEvent(client, projectId, {
        actor: SYSTEM, type: "transition", summary: `${type === "story" ? "Story" : "Task"} #${item.ref}: ${from.name} → ${to.name} outside NOMOS`, workflowVersion: number,
        result: outcome === "done" ? "allow" : "deny", steps: [{ name: "Assign Actor", outcome, detail }],
      }));
      const transition = transitionOf(document, from, to);
      if (!transition) return journal("fail", `The workflow has no Transition from ${from.name} to ${to.name}. Check who the item is assigned to.`);
      // A move that assigns nobody, such as into a final State, keeps the assignee it has.
      if (!transition.effects.some((e) => ["assign-actor", "assign-recipient", "assign-author"].includes(e.pill))) return;
      const executionType = await executionTypeFor(project, document, type, item, from, to);
      const { returned } = returnedAuthor(document, directory, await historyOf(client, projectId, type, item.ref), from, to);
      // A recipient is named by the artifact of the move, and a manual move has none.
      const assignee = assigneeOf(transition, directory, type, executionType, undefined, returned);
      if (!assignee?.account) return journal("fail", `NOMOS cannot tell who ${to.name} is for. Assign the item in ${source.name}.`);
      if (item.owner === assignee.account) return;
      const change = { status: item.status, owner: assignee.account };
      try {
        await (type === "story" ? source.moveStory(project.connectorProject, item as ConnectorStory, change) : source.moveTask(project.connectorProject, item as ConnectorTask, change));
      } catch (error) {
        return journal("fail", `${source.name} did not confirm the assignment to ${assignee.name}: ${(error as Error).message}`);
      }
      await journal("done", `Assigned to ${assignee.name}.`);
    });
  }

  return {
    /** A status change seen by the webhook, in every NOMOS project of that Connector project that has a workflow in force. A busy project is tried again: the delivery does not come back. */
    async statusMoved(connectorProject: string, event: StatusMove): Promise<void> {
      for (const project of await projects.list()) {
        if (project.connectorProject !== connectorProject || project.connector !== source.connector || project.activeVersion === null) continue;
        for (let attempt = 1; ; attempt++) {
          try {
            await repair(project.id, event);
            break;
          } catch (error) {
            if (!(error instanceof ProjectLockBusyError) || attempt === 5) throw error;
            await new Promise((resolve) => setTimeout(resolve, 2000));
          }
        }
      }
    },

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
          const { rows: [run] } = await client.query<Open>("SELECT id, item_type, item_ref, to_status, answer, status FROM transition_executions WHERE id = $1 AND status = 'UNCERTAIN'", [row.execution_id]);
          if (!run) throw new Problem(409, "already-settled", "Nothing to resolve", "The Connector already settled this move.");
          const shown = (await (run.item_type === "story" ? projects.liveStories(connectorProject) : projects.liveTasks(connectorProject))).find((t) => t.ref === run.item_ref)?.status === run.to_status;
          if (outcome === "failed" && shown) throw new Problem(409, "connector-shows-it", "The move happened", `The Connector shows ${run.item_type === "story" ? "Story" : "Task"} #${run.item_ref} in the new State, so it cannot be settled as failed. Settle it as succeeded.`);
          const detail = `Settled by a person as ${outcome}: ${note}`;
          const answer = { ...run.answer, decision: outcome === "succeeded" ? "ALLOW" : "DENY", reason: detail, steps: [...run.answer.steps, { name: "Settlement", outcome: outcome === "succeeded" ? "done" : "fail", detail }] };
          const event = await withTransaction(client, async () => {
            await close(client, id, run.id, outcome === "succeeded" ? "SUCCEEDED" : "FAILED", answer as Journaled);
            const { rows: [event] } = await client.query("UPDATE audit_events SET resolution = $2 WHERE id = $1 RETURNING *", [row.id, JSON.stringify({ outcome, note, at: new Date().toISOString(), key })]);
            return toEvent(event);
          });
          // A Task settled as moved to a final State may have closed its Story's last open Task.
          if (outcome === "succeeded" && run.item_type === "task") await sweep(client, id, await load(id)).catch((error: Error) => void process.stderr.write(`nomos executions: Story readiness not recovered: ${error.message}\n`));
          return event;
        });
      } catch (error) {
        if (error instanceof ProjectLockBusyError) throw busy();
        throw error;
      }
    },

    /** The Tasks the Connector shows assigned to this actor now, in a State that is neither initial nor final: work that is owed whether or not a pointer was read. Read live, never stored. */
    async assigned(projectId: string, actorId: string): Promise<Notification[]> {
      const { document, directory, tasks } = await load(projectId);
      const actor = directory.actors.find((a) => a.id === actorId);
      if (!actor) return [];
      const owed = new Map(statesOf(document, "task").filter((s) => !s.initial && !s.terminal && s.connectorStatus !== null).map((s) => [s.connectorStatus, s.name]));
      return tasks.filter((t) => t.owner === actor.account && owed.has(t.status))
        .map((t) => ({ id: `assigned:${t.ref}:${t.status}`, projectId, eventType: "assigned" as const, itemKind: "task" as const, itemRef: t.ref, fromActor: actorId, toActor: actorId, createdAt: new Date().toISOString() }));
    },

    /** The Task to start next, read from the Connector now and never stored. It writes nothing and reserves nothing: moving it revalidates everything. */
    async next(projectId: string) {
      const { project, document, number, tasks, stories } = await load(projectId);
      const { rows: open } = await pool.query<Open>(OPEN, [projectId]);
      const { maxActiveTasks: max, taskSelection: policy } = document.settings;
      const base = { workflowVersion: number, policy, maxActiveTasks: max };
      const active = activeRefs(document, tasks, open);
      if (max !== null && active.length >= max) return { ...base, item: null, reason: `The limit of ${max} active Task${max === 1 ? "" : "s"} is full: ${active.map((r) => `#${r}`).join(", ")}. Finish or move one first.` };
      const initial = new Set(statesOf(document, "task").filter((s) => s.initial && !s.active && !s.terminal).map((s) => s.connectorStatus));
      const busy = new Set(open.filter((o) => o.item_type === "task").map((o) => o.item_ref));
      // Only the Sprints still open, in the order the Connector gives them. A Task outside every open Sprint is not planned work.
      const plan = await projects.livePlan(project.connectorProject);
      const sprints = new Map(plan.sprints.filter((m) => !m.closed).map((m) => [m.id, m]));
      const planned = new Map(plan.stories.map((u) => [u.id, u]));
      // Sprint, then Story position in that Sprint, then position on the board, then the Task number so two reads of the same board agree.
      // A Task without a Story comes after the Stories of its Sprint. Board positions are only compared inside one Story.
      const key = (t: ConnectorTask) => [sprints.get(t.sprint!)!.order, Number(t.sprint), t.story !== null && planned.has(t.story) ? planned.get(t.story)!.order : Infinity, Number(t.story), t.order, t.ref];
      const waiting = tasks.filter((t) => t.sprint !== null && sprints.has(t.sprint) && initial.has(t.status) && !busy.has(t.ref));
      // A Task whose Story has not started cannot start: moving it would be refused.
      const first = statesOf(document, "task").find((s) => s.initial)!, start = statesOf(document, "task").find((s) => s.active);
      const eligible = waiting.filter((t) => !start || startRefusal(document, stories, "task", t, first, start) === null).sort((a, b) => { const x = key(a), y = key(b); const i = x.findIndex((v, n) => v !== y[n]); return i < 0 ? 0 : x[i] < y[i] ? -1 : 1; });
      const task = policy === "FIRST" ? eligible[0] : eligible.at(-1);
      if (!task) return { ...base, item: null, reason: waiting.length > 0 ? "The Tasks that wait belong to Stories that have not started. Start a Story first." : "No Task of an open Sprint is waiting in an initial State of the workflow." };
      return { ...base, item: task.ref, subject: task.subject, owner: task.owner, reason: `Task #${task.ref} is the ${policy === "FIRST" ? "first" : "last"} of ${eligible.length} waiting in Sprint, Story and board order.`, eligible: eligible.map((t) => t.ref) };
    },

    /** Where an item can go now, for this actor. It writes nothing. */
    async transitions(projectId: string, { item, actor, type = "task" }: Omit<Request, "to">) {
      const live = await load(projectId);
      const { document, number, directory, tasks } = live;
      const found = find(live, type, item), from = stateOf(document, type, found), who = pick(directory.actors, actor, "actor");
      const { rows } = await pool.query<Open>(OPEN, [projectId]);
      const open = rows.filter((o) => (o.item_type === "story" ? live.stories : tasks).find((t) => t.ref === o.item_ref)?.status !== o.to_status);
      const history = await historyOf(pool, projectId, type, item);
      return {
        item, subject: found.subject, state: from.name, owner: found.owner, workflowVersion: number,
        transitions: await Promise.all(destinationsOf(document, from.id).map(async (to) => {
          const verdict = judge(document, directory, type, found, tasks, from, to, who, undefined, await executionTypeFor(live.project, document, type, found, from, to));
          const refused = refusalOf(live, open, history, type, found, from, to, verdict);
          const model = requiredArtifact(document, document.transitions.find((t) => t.from === from.id && t.to === to.id)!);
          return { to: to.name, ...(refused ? { decision: "DENY", reason: refused.reason } : { decision: verdict.decision, reason: verdict.reason }), ...(model && { artifact: asked(model) }) };
        })),
      };
    },

    /** The sections every card of the project is written with. Read before creating a card. */
    async contract(projectId: string) {
      const { number } = await load(projectId);
      const cards = await templates.cardSections();
      return { workflowVersion: number, sections: cards.task ?? [], storySections: cards.story ?? [] };
    },

    /** Everything an agent needs to act on a Task from a pointer: the stable card, the live state and the Execution Packet of the open round. All of it is read now from the Connector and NOMOS; nothing here is stored or copied. */
    async context(projectId: string, { item }: { item: number }) {
      const live = await load(projectId);
      const { project, document, number, directory } = live;
      const task = find(live, "task", item), state = stateOf(document, "task", task);
      const [{ description, comments }, { rows }] = await Promise.all([
        projects.taskContext(project.connectorProject, task as ConnectorTask),
        pool.query<{ artifact: WrittenArtifact }>("SELECT artifact FROM transition_executions WHERE project_id = $1 AND item_type = 'task' AND item_ref = $2 AND status = 'SUCCEEDED' AND artifact IS NOT NULL ORDER BY id DESC", [projectId, item]),
      ]);
      const starts = rows.map((r) => r.artifact).find((a) => document.artifacts.find((m) => m.id === a.modelId)?.startsRound);
      const text = starts && comments.find((c) => c.includes(`Artifact: ${starts.id}`));
      return {
        item, subject: task.subject, state: state.name, owner: task.owner === null ? null : directory.actors.find((a) => a.account === task.owner)?.name ?? task.owner, version: task.version, workflowVersion: number,
        card: { sections: (await templates.cardSections()).task ?? [], description },
        artifacts: destinationsOf(document, state.id).flatMap((to) => {
          const model = requiredArtifact(document, document.transitions.find((t) => t.from === state.id && t.to === to.id)!);
          return model ? [{ to: to.name, ...asked(model) }] : [];
        }),
        executionPacket: starts && text ? { artifact: starts.id, name: starts.name, round: starts.round, text } : null,
      };
    },

    async execute(projectId: string, { item, to: wanted, actor, artifact, type = "task" }: Request, key: string | undefined, agent?: string): Promise<ExecutionAnswer> {
      if (!key || key.length > 200) throw idempotencyKeyRequired();
      const deadline = now() + deadlineMs;
      const intent = JSON.stringify([type, item, wanted, actor].map((v) => String(v).toLowerCase()));
      const { id } = await projects.get(projectId);
      try {
        return await withProjectLock(pool, id, async (client) => {
          const used = async () => {
            const row = (await client.query<{ answer: Journaled; status: string; item_type: string; item_ref: number }>("SELECT answer, status, item_type, item_ref FROM transition_executions WHERE project_id = $1 AND idempotency_key = $2", [id, key])).rows[0];
            if (!row) return undefined;
            const { intent: first, ...answer } = row.answer;
            delete answer.handoff;
            if (row.item_type !== type || row.item_ref !== item || (first !== undefined && first !== intent)) throw new Problem(409, "idempotency-conflict", "Idempotency key already used", "This key was used for another move. Use a new key.");
            return { status: row.status, answer };
          };
          // A settled answer needs nothing from the Connector.
          const before = await used();
          if (before && (before.status === "SUCCEEDED" || before.status === "FAILED")) return before.answer;
          let live = await load(id);
          const open = await reconcile(client, id, live);
          // What an earlier Task still owes its Story is paid first; the Story is read again if that moved it.
          if ((await sweep(client, id, live, deadline).catch((error: Error) => void process.stderr.write(`nomos executions: Story readiness not recovered: ${error.message}\n`)))?.length) live = await load(id);
          const { document, number, directory, tasks } = live;
          const repeated = await used();
          if (repeated) return repeated.answer;

          const found = find(live, type, item), from = stateOf(document, type, found);
          const to = pick(statesOf(document, type), wanted, "state"), who = pick(directory.actors, actor, "actor");
          const history = await historyOf(client, id, type, item);
          const executionType = await executionTypeFor(live.project, document, type, found, from, to);
          const verdict = judge(document, directory, type, found, tasks, from, to, who, artifact ?? null, executionType);
          const answer = (decision: ExecutionAnswer["decision"], reason: string, steps: ExecutionAnswer["steps"]): ExecutionAnswer =>
            ({ decision, reason, item, itemType: type, from: from.name, to: to.name, workflowVersion: number, destinations: destinationsOf(document, from.id).map((s) => s.name), steps });
          const passed = verdict.steps.filter((s) => s.outcome !== "planned") as ExecutionAnswer["steps"];
          const refused = refusalOf(live, open, history, type, found, from, to, verdict);
          const refusal = refused && answer("DENY", refused.reason, refused.step ? [...passed, { ...refused.step, outcome: "fail" }] : passed);
          if (refusal) {
            await withTransaction(client, () => recordEvent(client, id, { actor: who.name, type: "transition", result: "deny", summary: `${type === "story" ? "Story" : "Task"} #${item}: ${from.name} → ${to.name}`, workflowVersion: number, steps: refusal.steps }));
            return refusal;
          }

          const done = await perform(client, { id, ctx: live, type, item: found, from, to, author: who.name, key, reason: verdict.reason, passed, executionType, artifact, agent, deadline, intent });
          if (done.decision !== "ALLOW" || type !== "task") return done;
          // The Task is already moved and journaled: a Story that cannot be promoted now must not turn that into a failure.
          // A Story that cannot be promoted now stays owed: the next move or settlement finds it by sweep.
          const promoted = (await sweep(client, id, live, deadline).catch((error: Error) => void process.stderr.write(`nomos executions: Story of #${item} was not promoted: ${error.message}\n`)))?.find((p) => p.storyId === (found as ConnectorTask).story);
          return promoted ? { ...done, promotion: promoted.promotion } : done;

        });
      } catch (error) {
        if (error instanceof ProjectLockBusyError) throw busy();
        throw error;
      }
    },
  };
}
