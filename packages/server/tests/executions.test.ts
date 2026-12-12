import assert from "node:assert/strict";
import test from "node:test";
import type pg from "pg";
import { taigaProjectSource } from "../dist/connectors/taiga/projects.js";
import { migrate } from "../dist/db/migrate.js";
import { createExecutions } from "../dist/executions/executions.js";
import { createUseCases } from "../dist/use-cases.js";
import { mcpCaller } from "./support/mcp.ts";
import { needsDatabase, withDatabase } from "./support/pg.ts";
import { memoryTaiga } from "./support/taiga.ts";

/** A governed project with Tasks #1 to #3 in To Do, the first two with an owner. */
async function governed(pool: pg.Pool) {
  await migrate(pool);
  const { tables, client } = memoryTaiga();
  const real = taigaProjectSource(async () => client);
  const state = { writes: 0, move: real.moveTask };
  const source = { ...real, moveTask: async (...args: Parameters<typeof real.moveTask>) => { state.writes++; return state.move(...args); } };
  const use = createUseCases(pool, source);
  const { id } = await use.projects.create({ name: "Shop", start: "template" }, "k", "test");
  await use.activations.activate(id, 1, 1, "a", "test");
  const status = (name: string) => tables["task-statuses"].find((s) => s.name === name)!.id;
  tables.tasks = [1, 2, 3].map((ref) => ({ id: ref + 1000, ref, version: 1, project: tables.projects[0].id, subject: `Task ${ref}`, status: status("To Do"), assigned_to_extra_info: ref < 3 ? { username: "owner" } : null }));
  const stateOf = (ref: number) => tables["task-statuses"].find((s) => s.id === Number(tables.tasks[ref - 1].status))?.name;
  let key = 0;
  const move = (item: number, to: string, k = `m${++key}`, executions = use.executions) => executions.execute(id, { item, to, actor: "Claude" }, k);
  const open = async () => (await pool.query("SELECT status FROM transition_executions ORDER BY id")).rows.map((r) => r.status);
  return { id, use, source, real, state, tables, status, stateOf, move, open };
}

test("a move is written once, and what the workflow forbids is never written", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, state, stateOf, move } = await governed(pool);
  const moved = await move(1, "in progress", "once");
  assert.deepEqual([moved.decision, moved.from, moved.to, stateOf(1)], ["ALLOW", "To Do", "In Progress", "In Progress"]);
  assert.ok(moved.destinations.includes("Validation"));
  assert.deepEqual(await move(1, "in progress", "once"), moved);
  assert.equal(state.writes, 1);

  for (const [item, to, why] of [[1, "Done", /no Transition/], [3, "In Progress", /no owner/], [2, "In Progress", /At most 1 active Task: #1/]] as const) {
    const refused = await move(item, to);
    assert.equal(refused.decision, "DENY");
    assert.match(refused.reason, why);
  }
  assert.equal(state.writes, 1);
  const view = await use.executions.transitions(id, { item: 2, actor: "Claude" });
  assert.equal(view.transitions.find((t) => t.to === "In Progress")?.decision, "DENY");
  assert.equal(view.transitions.find((t) => t.to === "Cancelled")?.decision, "ALLOW");
  assert.deepEqual((await use.audit.list(id, { type: "transition" })).items.map((e) => e.result), ["deny", "deny", "deny", "allow"]);
  await assert.rejects(move(99, "Done"), { code: "item-not-found" });
}));

test("two moves at once never pass the limit", needsDatabase, () => withDatabase(async (pool) => {
  const { tables, status, move } = await governed(pool);
  const results = await Promise.allSettled([move(1, "In Progress"), move(2, "In Progress")]);
  for (const r of results) if (r.status === "rejected") assert.equal(r.reason.code, "busy");
  assert.equal(results.filter((r) => r.status === "fulfilled" && r.value.decision === "ALLOW").length, 1);
  assert.equal(tables.tasks.filter((t) => Number(t.status) === status("In Progress")).length, 1);
}));

test("a limit broken from outside blocks new work but not finishing what is open", needsDatabase, () => withDatabase(async (pool) => {
  const { tables, status, move } = await governed(pool);
  for (const t of tables.tasks.slice(0, 2)) t.status = status("In Progress");
  assert.equal((await move(1, "Validation")).decision, "ALLOW");
  assert.equal((await move(1, "In Progress")).decision, "DENY");
}));

test("a change made meanwhile in the Connector makes the write fail, not overwrite", needsDatabase, () => withDatabase(async (pool) => {
  const { state, open, move } = await governed(pool);
  state.move = async () => { throw Object.assign(new Error("version"), { status: 400 }); };
  assert.equal((await move(1, "In Progress")).decision, "DENY");
  assert.deepEqual(await open(), ["FAILED"]);
}));

test("no answer is UNCERTAIN: nothing is repeated, and the Connector settles it later", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, source, real, state, stateOf, open, move } = await governed(pool);
  const hurried = createExecutions(pool, source, use, 50);
  // Written, but the answer never came.
  state.move = async (...args) => { await real.moveTask(...args); return new Promise(() => {}); };
  assert.equal((await move(1, "In Progress", "lost", hurried)).decision, "UNCERTAIN");
  assert.equal(stateOf(1), "In Progress");
  state.move = real.moveTask;
  assert.equal((await move(1, "In Progress", "lost")).decision, "ALLOW");
  assert.equal(state.writes, 1);
  assert.deepEqual(await open(), ["SUCCEEDED"]);

  // Not written. Until a late write is impossible the item waits, and it keeps its place in the limit.
  assert.equal((await move(1, "Validation")).decision, "ALLOW");
  state.move = async () => new Promise(() => {});
  assert.equal((await move(2, "In Progress", "never", hurried)).decision, "UNCERTAIN");
  state.move = real.moveTask;
  assert.match((await move(2, "Cancelled")).reason, /still unknown/);
  assert.match((await move(1, "In Progress")).reason, /#2 already is/);
  await pool.query("UPDATE transition_executions SET started_at = now() - interval '2 minutes' WHERE idempotency_key = 'never'");
  assert.equal((await move(1, "In Progress")).decision, "ALLOW");
  assert.equal((await move(2, "In Progress", "never")).decision, "DENY");
  assert.deepEqual((await open()).filter((s) => s !== "SUCCEEDED"), ["FAILED"]);
  assert.equal((await use.audit.list(id, { result: "uncertain" })).items.length, 2);
}));


test("through MCP an agent does only what its permissions say, and never in the name of a person", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, state, stateOf } = await governed(pool);
  const call = await mcpCaller(use);
  const move = (actor: string) => call("nomos_execute_transition", { project_id: id, item: 1, to: "In Progress", actor, idempotency_key: actor });
  const allow = async (name: string, permissions: ("read" | "execute" | "administrator")[]) => {
    const { revision, ...directory } = await use.actors.get(id);
    await use.actors.save(id, { ...directory, actors: directory.actors.map((a) => (a.name === name ? { ...a, permissions } : a)) }, revision, "test");
  };

  assert.equal((await move("Product Owner")).code, "not-an-agent");
  await allow("Claude", ["read"]);
  const refused = await move("Claude");
  assert.deepEqual([refused.decision, refused.steps.at(-1).name], ["DENY", "Permission"]);
  assert.equal(state.writes, 0);

  const draft = await call("nomos_create_draft", { project_id: id });
  const activate = (actor: string) => call("nomos_activate_workflow", { project_id: id, actor, version: draft.number, revision: 1, idempotency_key: "v2" });
  await allow("Claude", ["read", "execute"]);
  for (const answer of [await activate("Claude"), await call("nomos_apply_template", { project_id: id, actor: "Claude", dry_run: false })]) assert.equal(answer.code, "permission-denied");
  assert.equal((await activate("Product Owner")).code, "not-an-agent");
  assert.equal((await use.projects.get(id)).activeVersion, 1);

  await allow("Claude", ["read", "execute", "administrator"]);
  assert.equal((await activate("Claude")).status, "active");
  assert.equal((await use.audit.list(id, { type: "activation" })).items[0].actor, "Claude");
  const { revision, ...directory } = await call("nomos_list_actors", { project_id: id });
  const save = (actor: string) => call("nomos_save_actors", { project_id: id, actor, revision, ...directory, defaults: { ...directory.defaults, task: "gpt" } });
  assert.equal((await save("GPT")).code, "permission-denied");
  assert.equal((await save("Claude")).defaults.task, "gpt");
  assert.equal((await save("Claude")).code, "revision-conflict");
  assert.equal((await use.actors.get(id)).defaults.task, "gpt");
  await move("GPT");
  assert.equal(stateOf(1), "In Progress");
}));

test("an agent with its own token acts as itself, and cannot pass as another", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, state, stateOf } = await governed(pool);
  const call = await mcpCaller(use, "claude");
  const move = (args: object) => call("nomos_execute_transition", { project_id: id, item: 1, to: "In Progress", idempotency_key: JSON.stringify(args), ...args });

  for (const actor of ["GPT", "Product Owner"]) assert.ok(["not-you", "not-an-agent"].includes((await move({ actor })).code), actor);
  assert.equal(state.writes, 0);
  assert.equal((await move({})).decision, "ALLOW");
  assert.equal(stateOf(1), "In Progress");
  assert.equal((await use.audit.list(id, { type: "transition" })).items[0].actor, "Claude");
  // The permission still comes from the project, and the name of the token may be written again.
  assert.equal((await call("nomos_activate_workflow", { project_id: id, actor: "Claude", version: 1, revision: 1, idempotency_key: "x" })).code, "permission-denied");

  assert.equal((await (await mcpCaller(use, "Stranger"))("nomos_execute_transition", { project_id: id, item: 1, to: "Validation", idempotency_key: "s" })).code, "unknown-actor");
  assert.equal((await (await mcpCaller(use))("nomos_execute_transition", { project_id: id, item: 1, to: "Validation", idempotency_key: "n" })).code, "actor-required");
}));
