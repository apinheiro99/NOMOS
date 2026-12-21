import assert from "node:assert/strict";
import { cp, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { migrate } from "../dist/db/migrate.js";
import { createUseCases } from "../dist/use-cases.js";
import { needsDatabase, withDatabase } from "./support/pg.ts";
import { fakeTaiga } from "./support/taiga.ts";

const MIGRATIONS = path.resolve(import.meta.dirname, "../migrations");
const actor = (id: string, name: string, account: string, permissions: string[], kind = "agent") => ({ id, name, kind, account, permissions });
const directory = (actors: unknown[]) => ({ actors, defaults: { story: null, task: null, issue: null, epic: null }, executionDefaults: { Implementation: null, Investigation: null, Documentation: null, Operation: null } });
const project = async (pool: import("pg").Pool, actors: unknown[]) => {
  const { rows } = await pool.query("INSERT INTO projects (name, idempotency_key) VALUES ('P', 'k') RETURNING id");
  await pool.query("INSERT INTO actor_directories (project_id, directory) VALUES ($1, $2)", [rows[0].id, JSON.stringify(directory(actors))]);
  return rows[0].id as string;
};

test("the agent is the actor of its account, whatever the actor is called, and permissions are cumulative", needsDatabase, () => withDatabase(async (pool) => {
  await migrate(pool);
  const use = createUseCases(pool, fakeTaiga().source);
  const id = await project(pool, [actor("g", "GPT", "chatgpt", ["read"])]);
  assert.equal((await use.actors.agent(id, "ChatGPT")).id, "g");
  const saved = await use.actors.save(id, directory([actor("g", "GPT", "chatgpt", ["execute"]), actor("c", "Claude", "claude", ["administrator"]), actor("n", "New", "new", [])]), 1, "test");
  assert.deepEqual(saved.actors.map((a) => a.permissions), [["read", "execute"], ["read", "execute", "administrator"], []]);
}));

test("an agent and its account are refused or created together", needsDatabase, () => withDatabase(async (pool) => {
  process.env.NOMOS_SECRET_KEY = Buffer.alloc(32, 1).toString("base64");
  await migrate(pool);
  const use = createUseCases(pool, fakeTaiga().source);
  await assert.rejects(use.agents.create({ name: "claude", password: "x" }), { code: "connector-not-connected" });
  assert.deepEqual(await use.agents.list(), []);
}));

test("old data: tokens take the name of their account, actors follow, permissions become cumulative", needsDatabase, () => withDatabase(async (pool) => {
  const before = await mkdtemp(path.join(tmpdir(), "nomos-migrations-"));
  try {
    for (const file of await readdir(MIGRATIONS)) if (file < "0023") await cp(path.join(MIGRATIONS, file), path.join(before, file));
    await migrate(pool, before);
    const { rows } = await pool.query("INSERT INTO agent_tokens (name, digest) VALUES ('ChatGPT', 'a'), ('Loose', 'b') RETURNING id");
    await pool.query("INSERT INTO agent_logins (agent_id, username, secret) VALUES ($1, 'gpt-user', 'sealed')", [rows[0].id]);
    const id = await project(pool, [actor("g", "GPT", "gpt-user", ["execute"]), actor("l", "Loose", "owner", ["administer"]), actor("o", "Product Owner", "owner", ["read"], "person")]);
    await migrate(pool);
    assert.deepEqual((await pool.query("SELECT name, digest::text FROM agent_tokens ORDER BY digest")).rows.map((r) => r.name), ["gpt-user", "Loose"]);
    const stored = (await pool.query("SELECT directory, revision FROM actor_directories WHERE project_id = $1", [id])).rows[0];
    assert.deepEqual(stored.directory.actors, [actor("g", "gpt-user", "gpt-user", ["read", "execute"]), actor("l", "Loose", "owner", ["read", "execute", "administrator"]), actor("o", "Product Owner", "owner", ["read"], "person")]);
  } finally {
    await rm(before, { recursive: true, force: true });
  }
}));

test("old data: a token and an actor that may be one agent under two names stop the upgrade, and nothing changes", needsDatabase, () => withDatabase(async (pool) => {
  const before = await mkdtemp(path.join(tmpdir(), "nomos-migrations-"));
  try {
    for (const file of await readdir(MIGRATIONS)) if (file < "0023") await cp(path.join(MIGRATIONS, file), path.join(before, file));
    await migrate(pool, before);
    await pool.query("INSERT INTO agent_tokens (name, digest) VALUES ('ChatGPT', 'a')");
    const id = await project(pool, [actor("g", "GPT", "owner", ["execute"])]);
    await assert.rejects(migrate(pool), /Tokens with no actor \(ChatGPT\) and agent actors with no token \(GPT\)/);
    assert.deepEqual((await pool.query("SELECT directory, revision FROM actor_directories")).rows, [{ directory: directory([actor("g", "GPT", "owner", ["execute"])]), revision: 1 }]);
    // The remediation the message asks for, then the upgrade goes through and the token is that actor.
    await pool.query("UPDATE actor_directories SET directory = $1", [JSON.stringify(directory([actor("g", "ChatGPT", "owner", ["execute"])]))]);
    await migrate(pool);
    assert.equal((await createUseCases(pool, fakeTaiga().source).actors.agent(id, "ChatGPT")).id, "g");
  } finally {
    await rm(before, { recursive: true, force: true });
  }
}));
