import { randomBytes } from "node:crypto";
import pg from "pg";
import { createPool } from "../../dist/db/project-lock.js";

/** Skips a database test on a machine without DATABASE_URL. In CI it runs anyway and fails, so a missing service cannot pass unnoticed. */
export const needsDatabase = { skip: process.env.DATABASE_URL || process.env.CI ? false : "DATABASE_URL is not set: this test needs a PostgreSQL server" };

// A throwaway database per test file: nomos_test_<id>, dropped at the end. The server's own databases are never touched.
export async function createTestDatabase() {
  const base = process.env.DATABASE_URL;
  if (!base) throw new Error("DATABASE_URL is not set: the database tests need a PostgreSQL server");
  const name = `nomos_test_${randomBytes(6).toString("hex")}`;
  const admin = new pg.Client({ connectionString: base });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  const url = new URL(base);
  url.pathname = `/${name}`;
  return {
    name,
    url: url.toString(),
    async drop() {
      if (!name.startsWith("nomos_test_")) throw new Error(`refusing to drop ${name}`);
      await admin.query(`DROP DATABASE ${name} WITH (FORCE)`);
      await admin.end();
    },
  };
}

export async function connect(url: string) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  return client;
}

/** A database and a pool that are gone when the test ends. */
export async function withDatabase(fn: (pool: pg.Pool, db: Awaited<ReturnType<typeof createTestDatabase>>) => Promise<void>) {
  const db = await createTestDatabase();
  const pool = createPool(db.url);
  try {
    await fn(pool, db);
  } finally {
    await pool.end();
    await db.drop();
  }
}
