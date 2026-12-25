import { randomUUID } from "node:crypto";
import type pg from "pg";
import { ASSIGNED_VARIABLES, NotificationSettings, TestWake, WAKE_VARIABLES, type Notification, type Wake } from "@nomos/shared";
import { Problem, parseInput } from "../problem.js";

const LIMIT = 100;
type Row = { id: string; project_id: string; event_type: "transition"; item_kind: "task" | "story"; item_ref: number; from_actor: string; to_actor: string; created_at: Date;
  project_name: string | null; item_title: string | null; from_state: string | null; to_state: string | null; moved_by: string | null };
const read = (row: Row): Notification => ({
  id: row.id, projectId: row.project_id, eventType: row.event_type, itemKind: row.item_kind, itemRef: row.item_ref, fromActor: row.from_actor, toActor: row.to_actor, createdAt: row.created_at.toISOString(),
  projectName: row.project_name, itemTitle: row.item_title, fromState: row.from_state, toState: row.to_state, movedBy: row.moved_by,
});

/** The waiting-card text until one is saved. */
const ASSIGNED_TEXT = "NOMOS: {card} of project {project} is assigned to you. Read your notifications in NOMOS before acting, and mark them read.";
const UNKNOWN = "an earlier state";
/** The test wake: one fixed sentence, asked from the screen, waiting this long for a client to take it. */
const TEST_TEXT = "NOMOS: test message. No action needed.";
const TEST_MS = 5 * 60_000;
function report(input: unknown): { attempt: string; result: "sent" | "failed" } {
  const body = (input ?? {}) as { attemptId?: unknown; result?: unknown };
  const attempt = typeof body.attemptId === "string" && /^[0-9a-f-]{36}$/i.test(body.attemptId) ? body.attemptId : undefined;
  if (!attempt || (body.result !== "sent" && body.result !== "failed")) throw new Problem(422, "invalid-wake", "The wake report is not valid", "Send attemptId (a UUID) and result (sent or failed).");
  return { attempt, result: body.result };
}
const variablesOf = (text: string): string[] => text.match(/\{[^{}]*\}/g) ?? [];

/** The six variables replaced, nothing else: the text is never run, only copied. */
export function renderWake(template: string, n: Pick<Notification, "projectName" | "itemTitle" | "fromState" | "toState" | "movedBy" | "itemRef">): string {
  const values: Record<string, string> = { "{project}": n.projectName ?? "this project", "{card}": `#${n.itemRef}`, "{title}": n.itemTitle ?? `#${n.itemRef}`, "{from}": n.fromState ?? UNKNOWN, "{to}": n.toState ?? UNKNOWN, "{by}": n.movedBy ?? "someone" };
  return template.replace(/\{[a-z]+\}/g, (variable) => values[variable] ?? variable);
}


/** The inbox. Only NOMOS writes it, after the workflow event is settled; an actor only ever sees its own. */
export const createNotifications = (pool: pg.Pool) => {
  // The tests waiting to be taken, by agent name. Memory only: a restart drops them and the button is pressed again.
  const tests = new Map<string, { id: string; at: Date; projectId?: string }>();
  const waiting = (agent: string) => {
    const test = tests.get(agent);
    return test && Date.now() - test.at.getTime() < TEST_MS ? test : undefined;
  };
  return {
  /** One test wake for the agent chosen. It is no pointer of any card and writes nothing until a client reports it. */
  async test(input: unknown): Promise<{ agents: number }> {
    const { agentId } = parseInput(TestWake, input, "test-wake");
    const { rows } = await pool.query("SELECT a.name FROM notifier_tokens n JOIN agent_tokens a ON a.id = n.agent_id WHERE a.id::text = $1", [agentId]);
    if (rows.length === 0) throw new Problem(404, "notifier-not-found", "This agent has no notifier token", "Generate its token in Notifications and try again.");
    tests.set(rows[0].name, { id: randomUUID(), at: new Date() });
    return { agents: 1 };
  },

  /** The test waiting for this agent, as a pointer of the project it is reading. */
  testFor(agent: string, projectId: string, actorId: string): Notification | undefined {
    const test = waiting(agent);
    if (!test) return undefined;
    test.projectId = projectId;
    return { id: test.id, projectId, eventType: "transition", itemKind: "task", itemRef: 1, fromActor: "nomos", toActor: actorId, createdAt: test.at.toISOString(), renderedText: TEST_TEXT, waitMinutes: 0 };
  },

  isTest: (agent: string, id: string): boolean => waiting(agent)?.id === id,

  /** The report of a test: logged with card 0. A sent one is over; a failed one waits for the next try. */
  async recordTest(agent: string, input: unknown): Promise<void> {
    const { attempt, result } = report(input);
    const test = waiting(agent);
    if (!test?.projectId) return;
    if (result === "sent") tests.delete(agent);
    await pool.query("INSERT INTO wake_log (attempt_id, project_id, project_name, agent, item_ref, result) VALUES ($1, $2, (SELECT name FROM projects WHERE id = $2), $3, 0, $4) ON CONFLICT (attempt_id) DO NOTHING", [attempt, test.projectId, agent, result]);
  },

  /** One pointer to a Task or Story that moved. Written in the transaction that records the move as done. */
  async emit(db: Pick<pg.Pool, "query">, projectId: string, { itemKind, itemRef, fromActor, toActor, itemTitle, fromState, toState, movedBy }: { itemKind: "task" | "story"; itemRef: number; fromActor: string; toActor: string; itemTitle?: string; fromState?: string; toState?: string; movedBy?: string }): Promise<void> {
    await db.query("INSERT INTO notifications (project_id, event_type, item_kind, item_ref, from_actor, to_actor, project_name, item_title, from_state, to_state, moved_by) VALUES ($1, 'transition', $5, $2, $3, $4, (SELECT name FROM projects WHERE id = $1), $6, $7, $8, $9)",
      [projectId, itemRef, fromActor, toActor, itemKind, itemTitle ?? null, fromState ?? null, toState ?? null, movedBy ?? null]);
  },

  /** The row of one pointer, to find out whose it is. */
  pointer: (id: string) => pool.query("SELECT project_id, to_actor FROM notifications WHERE id::text = $1", [id]),

  /** The wake texts of NOMOS, kept in `claude_text` and `gpt_text`. What `gpt_text` held before is a text of a move: it is not a waiting-card text, so the default is used until one is saved. */
  async settings(): Promise<NotificationSettings> {
    const { rows: [row] } = await pool.query("SELECT claude_text, gpt_text, text_wait, assigned_every FROM notification_settings");
    return { text: row.claude_text, assignedText: variablesOf(row.gpt_text).every((v) => ASSIGNED_VARIABLES.includes(v)) ? row.gpt_text : ASSIGNED_TEXT, textWait: row.text_wait, assignedEvery: row.assigned_every };
  },

  /** A variable that does not exist is refused, so a typo is seen when it is typed and not when a wake goes out. */
  async saveSettings(input: unknown): Promise<NotificationSettings> {
    const next = parseInput(NotificationSettings, input, "notification-settings");
    const unknown = variablesOf(next.text).find((v) => !(v in WAKE_VARIABLES)) ?? variablesOf(next.assignedText).find((v) => !ASSIGNED_VARIABLES.includes(v));
    if (unknown) throw new Problem(422, "unknown-variable", "That variable cannot be used there", `${unknown} cannot be used in this message.`);
    await pool.query("UPDATE notification_settings SET claude_text = $1, gpt_text = $2, text_wait = $3, assigned_every = $4, updated_at = now()", [next.text, next.assignedText, next.textWait, next.assignedEvery]);
    return next;
  },

  /** The pointers with the text each one wakes with. A waiting card has its own text. */
  async render(pointers: Notification[]): Promise<Notification[]> {
    const { text, assignedText, textWait, assignedEvery } = await this.settings();
    return pointers.map((n) => {
      const waiting = n.eventType === "assigned";
      return { ...n, renderedText: renderWake(waiting ? assignedText : text, n), waitMinutes: waiting ? assignedEvery : textWait };
    });
  },

  /** A client says it sent a wake for this pointer. Once per attempt: saying it again changes nothing. It marks nothing as read. */
  async recordWake(agent: string, actorId: string, notificationId: string, input: unknown): Promise<void> {
    const { attempt, result } = report(input);
    const { rows } = await pool.query("SELECT project_id, item_ref, project_name, from_state, to_state FROM notifications WHERE id::text = $1 AND to_actor = $2", [notificationId, actorId]);
    if (rows.length === 0) throw new Problem(404, "pointer-not-found", "No such pointer", "This pointer is not waiting for this agent.");
    const n = rows[0];
    await pool.query("INSERT INTO wake_log (attempt_id, notification_id, project_id, project_name, agent, item_ref, from_state, to_state, result) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT (attempt_id) DO NOTHING",
      [attempt, notificationId, n.project_id, n.project_name, agent, n.item_ref, n.from_state, n.to_state, result]);
  },

  /** The latest wakes, newest first, for the Notifications page. */
  async wakes(limit = 50): Promise<Wake[]> {
    const { rows } = await pool.query("SELECT id, woke_at, project_name, agent, item_ref, from_state, to_state, result FROM wake_log ORDER BY woke_at DESC, id DESC LIMIT $1", [Math.min(limit, 200)]);
    return rows.map((r) => ({ id: r.id, at: r.woke_at.toISOString(), projectName: r.project_name, agent: r.agent, itemRef: r.item_ref, fromState: r.from_state, toState: r.to_state, result: r.result }));
  },

  /** What waits for this actor, oldest first. Listing does not mark anything as read. */
  async pending(projectId: string, actorId: string): Promise<Notification[]> {
    const { rows } = await pool.query("SELECT * FROM notifications WHERE project_id::text = $1 AND to_actor = $2 AND read_at IS NULL ORDER BY id LIMIT $3", [projectId, actorId, LIMIT]);
    return rows.map(read);
  },

  /** The actor says it read them. Only its own can be marked, and marking twice is harmless. */
  async markRead(projectId: string, actorId: string, ids: string[]): Promise<{ read: number }> {
    const { rowCount } = await pool.query("UPDATE notifications SET read_at = now() WHERE project_id::text = $1 AND to_actor = $2 AND read_at IS NULL AND id::text = ANY($3)", [projectId, actorId, ids]);
    return { read: rowCount ?? 0 };
  },
  };
};
export type Notifications = ReturnType<typeof createNotifications>;
