import path from "node:path";
import { runner } from "node-pg-migrate";
import type pg from "pg";

const MIGRATIONS = path.resolve(import.meta.dirname, "../../migrations");

/** Applies the pending SQL migrations. Servers that start together take turns on an advisory lock; the port opens only after this returns. */
export async function migrate(pool: pg.Pool, dir = MIGRATIONS): Promise<void> {
  const client = await pool.connect();
  try {
    // The pool's short limit is for requests; a migration (or the wait for another server's) may need longer.
    await client.query("SET statement_timeout = '5min'");
    await runner({ dbClient: client, dir, direction: "up", migrationsTable: "pgmigrations", advisoryLockMode: "wait", log: () => {} });
  } finally {
    client.release(true);
  }
}
