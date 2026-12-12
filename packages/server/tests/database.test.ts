import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { migrate } from "../dist/db/migrate.js";
import { createPool } from "../dist/db/project-lock.js";
import { parseNomosHttpConfig, startNomosHttpServer } from "../dist/http.js";
import { connect, createTestDatabase, needsDatabase } from "./support/pg.ts";

const MIGRATIONS = path.resolve(import.meta.dirname, "../migrations");

/** A database and a pool that are gone when the test ends. */
async function withDatabase(fn: (pool: ReturnType<typeof createPool>, db: Awaited<ReturnType<typeof createTestDatabase>>) => Promise<void>) {
  const db = await createTestDatabase();
  const pool = createPool(db.url);
  try {
    await fn(pool, db);
  } finally {
    await pool.end();
    await db.drop();
  }
}

test("migrations: servers that start together migrate an empty database once", needsDatabase, () => withDatabase(async (pool) => {
  await Promise.all([migrate(pool), migrate(pool), migrate(pool)]);
  const { rows } = await pool.query("SELECT name FROM pgmigrations");
  assert.deepEqual(rows, [{ name: "0001_projects" }]);
}));

test("migrations: an upgrade keeps the data, and the previous release still starts on the new schema", needsDatabase, () => withDatabase(async (pool) => {
  await migrate(pool);
  await pool.query("INSERT INTO projects (name) VALUES ('kept')");
  const next = mkdtempSync(path.join(tmpdir(), "nomos-migrations-"));
  cpSync(MIGRATIONS, next, { recursive: true });
  writeFileSync(path.join(next, "9999_next.sql"), "-- Up Migration\nALTER TABLE projects ADD COLUMN note text;\n");
  await migrate(pool, next);
  await migrate(pool);
  assert.deepEqual((await pool.query("SELECT name, note FROM projects")).rows, [{ name: "kept", note: null }]);
}));

test("migrations: a broken one is an error and leaves nothing behind", needsDatabase, () => withDatabase(async (pool) => {
  const broken = mkdtempSync(path.join(tmpdir(), "nomos-migrations-"));
  writeFileSync(path.join(broken, "0001_broken.sql"), "-- Up Migration\nCREATE TABLE half (id int);\nSELECT no_such_function();\n");
  await assert.rejects(migrate(pool, broken), /no_such_function/);
  assert.equal((await pool.query("SELECT to_regclass('half') AS t")).rows[0].t, null);
}));

async function freePort() {
  const probe = createServer().listen(0, "127.0.0.1");
  await new Promise((resolve) => probe.once("listening", resolve));
  const { port } = probe.address() as AddressInfo;
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

test("the server migrates before it opens the port, then /readyz reports the database", needsDatabase, () => withDatabase(async (_pool, db) => {
  const port = await freePort();
  const server = spawn(process.execPath, [path.resolve(import.meta.dirname, "../dist/http-index.js")], { env: { ...process.env, DATABASE_URL: db.url, NOMOS_HTTP_PORT: String(port) }, stdio: ["ignore", "ignore", "pipe"] });
  try {
    await new Promise<void>((resolve, reject) => {
      server.stderr.on("data", (chunk) => { if (String(chunk).includes("listening")) resolve(); });
      server.once("exit", (code) => reject(new Error(`the server exited with ${code}`)));
    });
    const client = await connect(db.url);
    assert.equal((await client.query("SELECT count(*)::int AS n FROM pgmigrations")).rows[0].n, 1);
    await client.end();
    assert.equal((await (await fetch(`http://127.0.0.1:${port}/readyz`)).json()).database, "ok");
  } finally {
    server.kill();
  }
}));

test("a database that is down turns /readyz red and leaves /livez green", async () => {
  const pool = createPool(`postgres://nomos@127.0.0.1:${await freePort()}/nomos`);
  const http = await startNomosHttpServer(parseNomosHttpConfig({ NOMOS_HTTP_PORT: "0", NOMOS_BUILD: "v2026.12.000001" }), undefined, () => pool.query("SELECT 1"));
  const base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  try {
    const ready = await fetch(`${base}/readyz`);
    assert.equal(ready.status, 503);
    assert.deepEqual(await ready.json(), { status: "unavailable", database: "down", build: "v2026.12.000001", commit: "unknown" });
    assert.equal((await fetch(`${base}/livez`)).status, 200);
  } finally {
    http.close();
    await pool.end();
  }
});
