import type pg from "pg";
import type { Notification } from "@nomos/shared";

const LIMIT = 100;
const read = (row: { id: string; project_id: string; event_type: "transition"; item_kind: "task" | "story"; item_ref: number; from_actor: string; to_actor: string; created_at: Date }): Notification => ({
  id: row.id, projectId: row.project_id, eventType: row.event_type, itemKind: row.item_kind, itemRef: row.item_ref, fromActor: row.from_actor, toActor: row.to_actor, createdAt: row.created_at.toISOString(),
});

/** The inbox. Only NOMOS writes it, after the workflow event is settled; an actor only ever sees its own. */
export const createNotifications = (pool: pg.Pool) => ({
  /** One pointer to a Task or Story that moved. Written in the transaction that records the move as done. */
  async emit(db: Pick<pg.Pool, "query">, projectId: string, { itemKind, itemRef, fromActor, toActor }: { itemKind: "task" | "story"; itemRef: number; fromActor: string; toActor: string }): Promise<void> {
    await db.query("INSERT INTO notifications (project_id, event_type, item_kind, item_ref, from_actor, to_actor) VALUES ($1, 'transition', $5, $2, $3, $4)", [projectId, itemRef, fromActor, toActor, itemKind]);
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
});
export type Notifications = ReturnType<typeof createNotifications>;
