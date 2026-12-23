import type pg from "pg";
import { z } from "zod";
import { inTransaction } from "../db/project-lock.js";
import { Problem, parseInput } from "../problem.js";

type Kind = "Template" | "Template version" | "Workflow version";

/** Keeps what was just deleted for the days in force; with 0 nothing is kept. Runs in the transaction that deletes. */
export async function keep(client: pg.PoolClient, name: string, kind: Kind, data: unknown): Promise<void> {
  await client.query("INSERT INTO deleted_items (name, kind, expires_at, data) SELECT $1, $2, now() + make_interval(days => days), $3 FROM retention WHERE days > 0", [name, kind, JSON.stringify(data)]);
}

export function createRetention(pool: pg.Pool) {
  const purge = async () => { await pool.query("DELETE FROM deleted_items WHERE expires_at <= now()"); };
  async function get() {
    await purge();
    const [{ rows: [setting] }, { rows }] = await Promise.all([
      pool.query("SELECT days FROM retention"),
      pool.query("SELECT key, name, kind, deleted_at, ceil(extract(epoch FROM expires_at - now()) / 86400)::int AS days_left FROM deleted_items ORDER BY deleted_at DESC"),
    ]);
    return { days: setting.days as number, items: rows.map((r) => ({ key: r.key as string, name: r.name as string, kind: r.kind as Kind, deletedAt: (r.deleted_at as Date).toISOString(), daysLeft: r.days_left as number })) };
  }
  return {
    get,
    purge,
    async setDays(input: unknown) {
      const { days } = parseInput(z.object({ days: z.number().int().min(0).max(3650) }), input, "retention");
      await pool.query("UPDATE retention SET days = $1", [days]);
      return get();
    },
    async restore(key: string) {
      await purge();
      await inTransaction(pool, async (client) => {
        const item = (await client.query("DELETE FROM deleted_items WHERE key::text = $1 RETURNING kind, data", [key])).rows[0];
        if (!item) throw new Problem(404, "deleted-item-not-found", "Not found", "It is not on the list any more.");
        if (item.kind === "Workflow version") {
          const row = item.data;
          if ((await client.query("SELECT 1 FROM projects WHERE id = $1 FOR UPDATE", [row.project_id])).rowCount === 0) throw new Problem(409, "cannot-restore", "Cannot restore", "Its project no longer exists.");
          if (row.based_on !== null && (await client.query("SELECT 1 FROM workflow_versions WHERE project_id = $1 AND number = $2", [row.project_id, row.based_on])).rowCount === 0) row.based_on = null;
          // The row holds references: with one of its templates gone it could not be read, and no version of the project could.
          await client.query("SELECT pg_advisory_xact_lock(hashtext('template-library'))");
          const missing = await client.query("SELECT 1 FROM jsonb_array_elements(coalesce($1::jsonb->'artifacts', '[]')) a WHERE a ? 'templateId' AND NOT a ? 'sections' AND NOT EXISTS (SELECT 1 FROM template_versions t WHERE t.id = a->>'templateId' AND t.version = a->>'version')", [JSON.stringify(row.document)]);
          if (missing.rowCount) throw new Problem(409, "cannot-restore", "Cannot restore", "A template it uses was deleted. Restore the template first.");
          await client.query("INSERT INTO workflow_versions SELECT * FROM jsonb_populate_record(NULL::workflow_versions, $1)", [JSON.stringify(row)]);
          return;
        }
        await client.query("SELECT pg_advisory_xact_lock(hashtext('template-library'))");
        const { versions, startsRound } = item.data;
        for (const v of versions) {
          if ((await client.query("SELECT 1 FROM template_versions WHERE (id = $1 AND version = $2) OR (id <> $1 AND lower(name) = lower($3))", [v.id, v.version, v.name])).rowCount !== 0) throw new Problem(409, "template-version-taken", "Cannot restore", "That number or name was published again.");
          // A template that stayed may have been renamed meanwhile: what comes back takes the name it has now.
          const now = (await client.query("SELECT name FROM template_versions WHERE id = $1 LIMIT 1", [v.id])).rows[0]?.name ?? v.name;
          await client.query("INSERT INTO template_versions SELECT * FROM jsonb_populate_record(NULL::template_versions, $1)", [JSON.stringify({ ...v, name: now })]);
        }
        await client.query("INSERT INTO template_rounds VALUES ($1, $2) ON CONFLICT DO NOTHING", [versions[0].id, startsRound]);
      });
      return get();
    },
  };
}
export type Retention = ReturnType<typeof createRetention>;
