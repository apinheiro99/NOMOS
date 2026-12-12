import { randomUUID } from "node:crypto";
import type pg from "pg";
import { AuditEvent, AuditFilter, type AuditPage } from "@nomos/shared";
import { parseInput } from "../problem.js";

type NewEvent = Pick<AuditEvent, "actor" | "type" | "summary" | "steps" | "workflowVersion"> & Partial<Pick<AuditEvent, "result">> & { executionId?: string };

/** Written in the same transaction as the change it tells about, so one never exists without the other. */
export async function recordEvent(client: pg.PoolClient, projectId: string, e: NewEvent): Promise<void> {
  await client.query(
    "INSERT INTO audit_events (project_id, actor, type, result, summary, workflow_version, request_id, steps, execution_id) VALUES ($1, $2, $3, $8, $4, $5, $6, $7, $9)",
    [projectId, e.actor, e.type, e.summary, e.workflowVersion, randomUUID(), JSON.stringify(e.steps), e.result ?? "allow", e.executionId ?? null],
  );
}

export const toEvent = (row: Record<string, unknown>): AuditEvent => AuditEvent.parse({
  id: row.id, at: (row.at as Date).toISOString(), actor: row.actor, type: row.type, result: row.result, summary: row.summary,
  workflowVersion: row.workflow_version, requestId: row.request_id, steps: row.steps, resolution: row.resolution ?? null,
});

export const createAudit = (pool: pg.Pool) => ({
  /** Newest first. The cursor is the last event already seen. */
  async list(projectId: string, filter: unknown): Promise<AuditPage> {
    const { type, result, cursor, limit } = parseInput(AuditFilter, filter, "filter");
    const { rows } = await pool.query(
      `SELECT * FROM audit_events WHERE project_id::text = $1 AND ($2::text IS NULL OR type = $2) AND ($3::text IS NULL OR result = $3)
       AND ($4::text IS NULL OR id < $4::bigint) ORDER BY id DESC LIMIT $5`,
      [projectId, type ?? null, result ?? null, cursor && /^\d{1,18}$/.test(cursor) ? cursor : null, limit + 1],
    );
    const items = rows.slice(0, limit).map(toEvent);
    return { items, nextCursor: rows.length > limit ? items[items.length - 1].id : null };
  },
});
