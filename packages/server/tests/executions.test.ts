import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import type pg from "pg";
import { DEFAULT_WORKFLOW, descriptionContract, ExecutionType, latestVersions, type ArtifactInput } from "@nomos/shared";
import { TaigaClient } from "../dist/connectors/taiga/client.js";
import { createTaigaConnector } from "../dist/connectors/taiga/connector.js";
import { taigaProjectSource } from "../dist/connectors/taiga/projects.js";
import { migrate } from "../dist/db/migrate.js";
import { parseNomosHttpConfig, startNomosHttpServer } from "../dist/http.js";
import { createNomosServer } from "../dist/server.js";
import { createExecutions } from "../dist/executions/executions.js";
import { createUseCases } from "../dist/use-cases.js";
import { mcpCaller } from "./support/mcp.ts";
import { needsDatabase, withDatabase } from "./support/pg.ts";
import { fill } from "./support/builders.ts";
import { memoryTaiga } from "./support/taiga.ts";

const BLUEPRINT = fill("implementation-blueprint");

/** A governed project with Tasks #1 to #3 in To Do, the first two with an owner. */
async function governed(pool: pg.Pool) {
  await migrate(pool);
  const { tables, client: memory, state: connectorState } = memoryTaiga();
  const patches: Record<string, unknown>[] = [];
  const taiga = memory as unknown as { patch: (path: string, body: object) => Promise<unknown> };
  const getAll = (taiga as unknown as { getAll: (path: string, params?: object) => Promise<unknown> }).getAll;
  // The Task keeps its description, and the history lists the comments that were written, newest first.
  const client = { ...taiga, getAll: async (path: string, params?: object) => path.startsWith("/history/task/") ? [...patches].reverse().map((p) => ({ comment: p.comment })) : getAll(path, params), patch: async (path: string, body: object) => { patches.push(body); return taiga.patch(path, body); } } as never;
  const real = taigaProjectSource(async () => client);
  const state = { writes: 0, move: real.moveTask };
  const source = { ...real, moveTask: async (...args: Parameters<typeof real.moveTask>) => { state.writes++; return state.move(...args); }, moveStory: async (...args: Parameters<typeof real.moveStory>) => { state.writes++; return real.moveStory(...args); } };
  const use = createUseCases(pool, source);
  const { id } = await use.projects.create({ name: "Shop", start: "template" }, "k", "test");
  await use.activations.activate(id, 1, 1, "a", "test");
  const status = (name: string) => tables["task-statuses"].find((s) => s.name === name)!.id;
  const storyStatus = (name: string) => tables["userstory-statuses"].find((s) => s.name === name)!.id;
  tables.users = [{ id: 7, username: "owner", project: tables.projects[0].id }];
  tables.tasks = [1, 2, 3].map((ref) => ({ id: ref + 1000, ref, version: 1, project: tables.projects[0].id, subject: `Task ${ref}`, status: status("To Do"), assigned_to_extra_info: ref < 3 ? { username: "owner" } : null }));
  const stateOf = (ref: number) => tables["task-statuses"].find((s) => s.id === Number(tables.tasks[ref - 1]?.status))?.name;
  patches.length = 0;
  let key = 0;
  const slug = (name?: string) => name?.toLowerCase().replaceAll(" ", "-");
  /** Sends the artifact the move asks for, unless told which. */
  const send = (item: number, to: string, k: string, artifact?: ArtifactInput, executions = use.executions) => executions.execute(id, { item, to, actor: "Claude", artifact }, k);
  const move = (item: number, to: string, k = `m${++key}`, executions = use.executions) => {
    const model = DEFAULT_WORKFLOW.transitions.find((t) => t.id === `${slug(stateOf(item))}--${slug(to)}`)?.guards.find((g) => g.pill === "artifact-required")?.params.artifact;
    return send(item, to, k, model ? fill(model) : undefined, executions);
  };
  const open = async () => (await pool.query("SELECT status FROM transition_executions ORDER BY id")).rows.map((r) => r.status);
  return { id, use, source, real, state, tables, status, storyStatus, client, stateOf, move, send, open, patches, taiga: connectorState };
}

test("a move is written once, and what the workflow forbids is never written", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, state, stateOf, move } = await governed(pool);
  const moved = await move(1, "in progress", "once");
  assert.deepEqual([moved.decision, moved.from, moved.to, stateOf(1)], ["ALLOW", "To Do", "In Progress", "In Progress"]);
  assert.ok(moved.destinations.includes("Validation"));
  assert.deepEqual(await move(1, "in progress", "once"), moved);
  assert.equal(state.writes, 1);

  for (const [item, to, why] of [[1, "Done", /no Transition/], [3, "In Progress", /no assignee/], [2, "In Progress", /At most 1 active Task: #1/]] as const) {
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

test("only the assignee moves a card: preview and move refuse the others alike, and write nothing", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, state, stateOf, patches, tables } = await governed(pool);
  await ownAccounts(use, id, tables);
  tables.tasks[0].assigned_to_extra_info = { username: "gpt" };
  const by = (actor: string, item: number, key: string) => use.executions.execute(id, { item, to: "In Progress", actor, artifact: BLUEPRINT }, key);
  const preview = async (actor: string, item: number) => (await use.executions.transitions(id, { item, actor })).transitions.find((t) => t.to === "In Progress")!;
  // Permission to execute, or to administer, moves nothing that is somebody else's; nobody moves what is nobody's.
  for (const [actor, item, why] of [["claude", 1, /Only GPT moves it/], ["owner", 1, /Only GPT moves it/], ["claude", 3, /has no assignee, so nobody moves it/]] as const) {
    for (const got of [await preview(actor, item), await by(actor, item, `${actor}-${item}`)]) {
      assert.equal(got.decision, "DENY");
      assert.match(got.reason, why);
    }
  }
  assert.deepEqual([state.writes, patches.length], [0, 0]);
  assert.equal((await preview("gpt", 1)).decision, "ALLOW");
  assert.equal((await by("gpt", 1, "go")).decision, "ALLOW");
  // Status, assignee and artifact are one write, and the card changes hands with it.
  const claude = tables.users.find((u) => u.username === "claude")!.id;
  assert.deepEqual([state.writes, patches.length, patches[0].assigned_to, typeof patches[0].comment, stateOf(1)], [1, 1, claude, "string", "In Progress"]);
}));

test("a column of a State deleted in the Connector blocks every move, a different name blocks none", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, state, tables, patches, move, stateOf } = await governed(pool);
  const columns = tables["task-statuses"];
  const at = columns.findIndex((s) => s.name === "Validation");
  columns.find((s) => s.name === "In Progress")!.name = "Doing";
  assert.equal((await use.executions.transitions(id, { item: 1, actor: "Claude" })).transitions.find((t) => t.to === "In Progress")?.decision, "ALLOW");
  const [gone] = columns.splice(at, 1);
  const preview = (await use.executions.transitions(id, { item: 1, actor: "Claude" })).transitions.find((t) => t.to === "In Progress")!;
  for (const got of [preview, await move(1, "In Progress")]) {
    assert.equal(got.decision, "DENY");
    assert.match(got.reason, /column linked to Validation no longer exists/);
  }
  assert.deepEqual([state.writes, patches.length], [0, 0]);
  columns.splice(at, 0, gone);
  assert.equal((await move(1, "In Progress")).decision, "ALLOW");
  assert.equal(stateOf(1), "Doing");
}));

test("actors that share an account are all the assignee, each as itself", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, move } = await governed(pool);
  assert.equal((await use.executions.transitions(id, { item: 1, actor: "GPT" })).transitions.find((t) => t.to === "In Progress")?.decision, "ALLOW");
  assert.equal((await move(1, "In Progress")).decision, "ALLOW");
}));

test("the rules of an artifact are those of the version in force, and changing them changes the next move", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, state, patches, send } = await governed(pool);
  const none: ArtifactInput = { ...BLUEPRINT, sections: { ...BLUEPRINT.sections, "Risks / traps": "None" } };
  const asked = async () => (await use.executions.transitions(id, { item: 1, actor: "Claude" })).transitions.find((t) => t.to === "In Progress")!.artifact!;
  const packet = async () => (await use.executions.context(id, { item: 1 })).artifacts.find((a) => a.to === "In Progress")!;
  const first = await use.workflows.get(id);
  assert.equal((await asked()).fieldRules?.["Risks / traps"].requirement, "required_allow_none");

  const artifacts = first.document.artifacts.map((a) => (a.id === "implementation-blueprint" ? { ...a, templateId: undefined, fieldRules: { ...a.fieldRules!, "Risks / traps": { requirement: "required" as const, instructions: "Name one risk." } } } : a));
  const draft = await use.workflows.createDraft(id, { ...first.document, artifacts }, 1, "test");
  await use.activations.activate(id, draft.number, draft.revision, "rules", "test");

  for (const got of [await asked(), await packet()]) assert.deepEqual(got.fieldRules?.["Risks / traps"], { requirement: "required", instructions: "Name one risk." });
  const refused = await send(1, "In Progress", "none", none);
  assert.equal(refused.decision, "DENY");
  assert.match(refused.reason, /cannot be None: Risks \/ traps/);
  assert.deepEqual([state.writes, patches.length], [0, 0]);
  assert.equal((await send(1, "In Progress", "valid", BLUEPRINT)).decision, "ALLOW");
  assert.deepEqual((await pool.query("SELECT workflow_version AS v FROM transition_executions WHERE idempotency_key = 'valid'")).rows, [{ v: draft.number }]);
  assert.deepEqual((await use.workflows.get(id, 1)).document, first.document);
}));

test("pointing a Transition to another artifact changes what is advertised, accepted and written", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, state, patches, send } = await governed(pool);
  const first = await use.workflows.get(id);
  const other = { id: "other-plan", name: "Other Plan", version: "2.0.0", startsRound: true, answers: [], sections: ["Goal"] };
  const transitions = first.document.transitions.map((t) => (t.id === "to-do--in-progress" ? { ...t, guards: t.guards.map((g) => (g.pill === "artifact-required" ? { ...g, params: { artifact: other.id } } : g)) } : t));
  const draft = await use.workflows.createDraft(id, { ...first.document, artifacts: [...first.document.artifacts, other], transitions }, 1, "test");
  await use.activations.activate(id, draft.number, draft.revision, "other", "test");

  const shown = (await use.executions.transitions(id, { item: 1, actor: "Claude" })).transitions.find((t) => t.to === "In Progress")!.artifact!;
  const packet = (await use.executions.context(id, { item: 1 })).artifacts.find((a) => a.to === "In Progress")!;
  for (const got of [shown, packet]) assert.deepEqual([got.name, got.version, got.sections], [other.name, other.version, other.sections]);
  const old = await send(1, "In Progress", "old", BLUEPRINT);
  assert.equal(old.decision, "DENY");
  assert.match(old.reason, /Other Plan 2\.0\.0/);
  assert.deepEqual([state.writes, patches.length], [0, 0]);
  const moved = await send(1, "In Progress", "new", { model: "claude-test", effort: "High", sections: { Goal: "g" } });
  assert.equal(moved.decision, "ALLOW");
  assert.match(String(patches[0].comment), new RegExp(`Schema: Other Plan 2\\.0\\.0\nWorkflow version: ${draft.number}\n`));
}));

test("#200: a section named like an inherited property is missing until it is sent, and nothing is written", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, state, patches, send } = await governed(pool);
  const first = await use.workflows.get(id);
  const other = { id: "own-keys", name: "Own Keys", version: "1.0.0", startsRound: true, answers: [], sections: ["constructor"], fieldRules: { constructor: { requirement: "required" as const, instructions: "Say it." } } };
  const transitions = first.document.transitions.map((t) => (t.id === "to-do--in-progress" ? { ...t, guards: t.guards.map((g) => (g.pill === "artifact-required" ? { ...g, params: { artifact: other.id } } : g)) } : t));
  const draft = await use.workflows.createDraft(id, { ...first.document, artifacts: [...first.document.artifacts, other], transitions }, 1, "test");
  await use.activations.activate(id, draft.number, draft.revision, "own-keys", "test");
  const by = (key: string, sections: Record<string, string>) => send(1, "In Progress", key, { model: "claude-test", effort: "High", sections });

  const refused = await by("empty", {});
  assert.equal(refused.decision, "DENY");
  assert.match(refused.reason, /misses: constructor/);
  assert.deepEqual([state.writes, patches.length], [0, 0]);
  assert.equal((await by("sent", JSON.parse('{"constructor":"present"}'))).decision, "ALLOW");
  assert.match(String(patches[0].comment), /\*\*constructor\*\*\npresent/);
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

  // The write is late: the Connector may still take it. Time alone proves nothing, so the item waits and keeps its place in the limit.
  assert.equal((await move(1, "Validation")).decision, "ALLOW");
  let late: Parameters<typeof real.moveTask> | undefined;
  state.move = async (...args) => { late = args; return new Promise(() => {}); };
  assert.equal((await move(2, "In Progress", "never", hurried)).decision, "UNCERTAIN");
  state.move = real.moveTask;
  assert.match((await move(2, "Cancelled")).reason, /still unknown/);
  assert.match((await move(1, "In Progress")).reason, /#2 already is/);
  // The preview refuses with the same words the move would.
  const preview = async (item: number, to: string) => (await use.executions.transitions(id, { item, actor: "Claude" })).transitions.find((t) => t.to === to)!;
  assert.match((await preview(2, "Cancelled")).reason, /still unknown/);
  assert.match((await preview(1, "In Progress")).reason, /#2 already is/);
  await pool.query("UPDATE transition_executions SET started_at = now() - interval '2 minutes' WHERE idempotency_key = 'never'");
  assert.match((await move(1, "In Progress")).reason, /#2 already is/);
  assert.deepEqual((await open()).filter((s) => s !== "SUCCEEDED"), ["UNCERTAIN"]);
  await real.moveTask(...late!);
  assert.equal((await move(1, "Cancelled")).decision, "ALLOW");
  assert.equal((await move(2, "In Progress", "never")).decision, "ALLOW");
  assert.deepEqual((await open()).filter((s) => s !== "SUCCEEDED"), []);
  // What the Connector proved has nothing left for a person to settle.
  assert.deepEqual((await use.audit.list(id, { result: "uncertain" })).items.map((e) => e.resolution?.outcome), ["succeeded", "succeeded"]);
}));

test("a person settles an uncertain move once, and never by writing in the Connector", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, source, real, state, stateOf, patches, open, move, tables } = await governed(pool);
  tables.tasks[2].assigned_to_extra_info = { username: "owner" };
  const hurried = createExecutions(pool, source, use, 50);
  const uncertain = async () => (await use.audit.list(id, { result: "uncertain" })).items[0];
  const settle = async (outcome: "succeeded" | "failed", key: string) => use.executions.resolve(id, (await uncertain()).id, { outcome, note: "Looked in Taiga" }, key);

  // The process stopped in PENDING: the next move that reads the journal makes it UNCERTAIN, never FAILED.
  state.move = async () => new Promise(() => {});
  await move(1, "In Progress", "a", hurried);
  await pool.query("UPDATE transition_executions SET status = 'PENDING'");
  state.move = real.moveTask;
  await move(3, "Cancelled");
  assert.deepEqual((await open()).slice(0, 1), ["UNCERTAIN"]);
  assert.equal((await use.audit.list(id, { result: "uncertain" })).items.length, 2);

  // Settled as failed: once, the same key answers the same, and the item can move again.
  const failed = await settle("failed", "s1");
  assert.equal(failed.resolution?.outcome, "failed");
  assert.deepEqual(await settle("failed", "s1"), failed);
  await assert.rejects(settle("succeeded", "s2"), { code: "already-settled" });
  assert.equal((await pool.query("SELECT answer->>'decision' AS d FROM transition_executions WHERE idempotency_key = 'a'")).rows[0].d, "DENY");
  assert.equal((await move(1, "In Progress", "b")).decision, "ALLOW");
  assert.equal(patches.length, 2, "settling wrote nothing in the Connector: only the two moves did");

  // The write landed but its answer did not: failed is refused, succeeded is accepted.
  await move(1, "Validation");
  state.move = async (...args) => { await real.moveTask(...args); return new Promise(() => {}); };
  await move(2, "In Progress", "c", hurried);
  assert.equal(stateOf(2), "In Progress");
  await assert.rejects(settle("failed", "s3"), { code: "connector-shows-it" });
  // The journal says who settled: the agent by name, when it was not a person.
  const byAgent = await use.executions.resolve(id, (await uncertain()).id, { outcome: "succeeded", note: "Looked in Taiga" }, "s4", "Claude");
  assert.equal(byAgent.resolution?.outcome, "succeeded");
  assert.equal((await pool.query("SELECT answer->>'reason' AS r FROM transition_executions WHERE idempotency_key = 'c'")).rows[0].r, "Settled by Claude as succeeded: Looked in Taiga");
  assert.equal((await move(2, "In Progress", "c")).decision, "ALLOW");

  // An event of an older version has no journal row.
  await pool.query("INSERT INTO audit_events (project_id, actor, type, result, summary, request_id, steps) VALUES ($1, 'x', 'transition', 'uncertain', 'old', 'r', '[]')", [id]);
  await assert.rejects(settle("failed", "s5"), { code: "not-settleable" });
  await assert.rejects(use.executions.resolve(id, "999999", { outcome: "failed", note: "" }, "s6"), { code: "event-not-found" });
}));

test("what failed before the PATCH is a refusal, what may have reached Taiga is not", async () => {
  const task = { id: "1", ref: 1, subject: "", status: "1", owner: null, version: 1, order: 1, sprint: null, story: null };
  const move = (client: object) => taigaProjectSource(async () => client as never).moveTask("1", task, { status: "2", owner: "owner" }, undefined);
  const down = Object.assign(new Error("fetch failed"), { cause: { code: "ECONNREFUSED" } });
  await assert.rejects(move({ getAll: async () => { throw new DOMException("timeout", "TimeoutError"); } }), { code: "connector-unreachable" });
  await assert.rejects(move({ getAll: async () => [{ id: 7, username: "owner" }], patch: async () => { throw down; } }), { code: "connector-unreachable" });
  await assert.rejects(move({ getAll: async () => [{ id: 7, username: "owner" }], patch: async () => { throw new DOMException("timeout", "TimeoutError"); } }), (e) => e instanceof DOMException);
});

test("every JSON request of the Connector client can be aborted, uploads keep the default", async () => {
  const signals: (AbortSignal | null | undefined)[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => { signals.push(init?.signal); return new Response("{\"auth_token\":\"t\"}"); }) as typeof fetch;
  try {
    const taiga = new TaigaClient({ url: "http://taiga.invalid", username: "u", password: "p" });
    await taiga.get("/tasks");
    await taiga.postMultipart("/attachments", new FormData());
  } finally {
    globalThis.fetch = real;
  }
  assert.deepEqual(signals.map(Boolean), [true, true, false]);
});


test("through MCP an agent does only what its permissions say, and never in the name of a person", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, state, stateOf } = await governed(pool);
  const call = await mcpCaller(use);
  const move = (actor: string) => call("nomos_execute_transition", { project_id: id, item: 1, to: "In Progress", actor, idempotency_key: actor, artifact: BLUEPRINT });
  const allow = async (name: string, permissions: ("read" | "execute" | "administrator")[]) => {
    const { revision, ...directory } = await use.actors.get(id);
    await use.actors.save(id, { ...directory, actors: directory.actors.map((a) => (a.name === name ? { ...a, permissions } : a)) }, revision, "test");
  };

  assert.equal((await move("Product Owner")).code, "not-an-agent");
  await allow("Claude", ["read"]);
  const refused = await move("Claude");
  assert.deepEqual([refused.decision, refused.steps.at(-1).name], ["DENY", "Permission"]);
  assert.equal(state.writes, 0);

  for (const tool of ["nomos_create_draft", "nomos_save_draft"]) assert.equal((await call(tool, { project_id: id, actor: "Claude", version: 1, revision: 1, document: DEFAULT_WORKFLOW })).code, "permission-denied", tool);
  assert.equal((await call("nomos_save_draft", { project_id: id, actor: "Claude", version: 1, revision: 2, document: DEFAULT_WORKFLOW, in_force: true })).code, "permission-denied");
  await allow("Claude", ["read", "execute", "administrator"]);
  const draft = await call("nomos_create_draft", { project_id: id, actor: "Claude" });
  const activate = (actor: string) => call("nomos_activate_workflow", { project_id: id, actor, version: draft.number, revision: 1, idempotency_key: "v2" });
  await allow("Claude", ["read", "execute"]);
  for (const answer of [await activate("Claude"), await call("nomos_apply_template", { project_id: id, actor: "Claude", dry_run: false })]) assert.equal(answer.code, "permission-denied");
  for (const [tool, args] of [["nomos_rename_workflow", { name: "Mine" }], ["nomos_delete_version", {}]] as const) assert.equal((await call(tool, { project_id: id, actor: "Claude", version: draft.number, ...args })).code, "permission-denied", tool);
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
  const move = (args: object) => call("nomos_execute_transition", { project_id: id, item: 1, to: "In Progress", idempotency_key: JSON.stringify(args), artifact: BLUEPRINT, ...args });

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

test("a move that asks for an artifact is refused without it, and with it is one write that carries the status and the comment", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, state, stateOf, status: statusOf, open, send, patches } = await governed(pool);
  const shown = (await use.executions.transitions(id, { item: 1, actor: "Claude" })).transitions;
  const model = DEFAULT_WORKFLOW.artifacts[0];
  assert.deepEqual(shown.find((t) => t.to === "In Progress"), { to: "In Progress", decision: "ALLOW", reason: shown[0].reason, artifact: { name: model.name, version: model.version, sections: model.sections, fieldRules: model.fieldRules, agentInstructions: model.agentInstructions } });
  assert.equal(shown.find((t) => t.to === "Cancelled")?.artifact, undefined);

  const none = await send(1, "In Progress", "none");
  assert.deepEqual([none.decision, none.artifact], ["DENY", undefined]);
  assert.match(none.reason, /needs the artifact Implementation Blueprint/);
  const short = await send(1, "In Progress", "short", fill(model.id, ["Objective", "Stop condition"]));
  assert.match(short.reason, /misses: Objective, Stop condition/);
  assert.deepEqual([state.writes, stateOf(1), await open()], [0, "To Do", []]);

  const extra = await send(1, "In Progress", "extra", { ...BLUEPRINT, sections: { ...BLUEPRINT.sections, "Own note": "extra" } });
  assert.deepEqual([extra.decision, extra.artifact], ["DENY", undefined]);
  assert.match(extra.reason, /does not have: Own note/);
  assert.deepEqual([state.writes, patches.length, stateOf(1), await open()], [0, 0, "To Do", []]);

  const moved = await send(1, "In Progress", "full", BLUEPRINT);
  assert.deepEqual([moved.decision, moved.artifact?.modelId, moved.artifact?.round, moved.artifact?.id.length], ["ALLOW", model.id, 1, 36]);
  assert.deepEqual(await send(1, "In Progress", "full"), moved);
  assert.equal(state.writes, 1);
  assert.equal(patches.length, 1);
  const { comment, status } = patches[0] as { comment: string; status: number };
  assert.equal(status, statusOf("In Progress"));
  // The receiver of the transition is written in the same PATCH.
  assert.equal((patches[0] as { assigned_to: number }).assigned_to, 7);
  assert.match(comment, new RegExp(`^To Do → In Progress\nSchema: Implementation Blueprint 1.4.2\nWorkflow version: 1\nArtifact: ${moved.artifact!.id}\nAuthor: Claude\nModel: claude-test\nEffort: High\nRound: 1\n`));
  assert.ok(!comment.includes("Own note"));

  // The text is only in the Connector.
  const stored = JSON.stringify((await pool.query("SELECT answer, artifact FROM transition_executions")).rows) + JSON.stringify(await use.audit.list(id, {}));
  assert.ok(!stored.includes("text of Objective"));
  assert.deepEqual((await pool.query("SELECT artifact FROM transition_executions")).rows[0].artifact, moved.artifact);
}));

test("the second round is numbered 2, and each artifact answers the ones of the round that is open", needsDatabase, () => withDatabase(async (pool) => {
  const { move, patches } = await governed(pool);
  const ids = [(await move(1, "In Progress")).artifact!.id];
  ids.push((await move(1, "Validation")).artifact!.id);
  const again = await move(1, "In Progress");
  assert.equal(again.artifact?.round, 2);
  const last = await move(1, "Validation");
  assert.equal(last.artifact?.round, 2);
  const comments = patches.map((p) => p.comment as string);
  assert.match(comments[1], new RegExp(`Round: 1\nImplementation Blueprint: ${ids[0]}\n`));
  assert.match(comments[2], new RegExp(`Round: 2\nImplementation Blueprint: ${ids[0]}\nExecution Handoff: ${ids[1]}\n`));
  assert.match(comments[3], new RegExp(`Round: 2\nCorrection Blueprint: ${again.artifact!.id}\n`));
}));

test("a write settled later keeps its artifact and counts for the next round", needsDatabase, () => withDatabase(async (pool) => {
  const { use, source, real, state, stateOf, open, move, patches } = await governed(pool);
  state.move = async (...args) => { await real.moveTask(...args); return new Promise(() => {}); };
  assert.equal((await move(1, "In Progress", "lost", createExecutions(pool, source, use, 50))).decision, "UNCERTAIN");
  state.move = real.moveTask;
  const { artifact } = (await pool.query("SELECT artifact FROM transition_executions")).rows[0];
  assert.equal(artifact.modelId, "implementation-blueprint");
  assert.equal((await move(1, "Validation")).artifact?.round, 1);
  assert.deepEqual(await open(), ["SUCCEEDED", "SUCCEEDED"]);
  assert.equal(stateOf(1), "Validation");
  assert.match(patches[1].comment as string, new RegExp(`Round: 1\nImplementation Blueprint: ${artifact.id}\n`));
}));

test("the next work item is read from the live board order: FIRST and LAST differ, a reorder counts at once, a full limit selects nothing, and a failed read is not hidden", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, state, tables, source, storyStatus, move } = await governed(pool);
  const call = await mcpCaller(use, "Claude");
  const next = () => call("nomos_next_work_item", { project_id: id });
  const board = (...orders: number[]) => orders.forEach((order, i) => { tables.tasks[i].taskboard_order = order; });
  const rows = async () => (await pool.query("SELECT (SELECT count(*) FROM transition_executions) AS e, (SELECT count(*) FROM audit_events WHERE type = 'transition') AS a")).rows[0];
  const before = await rows();
  const pid = tables.projects[0].id;
  // Sprint 1 is open and first, Sprint 2 is open and later, Sprint 3 is closed. Story 11 (position 2) and Story 12 (position 1) are in Sprint 1.
  tables.milestones = [{ id: 1, project: pid, order: 1, closed: false }, { id: 2, project: pid, order: 2, closed: false }, { id: 3, project: pid, order: 0, closed: true }];
  const started = storyStatus("In Progress");
  tables.userstories = [{ id: 11, project: pid, milestone: 1, sprint_order: 2, status: started }, { id: 12, project: pid, milestone: 1, sprint_order: 1, status: started }, { id: 21, project: pid, milestone: 2, sprint_order: 1, status: started }];
  const place = (ref: number, milestone: number | null, user_story: number | null) => Object.assign(tables.tasks[ref - 1], { milestone, user_story });
  const plan = (...p: [number | null, number | null][]) => p.forEach(([m, u], i) => place(i + 1, m, u));
  const stories = tables.userstories;

  // All three Tasks in Story 11 of Sprint 1: the board order is taskboard_order, not the Task number: #2 is on top.
  plan([1, 11], [1, 11], [1, 11]);
  board(30, 10, 20);
  const first = await next();
  assert.deepEqual([first.item, first.policy, first.eligible], [2, "FIRST", [2, 3, 1]]);
  // A reorder in the Connector is honored by the very next read.
  board(30, 10, 5);
  assert.equal((await next()).item, 3);
  // Same position: the lower Task number comes first, always.
  board(5, 10, 5);
  assert.deepEqual((await next()).eligible, [1, 3, 2]);

  // A Story earlier in the Sprint wins over a Task higher on the board: #3 moves to Story 12 (position 1).
  plan([1, 11], [1, 11], [1, 12]);
  board(30, 10, 99);
  assert.deepEqual((await next()).eligible, [3, 2, 1]);
  // Reorder the Stories in the Connector: the very next read follows.
  stories[0].sprint_order = 0;
  assert.deepEqual((await next()).eligible, [2, 1, 3]);
  stories[0].sprint_order = 2;
  // A Task of a later Sprint never outranks the open Sprint, even with a smaller board position.
  plan([1, 11], [2, 21], [1, 11]);
  board(30, 1, 40);
  assert.deepEqual((await next()).eligible, [1, 3, 2]);
  // No Sprint, or a closed Sprint, is not eligible; a Task with no Story follows the Stories of its Sprint.
  plan([null, null], [3, null], [1, null]);
  assert.deepEqual((await next()).eligible, [3]);
  plan([1, null], [1, 11], [1, 12]);
  assert.deepEqual((await next()).eligible, [3, 2, 1]);
  plan([1, 11], [1, 11], [1, 11]);
  board(5, 10, 5);

  // LAST over the same ordered set picks the other end.
  const draft = await use.workflows.createDraft(id, (await use.workflows.get(id)).document, 1, "test");
  const saved = await use.workflows.saveDraft(id, draft.number, { ...draft.document, settings: { ...draft.document.settings, taskSelection: "LAST" } }, draft.revision, "test");
  await use.activations.activate(id, draft.number, saved.revision, "last", "test");
  const last = await next();
  assert.deepEqual([last.item, last.policy, last.eligible], [2, "LAST", [1, 3, 2]]);
  assert.equal(state.writes, 0);

  // The limit is full while #1 is active: nothing is selected, and it says why.
  await move(1, "in progress");
  const full = await next();
  assert.equal(full.item, null);
  assert.match(full.reason, /limit of 1 active Task is full: #1/);
  // A Task that is not waiting (here #1, active) is never offered: free the limit and #1 stays out.
  tables.tasks[0].status = tables["task-statuses"].find((s: { name: string }) => s.name === "Done")!.id;
  assert.deepEqual((await next()).eligible, [3, 2]);

  // A failed read of the Connector is the answer, never an older selection.
  const broken = createUseCases(pool, { ...source, tasks: async () => { throw new Error("down"); } });
  assert.equal((await (await mcpCaller(broken, "Claude"))("nomos_next_work_item", { project_id: id })).code, "connector-unavailable");
  assert.equal((await (await mcpCaller(use, "Stranger"))("nomos_next_work_item", { project_id: id })).code, "unknown-actor");
  // Selection wrote nothing in the Connector and nothing in NOMOS (the one move above is the only row).
  const after = await rows();
  assert.deepEqual([Number(after.e) - Number(before.e), Number(after.a) - Number(before.a) > 0], [1, true]);
}));

test("Human Decision: the request is required on the way in, the resolution cites it, only its assignee the Product Owner leaves, and the unblock is in the same PATCH", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, tables, status, stateOf, send, patches, state } = await governed(pool);
  await ownAccounts(use, id, tables);
  tables.tasks[0].status = status("In Progress");
  tables.tasks[0].assigned_to_extra_info = { username: "claude" };
  const asOwner = (to: string, artifact: ArtifactInput | undefined, key: string, actor = "owner") => use.executions.execute(id, { item: 1, to, actor, artifact }, key);

  // In: no request, no move.
  const without = await send(1, "Human Decision", "hd0");
  assert.equal(without.decision, "DENY");
  assert.match(without.reason, /Human Decision Request/);
  assert.equal(stateOf(1), "In Progress");
  assert.equal(patches.length, 0);
  const wrong = await send(1, "Human Decision", "hd0b", fill("workflow-request"));
  assert.equal(wrong.decision, "DENY");

  // In: with the request, allowed, written as a comment.
  const entered = await send(1, "Human Decision", "hd1", fill("human-decision-request"));
  assert.equal(entered.decision, "ALLOW");
  assert.equal(stateOf(1), "Human Decision");
  assert.match(String(patches[0].comment), /Schema: Human Decision Request 1\.0\.0/);
  assert.equal("is_blocked" in patches[0], false);
  assert.equal(patches[0].assigned_to, 7);
  patches.length = 0;
  tables.tasks[0].assigned_to_extra_info = { username: "owner" };

  // Out: an actor that can execute but does not hold the card is denied, with nothing written.
  const intruder = await send(1, "Validation", "hd2", fill("human-decision-resolution"));
  assert.equal(intruder.decision, "DENY");
  assert.match(intruder.reason, /Only Product Owner moves it/);
  // Out: the right actor without the resolution is denied.
  const bare = await asOwner("Validation", undefined, "hd3");
  assert.equal(bare.decision, "DENY");
  assert.match(bare.reason, /Human Decision Resolution/);
  assert.equal(patches.length, 0);
  assert.equal(stateOf(1), "Human Decision");

  // Out: allowed, one single PATCH with status, owner, comment and is_blocked=false; the resolution cites the request.
  const left = await asOwner("Validation", fill("human-decision-resolution"), "hd4");
  assert.equal(left.decision, "ALLOW");
  assert.equal(patches.length, 1);
  assert.equal(patches[0].is_blocked, false);
  assert.equal(patches[0].status, status("Validation"));
  assert.ok("assigned_to" in patches[0] && typeof patches[0].comment === "string");
  assert.match(String(patches[0].comment), new RegExp(`Human Decision Request: ${entered.artifact!.id}`));
  assert.ok(left.steps.some((s) => s.name === "Set Blocked" && s.outcome === "done"));
  assert.equal(state.writes, 2);
  assert.equal(stateOf(1), "Validation");
  // History is preserved: both artifacts remain in the journal.
  const { rows } = await pool.query("SELECT artifact->>'modelId' AS m FROM transition_executions WHERE item_ref = 1 AND status = 'SUCCEEDED' AND artifact IS NOT NULL ORDER BY id");
  assert.deepEqual(rows.map((r) => r.m), ["human-decision-request", "human-decision-resolution"]);
}));

test("a person moves an item through the HTTP route: identity from the directory, the same engine, one write", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, tables, status, stateOf, send, patches, state } = await governed(pool);
  tables.tasks[0].status = status("In Progress");
  const entered = await send(1, "Human Decision", "h-in", fill("human-decision-request"));
  assert.equal(entered.decision, "ALLOW");
  patches.length = 0;
  const writes = state.writes;
  const serve = async (env: Record<string, string> = {}) => {
    const http = await startNomosHttpServer(parseNomosHttpConfig({ NOMOS_HTTP_PORT: "0", ...env }), () => createNomosServer(), undefined, use);
    const origin = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    const call = async (method: string, body?: unknown, headers: Record<string, string> = {}, item = 1) => {
      const r = await fetch(`${origin}/api/v1/projects/${id}/items/${item}/transitions`, { method, headers: method === "GET" ? headers : { origin, "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
      const text = await r.text();
      return { status: r.status, body: text.startsWith("{") ? JSON.parse(text) : text };
    };
    return { http, call };
  };
  const counts = async () => { const { rows: [r] } = await pool.query("SELECT (SELECT count(*) FROM transition_executions) AS e, (SELECT count(*) FROM audit_events WHERE type = 'transition') AS a"); return `${r.e}/${r.a}/${patches.length}/${state.writes}`; };
  const sections = fill("human-decision-resolution").sections;
  const directory = () => use.actors.get(id);
  const saveActors = async (change: (a: Awaited<ReturnType<typeof directory>>["actors"]) => Awaited<ReturnType<typeof directory>>["actors"]) => {
    const { revision, actors, defaults } = await directory();
    await use.actors.save(id, { actors: change(actors), defaults }, revision, "test");
  };
  const { http, call } = await serve();
  try {
    // The person is the one administrator of the directory, read on the server.
    const view = await call("GET");
    assert.equal(view.status, 200);
    assert.equal(view.body.transitions.find((t: { to: string }) => t.to === "Validation").decision, "ALLOW");
    assert.deepEqual(view.body.transitions.find((t: { to: string }) => t.to === "Validation").artifact.sections, Object.keys(sections));

    // The key is required; an invalid artifact is a 422; a missing one is a DENY from the engine. None writes.
    const before = await counts();
    assert.equal((await call("POST", { to: "Validation" })).body.code, "idempotency-key-required");
    assert.equal((await call("POST", { to: "Validation", artifact: { sections: "no" } }, { "idempotency-key": "x" })).status, 422);
    const bare = await call("POST", { to: "Validation" }, { "idempotency-key": "h-bare" });
    assert.equal(bare.body.decision, "DENY");
    assert.match(bare.body.reason, /Human Decision Resolution/);
    const wrong = await call("POST", { to: "Validation", artifact: { sections: { ...sections, Decision: " " } } }, { "idempotency-key": "h-wrong" });
    assert.equal(wrong.body.decision, "DENY");
    assert.equal(patches.length, 0);
    assert.equal(state.writes, writes);
    assert.equal((await pool.query("SELECT 1 FROM transition_executions")).rowCount, Number(before.split("/")[0]));

    // An actor sent by the browser and an agent token change nothing: the journal records the person.
    const token = (await use.agents.create({ name: "Claude" })).token;
    const done = await call("POST", { to: "Validation", actor: "Claude", artifact: { sections } }, { "idempotency-key": "h-ok", authorization: `Bearer ${token}`, "x-actor": "Claude" });
    assert.equal(done.status, 200);
    assert.equal(done.body.decision, "ALLOW");
    assert.equal(stateOf(1), "Validation");
    assert.equal(patches.length, 1);
    assert.equal(patches[0].is_blocked, false);
    assert.equal(patches[0].status, status("Validation"));
    assert.match(String(patches[0].comment), /Author: Product Owner/);
    assert.equal(state.writes, writes + 1);
    const { rows } = await pool.query("SELECT actor FROM transition_executions WHERE idempotency_key = 'h-ok'");
    assert.deepEqual(rows, [{ actor: "Product Owner" }]);
    const events = (await use.audit.list(id, { type: "transition" })).items;
    assert.ok(events.every((e) => e.actor !== "UI"));
    assert.equal(events[0].actor, "Product Owner");

    // The same key again answers the same and writes nothing.
    assert.deepEqual((await call("POST", { to: "Validation", artifact: { sections } }, { "idempotency-key": "h-ok" })).body, done.body);
    assert.equal(patches.length, 1);
    assert.equal(state.writes, writes + 1);

    // The MCP still refuses a person, whatever the route does.
    const mcp = await mcpCaller(use);
    assert.equal((await mcp("nomos_execute_transition", { project_id: id, item: 1, to: "In Progress", actor: "Product Owner", idempotency_key: "m1" })).code, "not-an-agent");
    assert.equal((await (await mcpCaller(use, "Claude"))("nomos_execute_transition", { project_id: id, item: 1, to: "In Progress", actor: "Product Owner", idempotency_key: "m2" })).code, "not-an-agent");

    // Zero or several administrators who are people: explicit refusal, nothing written.
    const quiet = await counts();
    const original = (await directory()).actors;
    await saveActors((a) => a.map((x) => (x.kind === "person" ? { ...x, permissions: ["read", "execute"] } : x)));
    const none = [await call("GET"), await call("POST", { to: "Done" }, { "idempotency-key": "h-0" })];
    await saveActors((a) => [...a.map((x) => (x.id === "owner" ? { ...x, permissions: ["read", "execute", "administrator"] as typeof x.permissions } : x)), { id: "second", name: "Second", kind: "person", account: "second", permissions: ["read", "execute", "administrator"] }]);
    const many = [await call("GET"), await call("POST", { to: "Done" }, { "idempotency-key": "h-2" })];
    for (const r of [...none, ...many]) assert.deepEqual([r.status, r.body.code], [409, "ambiguous-human-identity"]);
    assert.equal(await counts(), quiet);

    // Another person with the power is the only human: the transition that asks for the Product Owner is denied, and nothing is written.
    tables.tasks[0].status = status("Human Decision");
    await saveActors(() => original.map((x) => (x.id === "owner" ? { ...x, permissions: ["read", "execute"] as typeof x.permissions } : x)).concat({ id: "second", name: "Second", kind: "person", account: "second", permissions: ["read", "execute", "administrator"] }));
    const other = await call("POST", { to: "Validation", artifact: { sections } }, { "idempotency-key": "h-other" });
    assert.equal(other.body.decision, "DENY");
    assert.match(other.body.reason, /Only Product Owner/);
    assert.equal(patches.length, 1);
  } finally {
    http.close();
  }

  // A foreign origin and an address that is not allowed are refused before the use case, with nothing written.
  const frozen = await counts();
  const foreign = await serve();
  try {
    const bad = await fetch(`http://127.0.0.1:${(foreign.http.address() as AddressInfo).port}/api/v1/projects/${id}/items/1/transitions`, { method: "POST", headers: { origin: "http://elsewhere.example", "content-type": "application/json", "idempotency-key": "h-f" }, body: JSON.stringify({ to: "Validation", artifact: { sections } }) });
    assert.deepEqual([bad.status, (await bad.json()).code], [403, "origin-mismatch"]);
  } finally {
    foreign.http.close();
  }
  const closed = await serve({ NOMOS_ADMIN_ALLOW_FROM: "192.0.2.1" });
  try {
    assert.equal((await closed.call("GET")).status, 403);
    assert.equal((await closed.call("POST", { to: "Validation", artifact: { sections } }, { "idempotency-key": "h-n" })).status, 403);
  } finally {
    closed.http.close();
  }
  assert.equal(await counts(), frozen);
}));

/** The project of `governed` with Story #5 in Ready, holding Tasks #1 and #2 (owned); Task #3 has no Story. */
async function withStory(pool: pg.Pool) {
  const world = await governed(pool);
  const { tables, storyStatus, id, use } = world;
  const project = tables.projects[0].id;
  tables.userstories = [{ id: 501, ref: 5, project, subject: "Checkout", version: 1, status: storyStatus("Ready"), milestone: 1, sprint_order: 1, assigned_to_extra_info: { username: "owner" } }];
  tables.tasks.slice(0, 2).forEach((t) => { t.user_story = 501; });
  tables.tasks[2].assigned_to_extra_info = { username: "owner" };
  const storyIs = () => tables["userstory-statuses"].find((x) => x.id === Number(tables.userstories[0].status))?.name;
  const moveStory = (to: string, key: string, artifact?: ArtifactInput, actor = "Claude") => use.executions.execute(id, { item: 5, type: "story", to, actor, artifact }, key);
  /** Takes a Task through the whole way to Done. */
  const finish = async (ref: number) => { for (const to of ["In Progress", "Validation", "Done"]) assert.equal((await world.move(ref, to)).decision, "ALLOW", `#${ref} to ${to}`); };
  return { ...world, moveStory, storyIs, finish };
}

test("a Task cannot start under a Story that has not started, and the Story is started by an explicit move", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, state, stateOf, move, moveStory, storyStatus, storyIs, patches } = await withStory(pool);
  const refused = await move(1, "In Progress");
  assert.equal(refused.decision, "DENY");
  assert.match(refused.reason, /Story #5 is in Ready and has not started/);
  assert.equal(state.writes, 0);
  assert.match((await use.executions.next(id)).reason ?? "", /No Task of an open Sprint|have not started/);
  assert.equal((await use.executions.transitions(id, { item: 1, actor: "Claude" })).transitions.find((t) => t.to === "In Progress")?.decision, "DENY");

  // A Task without a Story starts freely.
  assert.equal((await move(3, "In Progress")).decision, "ALLOW");
  assert.equal((await move(3, "Cancelled")).decision, "ALLOW");

  const started = await moveStory("In Progress", "s1");
  assert.deepEqual([started.decision, started.itemType, started.from, started.to, storyIs()], ["ALLOW", "story", "Ready", "In Progress", "In Progress"]);
  assert.equal(patches.at(-1)!.status, storyStatus("In Progress"));
  assert.equal((await move(1, "In Progress")).decision, "ALLOW");
  assert.equal(stateOf(1), "In Progress");
  // The journal tells which kind of item moved.
  assert.deepEqual((await pool.query("SELECT item_type, item_ref FROM transition_executions WHERE item_type = 'story'")).rows, [{ item_type: "story", item_ref: 5 }]);
  assert.equal((await use.audit.list(id, { type: "transition" })).items.some((e) => e.summary === "Story #5: Ready → In Progress"), true);
  await assert.rejects(use.executions.execute(id, { item: 1, type: "story", to: "Done", actor: "Claude" }, "x"), { code: "item-not-found" });
}));

test("closing the last Task takes the Story to Validation once, in the name of NOMOS, and never to Done", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, state, tables, stateOf, move, moveStory, storyIs, finish, send, patches } = await withStory(pool);
  await moveStory("In Progress", "s1");
  await finish(1);
  assert.equal(storyIs(), "In Progress");

  assert.equal((await move(2, "In Progress")).decision, "ALLOW");
  assert.equal((await move(2, "Validation")).decision, "ALLOW");
  const writesBefore = state.writes;
  const last = await send(2, "Done", "last", fill("validation-approval"));
  assert.deepEqual([last.decision, last.promotion], ["ALLOW", { item: 5, from: "In Progress", to: "Validation", decision: "ALLOW" }]);
  assert.equal(storyIs(), "Validation");
  assert.equal(state.writes, writesBefore + 2);

  // What the Story received: the fact and nothing else, no model, no effort, no acceptance claim.
  const comment = patches.at(-1)!.comment as string;
  assert.match(comment, /^In Progress → Validation\nSchema: Story Readiness 1\.0\.0\nWorkflow version: \d+\nArtifact: [\w-]+\nAuthor: NOMOS\nRound: 1\n/);
  assert.doesNotMatch(comment, /Model:|Effort:/);
  assert.match(comment, /\*\*Story\*\*\n#5 Checkout/);
  assert.match(comment, /\*\*Tasks\*\*\n#1 Done\n#2 Done/);
  const row = (await pool.query("SELECT actor, status, idempotency_key, answer FROM transition_executions WHERE item_type = 'story' AND to_state = 'Validation'")).rows[0];
  assert.deepEqual([row.actor, row.status, row.idempotency_key], ["NOMOS", "SUCCEEDED", "last:story-readiness"]);
  assert.match(row.answer.steps[0].detail, /Task #2 moved to Done \(execution \d+\)/);
  const events = (await use.audit.list(id, { type: "transition" })).items;
  assert.deepEqual(events.filter((e) => e.actor === "NOMOS").map((e) => [e.summary, e.result]), [["Story #5: In Progress → Validation", "allow"]]);
  // NOMOS is not an actor of the project.
  assert.equal((await use.actors.get(id)).actors.some((a) => a.name === "NOMOS"), false);

  // The same request again changes nothing; another Task closing later promotes nothing again.
  assert.deepEqual(await send(2, "Done", "last", fill("validation-approval")), (await pool.query("SELECT answer - 'intent' AS answer FROM transition_executions WHERE idempotency_key = 'last'")).rows[0].answer);
  assert.equal(state.writes, writesBefore + 2);
  tables.tasks.push({ id: 1004, ref: 4, version: 1, project: tables.projects[0].id, subject: "Late", status: tables["task-statuses"].find((x) => x.name === "To Do")!.id, assigned_to_extra_info: { username: "owner" }, user_story: 501 });
  assert.equal((await move(4, "Cancelled")).promotion, undefined);
  assert.equal(storyIs(), "Validation");
  assert.equal(stateOf(2), "Done");
}));

test("NOMOS takes the Story to readiness whoever holds it, even nobody, and no further", needsDatabase, async () => {
  for (const holder of [null, "gpt"]) await withDatabase(async (pool) => {
    const world = await withStory(pool);
    const { id, use, tables, moveStory, storyIs, finish } = world;
    await ownAccounts(use, id, tables);
    const held = (username: string | null) => (username === null ? null : { username });
    for (const item of [...tables.tasks, tables.userstories[0]]) item.assigned_to_extra_info = held("claude");
    await moveStory("In Progress", "s1");
    tables.userstories[0].assigned_to_extra_info = held(holder);
    await finish(1);
    await finish(2);
    assert.equal(storyIs(), "Validation", String(holder));
    const closing = await moveStory("Done", "s2", fill("validation-approval"));
    assert.deepEqual([closing.decision, storyIs()], ["DENY", "Validation"], String(holder));
  });
});

test("a Story with an open Task cannot be approved, and approval is an explicit move with its artifact", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, state, tables, storyStatus, moveStory, storyIs, finish, move } = await withStory(pool);
  await moveStory("In Progress", "s1");
  await finish(1);
  tables.tasks[1].status = tables["task-statuses"].find((x) => x.name === "In Progress")!.id;
  // Only what the Connector shows counts, so the Story is moved by hand into Validation to ask about the approval.
  tables.userstories[0].status = storyStatus("Validation");
  const denied = await moveStory("Done", "a1", fill("validation-approval"));
  assert.equal(denied.decision, "DENY");
  assert.match(denied.reason, /still has open Tasks: #2/);
  assert.equal(storyIs(), "Validation");
  assert.equal((await use.executions.transitions(id, { item: 5, type: "story", actor: "Claude" })).transitions.find((t) => t.to === "Done")?.decision, "DENY");

  tables.tasks[1].status = tables["task-statuses"].find((x) => x.name === "Done")!.id;
  const writes = state.writes;
  const noArtifact = await moveStory("Done", "a2");
  assert.equal(noArtifact.decision, "DENY");
  assert.match(noArtifact.reason, /Validation Approval/);
  assert.equal(state.writes, writes);
  const approved = await moveStory("Done", "a3", fill("validation-approval"));
  assert.deepEqual([approved.decision, storyIs()], ["ALLOW", "Done"]);
  assert.equal(approved.promotion, undefined);
  assert.equal((await move(3, "Cancelled")).decision, "ALLOW");
}));

test("a direct write of the status of a Story is refused when the workflow governs Stories", needsDatabase, () => withDatabase(async (pool) => {
  const { use, client, tables } = await withStory(pool);
  const connector = createTaigaConnector(client);
  const refusal = await use.admit(connector, "taiga_userstories_update", { id: 501, version: 1, status: 3 });
  assert.equal(refusal?.code, "governed-property");
  assert.match(refusal!.message, /governs the status of its Stories/);
  assert.equal(await use.admit(connector, "taiga_userstories_update", { id: 501, version: 1, subject: "Other" }), null);
  assert.equal(tables.userstories[0].subject, "Checkout");
}));

test("a Story that could not be promoted when its last Task closed is promoted once by the next move, from what the Connector shows", needsDatabase, () => withDatabase(async (pool) => {
  const { use, source, state, tables, move, send, moveStory, storyIs, finish, patches } = await withStory(pool);
  await moveStory("In Progress", "s1");
  await finish(1);
  assert.equal((await move(2, "In Progress")).decision, "ALLOW");
  assert.equal((await move(2, "Validation")).decision, "ALLOW");
  // The write of the Story is refused: the Task stays Done, and the answer is not a failure.
  const broken = createExecutions(pool, { ...source, moveStory: async () => { throw Object.assign(new Error("refused"), { status: 400 }); } }, use);
  const last = await send(2, "Done", "last", fill("validation-approval"), broken);
  assert.deepEqual([last.decision, last.promotion, storyIs()], ["ALLOW", { item: 5, from: "In Progress", to: "Validation", decision: "DENY" }, "In Progress"]);
  assert.deepEqual((await pool.query("SELECT status, item_type FROM transition_executions WHERE idempotency_key LIKE 'last%' ORDER BY id")).rows.map((r) => `${r.item_type}:${r.status}`), ["task:SUCCEEDED", "story:FAILED"]);

  // The process stopped there: any later governed move reads the journal and the Connector, and pays what is owed.
  const writes = state.writes;
  assert.equal((await move(3, "In Progress")).decision, "ALLOW");
  assert.equal(storyIs(), "Validation");
  assert.equal(state.writes, writes + 2);
  assert.equal((patches.filter((p) => String(p.comment).includes("Story Readiness"))).length, 1);
  const rows = (await pool.query("SELECT actor, status, idempotency_key FROM transition_executions WHERE item_type = 'story' AND status = 'SUCCEEDED'")).rows;
  assert.deepEqual(rows.filter((r) => r.idempotency_key.startsWith("last")), [{ actor: "NOMOS", status: "SUCCEEDED", idempotency_key: "last:story-readiness:1" }]);

  // Already in Validation: nothing more is written, whatever moves next.
  const after = state.writes;
  assert.equal((await move(3, "Cancelled")).decision, "ALLOW");
  assert.equal(state.writes, after + 1);
  assert.equal((await pool.query("SELECT 1 FROM transition_executions WHERE item_type = 'story' AND status = 'SUCCEEDED'")).rowCount, 2);
  void tables;
}));

test("a Task reopened before the retry keeps its Story where it is", needsDatabase, () => withDatabase(async (pool) => {
  const { use, source, tables, move, send, moveStory, storyIs, finish, state } = await withStory(pool);
  await moveStory("In Progress", "s1");
  await finish(1);
  await move(2, "In Progress"); await move(2, "Validation");
  const broken = createExecutions(pool, { ...source, moveStory: async () => { throw Object.assign(new Error("refused"), { status: 400 }); } }, use);
  assert.equal((await send(2, "Done", "last", fill("validation-approval"), broken)).promotion?.decision, "DENY");
  tables.tasks[2].assigned_to_extra_info = { username: "owner" };
  tables.tasks[1].status = tables["task-statuses"].find((x) => x.name === "In Progress")!.id;
  const writes = state.writes;
  assert.equal((await move(3, "Cancelled")).decision, "ALLOW");
  assert.equal(storyIs(), "In Progress");
  assert.equal(state.writes, writes + 1);
}));

test("a Task settled by a person as moved to a final State promotes its Story", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, source, real, state, moveStory, storyIs, finish, move, send } = await withStory(pool);
  await moveStory("In Progress", "s1");
  await finish(1);
  await move(2, "In Progress"); await move(2, "Validation");
  const hurried = createExecutions(pool, source, use, 50);
  // Written, but the answer never came: the Task is Done in the Connector and UNCERTAIN in the journal.
  state.move = async (...args) => { await real.moveTask(...args); return new Promise(() => {}); };
  assert.equal((await send(2, "Done", "lost", fill("validation-approval"), hurried)).decision, "UNCERTAIN");
  assert.equal(storyIs(), "In Progress");
  const event = (await use.audit.list(id, { result: "uncertain" })).items[0];
  await use.executions.resolve(id, event.id, { outcome: "succeeded", note: "Looked in Taiga" }, "r1");
  assert.equal(storyIs(), "Validation");
  assert.deepEqual((await pool.query("SELECT actor, status, idempotency_key FROM transition_executions WHERE item_type = 'story' AND actor = 'NOMOS'")).rows, [{ actor: "NOMOS", status: "SUCCEEDED", idempotency_key: "lost:story-readiness" }]);
  // Repeating the settlement writes nothing more.
  const writes = state.writes;
  await use.executions.resolve(id, event.id, { outcome: "succeeded", note: "Looked in Taiga" }, "r1");
  assert.equal(state.writes, writes);
}));

test("a Task is hydrated from the card, the live state and the latest Execution Packet, and a correction replaces the packet without touching the earlier one", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, tables, move, send } = await governed(pool);
  assert.deepEqual((await use.executions.contract(id)).sections, descriptionContract("task"));
  assert.equal(descriptionContract("task").length, 11);
  assert.ok(DEFAULT_WORKFLOW.artifacts.find((a) => a.id === "implementation-blueprint")!.sections.includes("Execution context"));
  tables.tasks[0].description = "**Purpose**\nStable card text";
  assert.equal((await use.executions.context(id, { item: 1 })).executionPacket, null);
  const first = await move(1, "In Progress");
  const context = await use.executions.context(id, { item: 1 });
  assert.deepEqual([context.state, context.owner, context.card.description, context.card.sections.length], ["In Progress", "Product Owner", "**Purpose**\nStable card text", 11]);
  assert.equal(context.executionPacket?.artifact, first.artifact?.id);
  assert.match(context.executionPacket!.text, /Schema: Implementation Blueprint 1\.4\.2/);
  // #200: the instructions are for the writer. The pinned entry carries its own; the packet built from the artifact never does.
  const library = latestVersions((await use.templates.library()).versions);
  const pinned = (await use.executions.transitions(id, { item: 1, actor: "Claude" })).transitions.flatMap((o) => (o.artifact ? [o.artifact] : []));
  assert.ok(pinned.length > 0);
  assert.ok(pinned.every((x) => x.agentInstructions === library.find((v) => v.name === x.name)?.agentInstructions));
  assert.doesNotMatch(context.executionPacket!.text, /Mandatory GPT preflight checklist/);
  assert.equal(context.card.agentInstructions, library.find((v) => v.id === "task-description")!.agentInstructions);
  // A required section answered "None" refuses the move, and nothing is written.
  const handoff = fill("execution-handoff");
  const [required] = Object.entries(pinned.find((x) => x.name === "Execution Handoff")!.fieldRules!).find(([, rule]) => rule.requirement === "required")!;
  assert.equal((await send(1, "Validation", "none", { ...handoff, sections: { ...handoff.sections, [required]: "None" } })).decision, "DENY");
  assert.equal((await use.executions.context(id, { item: 1 })).state, "In Progress");
  // A move that is not a round start does not replace the packet; a correction does, as a new artifact.
  await move(1, "Validation");
  assert.equal((await use.executions.context(id, { item: 1 })).executionPacket?.artifact, first.artifact?.id);
  const fixed = await send(1, "In Progress", "fix", fill("correction-blueprint"));
  assert.equal(fixed.decision, "ALLOW");
  const after = await use.executions.context(id, { item: 1 });
  assert.equal(after.executionPacket?.name, "Correction Blueprint");
  assert.equal(after.executionPacket?.round, 2);
  assert.notEqual(after.executionPacket?.artifact, first.artifact?.id);
  // The agent needs no more than the pointer: the MCP tool answers from (project, item).
  const call = await mcpCaller(use, "Claude");
  assert.equal((await call("nomos_get_task_context", { project_id: id, item: 1 })).executionPacket.round, 2);
  assert.equal((await call("nomos_get_card_contract", { project_id: id })).sections[0], "Execution Type");
}));

test("Request: the Workflow alone chooses who receives, whatever the artifact or the history say", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, status, tables } = await governed(pool);
  tables.tasks[0].status = status("In Progress");
  const ask = (actor: string, k: string) => use.executions.execute(id, { item: 1, to: "Request", actor, artifact: { ...fill("workflow-request"), sections: { ...fill("workflow-request").sections, "Recipient actor": "nobody" } } }, k);
  const assigned = (a: { steps: { name: string; detail: string }[] }) => a.steps.find((s) => s.name === "Assign Actor")?.detail;

  const toGpt = await ask("Claude", "r1");
  assert.equal(toGpt.decision, "ALLOW");
  assert.equal(assigned(toGpt), "Assigned to GPT.");
  // The way back is the other Transition's own policy: the executor of the card, not the author of the Request.
  const back = await use.executions.execute(id, { item: 1, to: "In Progress", actor: "GPT", artifact: fill("request-resume") }, "r2");
  assert.equal(back.decision, "ALLOW");
  assert.equal(assigned(back), "Assigned to Claude.");
  const { rows } = await pool.query("SELECT artifact->>'author' AS a, artifact->>'recipient' AS r FROM transition_executions WHERE artifact->>'modelId' = 'workflow-request'");
  assert.deepEqual(rows, [{ a: "claude", r: null }]);
}));

test("a move leaves a pointer for who acts next, after the move, once, and a failure to store it changes nothing", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, send } = await governed(pool);
  const toDo = (ref: number, k: string) => use.executions.execute(id, { item: ref, to: "In Progress", actor: "GPT", artifact: BLUEPRINT }, k);
  assert.equal((await pool.query("SELECT 1 FROM notifications")).rowCount, 0);
  assert.equal((await toDo(1, "n1")).decision, "ALLOW");
  assert.equal((await toDo(1, "n1")).decision, "ALLOW"); // the same key again
  const { rows } = await pool.query("SELECT event_type, item_kind, item_ref, from_actor, to_actor, read_at FROM notifications");
  assert.deepEqual(rows, [{ event_type: "transition", item_kind: "task", item_ref: 1, from_actor: "gpt", to_actor: "claude", read_at: null }]);
  // The actor that moves is not told about its own move, and a refused move writes nothing.
  assert.equal((await send(2, "Done", "n2")).decision, "DENY");
  assert.equal((await pool.query("SELECT 1 FROM notifications")).rowCount, 1);
  // The pointer is read by the actor it is for only.
  const pending = await use.notifications.pending(id, "claude");
  assert.deepEqual([pending.length, pending[0].itemRef, pending[0].projectId, await use.notifications.pending(id, "gpt")], [1, 1, id, []]);
  assert.deepEqual(await use.notifications.markRead(id, "gpt", [pending[0].id]), { read: 0 });
  assert.deepEqual(await use.notifications.markRead(id, "claude", [pending[0].id]), { read: 1 });
  assert.deepEqual(await use.notifications.markRead(id, "claude", [pending[0].id]), { read: 0 });
  assert.deepEqual(await use.notifications.pending(id, "claude"), []);
}));

test("a pointer and its read survive a restart of the server", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, source } = await governed(pool);
  assert.equal((await use.executions.execute(id, { item: 1, to: "In Progress", actor: "GPT", artifact: BLUEPRINT }, "r1")).decision, "ALLOW");
  // The process dies right after the move: a new one, on the same database, still owes the pointer once.
  const second = createUseCases(pool, source);
  const owed = await second.notifications.pending(id, "claude");
  assert.deepEqual(owed.map((n) => n.itemRef), [1]);
  assert.deepEqual(await second.notifications.markRead(id, "claude", [owed[0].id]), { read: 1 });
  // The reading is kept: nothing is owed again after another restart, and the same key does not write a second pointer.
  const third = createUseCases(pool, source);
  assert.deepEqual(await third.notifications.pending(id, "claude"), []);
  assert.equal((await third.executions.execute(id, { item: 1, to: "In Progress", actor: "GPT", artifact: BLUEPRINT }, "r1")).decision, "ALLOW");
  assert.equal((await pool.query("SELECT 1 FROM notifications")).rowCount, 1);
}));

test("the inbox failing never undoes the move", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, source, stateOf } = await governed(pool);
  const broken = createExecutions(pool, source, { ...use, notifications: { ...use.notifications, emit: async () => { throw new Error("inbox down"); } } });
  assert.equal((await broken.execute(id, { item: 1, to: "In Progress", actor: "GPT", artifact: BLUEPRINT }, "n3")).decision, "ALLOW");
  assert.equal(stateOf(1), "In Progress");
  assert.deepEqual((await pool.query("SELECT 1 FROM notifications")).rowCount, 0);
}));

/** The template maps every actor to one Connector account; the Connector assigns work per account, so a test that routes by actor gives each agent its own. */
async function ownAccounts(use: Awaited<ReturnType<typeof governed>>["use"], id: string, tables: Awaited<ReturnType<typeof governed>>["tables"]) {
  const { revision, actors, defaults, executionDefaults } = await use.actors.get(id);
  await use.actors.save(id, { actors: actors.map((a) => (a.id === "claude" || a.id === "gpt" ? { ...a, account: a.id } : a)), defaults, executionDefaults }, revision, "test");
  tables.users.push({ id: 8, username: "claude", project: tables.projects[0].id }, { id: 9, username: "gpt", project: tables.projects[0].id });
}

test("notifiers read only their own pointers over HTTP, with a credential that cannot call MCP, and MCP agents read and mark theirs", needsDatabase, () => withDatabase(async (pool, db) => {
  const { id, use, tables } = await governed(pool);
  await ownAccounts(use, id, tables);
  tables.tasks[0].assigned_to_extra_info = { username: "gpt" };
  await use.executions.execute(id, { item: 1, to: "In Progress", actor: "GPT", artifact: BLUEPRINT }, "h1");
  // Held by nobody of the two from here on, so that only the pointer is listed.
  tables.tasks[0].assigned_to_extra_info = { username: "owner" };
  const claude = await use.agents.create({ name: "Claude" });
  const gpt = await use.agents.create({ name: "GPT" });
  const stranger = await use.agents.create({ name: "Stranger" });
  const [nClaude, nGpt, nStranger] = await Promise.all([claude, gpt, stranger].map((a) => use.agents.createNotifier(a.id)));
  const server = await startNomosHttpServer(parseNomosHttpConfig({ NOMOS_HTTP_PORT: "0", DATABASE_URL: db.url }), (caller) => createNomosServer([], use, caller), undefined, use);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = (path: string, token?: string, method = "GET") => fetch(`${base}${path}`, { method, headers: token ? { authorization: `Bearer ${token}` } : {} });
  try {
    assert.equal((await call("/notifications/health")).status, 401);
    assert.equal((await call("/notifications/health", nClaude.token)).status, 200);
    const mine = await (await call(`/notifications?project_id=${id}`, nClaude.token)).json();
    assert.deepEqual(mine.map((n: { itemRef: number; toActor: string; fromActor: string }) => [n.itemRef, n.toActor, n.fromActor]), [[1, "claude", "gpt"]]);
    assert.deepEqual(await (await call(`/notifications?project_id=${id}`, nGpt.token)).json(), []);
    // Credentials: an MCP token is not a notifier and a notifier is not an MCP token.
    assert.equal((await call(`/notifications?project_id=${id}`, claude.token)).status, 401);
    assert.equal((await fetch(`${base}/mcp`, { method: "POST", headers: { authorization: `Bearer ${nClaude.token}`, "content-type": "application/json", accept: "application/json, text/event-stream" }, body: "{}" })).status, 401);
    // An agent that is not in the project gets nothing, and the request has to say which project.
    assert.equal((await call(`/notifications?project_id=${id}`, nStranger.token)).status, 422);
    assert.equal((await call("/notifications", nClaude.token)).status, 400);
    for (const method of ["POST", "PUT", "DELETE"]) assert.equal((await call(`/notifications?project_id=${id}`, nClaude.token, method)).status, 405);
    // Reading over HTTP marks nothing; the digest is all that is stored.
    assert.equal((await use.notifications.pending(id, "claude")).length, 1);
    const stored = (await pool.query("SELECT notifier_tokens::text AS row FROM notifier_tokens")).rows.map((r) => r.row).join();
    assert.ok(!stored.includes(nClaude.token));
    // MCP: the agent lists and reads its own.
    const asClaude = await mcpCaller(use, "Claude");
    const listed = await asClaude("nomos_get_notifications", { project_id: id });
    assert.equal(listed.length, 1);
    assert.deepEqual(await (await mcpCaller(use, "GPT"))("nomos_read_notifications", { project_id: id, ids: [listed[0].id] }), { read: 0 });
    assert.deepEqual(await asClaude("nomos_read_notifications", { project_id: id, ids: [listed[0].id] }), { read: 1 });
    assert.deepEqual(await (await call(`/notifications?project_id=${id}`, nClaude.token)).json(), []);
    // Revoking the notifier, or the agent, stops it at once.
    await use.agents.revokeNotifier(claude.id);
    assert.equal((await call("/notifications/health", nClaude.token)).status, 401);
    await use.agents.revoke(gpt.id);
    assert.equal((await call("/notifications/health", nGpt.token)).status, 401);
  } finally {
    server.close(); server.closeAllConnections();
  }
}));

test("pending is FIFO, a partial read keeps the rest, a pointer is only the owner's in its own project, and the table has no key but the pointer id", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use } = await governed(pool);
  for (const ref of [3, 1, 2]) await use.notifications.emit(pool, id, { itemKind: "task", itemRef: ref, fromActor: "gpt", toActor: "claude" });
  const all = await use.notifications.pending(id, "claude");
  assert.deepEqual(all.map((n) => n.itemRef), [3, 1, 2]); // oldest first, by pointer id
  assert.deepEqual(await use.notifications.pending(id, "gpt"), []);
  assert.deepEqual(await use.notifications.pending("00000000-0000-7000-8000-000000000000", "claude"), []);
  // Reading one leaves the others pending, in order; an unknown id and a wrong project read nothing.
  assert.deepEqual(await use.notifications.markRead(id, "claude", [all[1].id, "not-a-pointer"]), { read: 1 });
  assert.deepEqual(await use.notifications.markRead("00000000-0000-7000-8000-000000000000", "claude", [all[0].id]), { read: 0 });
  assert.deepEqual((await use.notifications.pending(id, "claude")).map((n) => n.itemRef), [3, 2]);
  // Only the primary key is unique: one move may owe the same item twice and each pointer is read on its own.
  const { rows } = await pool.query("SELECT indexdef FROM pg_indexes WHERE tablename = 'notifications' AND indexdef LIKE '%UNIQUE%'");
  assert.equal(rows.length, 1);
  assert.match(rows[0].indexdef, /\(id\)/);
}));

test("the work assigned to an actor is found again from the Connector even when its pointer was read", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, tables, status, move } = await governed(pool);
  await ownAccounts(use, id, tables);
  tables.tasks[0].assigned_to_extra_info = { username: "claude" };
  assert.equal((await move(1, "in progress")).decision, "ALLOW");
  const claude = (await use.actors.get(id)).actors.find((a) => a.name === "Claude")!;
  tables.tasks[0].assigned_to_extra_info = { username: claude.account };
  const owed = await use.executions.assigned(id, claude.id);
  assert.deepEqual(owed.map((n) => [n.itemRef, n.eventType, n.toActor]), [[1, "assigned", claude.id]]);
  // The Task in To Do, and a Task of another actor, are not owed to Claude.
  assert.deepEqual((await use.executions.assigned(id, "owner")).map((n) => n.itemRef), []);
  // Reading every pointer of the inbox changes nothing: the Connector is the source.
  const pointers = await use.notifications.pending(id, claude.id);
  await use.notifications.markRead(id, claude.id, pointers.map((n) => n.id));
  assert.deepEqual((await use.executions.assigned(id, claude.id)).map((n) => n.itemRef), [1]);
  void status;
}));

/** What a Task card says: its sections and, for a card of the new contract, its Execution Type. */
const card = (type?: string) => ["Purpose", "Context", "What to do", "Deliverables", "Acceptance / Evidence", "TDD Strategy", "Do not", "Dependencies", "Documentation", "Execution Notes"].map((s) => `**${s}**\nx`).join("\n\n").replace(/^/, type ? `**Execution Type**\n${type}\n\n` : "");

test("the project default actor of a Task follows the Execution Type of its card, and a card without one follows the Task default", needsDatabase, async () => {
  /** Who #1 is handed to when it starts, after the project was set up by `setup`. */
  const startedBy = async (description: string | undefined, setup: (use: Awaited<ReturnType<typeof governed>>["use"], id: string) => Promise<void> = async () => {}) => {
    let got: string[] = [];
    await withDatabase(async (pool) => {
    const { id, use, tables } = await governed(pool);
    await ownAccounts(use, id, tables);
    await setup(use, id);
    tables.tasks[0].assigned_to_extra_info = { username: "gpt" };
    tables.tasks[0].description = description;
    await use.executions.execute(id, { item: 1, to: "In Progress", actor: "GPT", artifact: BLUEPRINT }, "start");
    got = [tables.users.find((u) => u.id === Number(tables.tasks[0].assigned_to))?.username as string];
    });
    return got;
  };
  const expected = { Implementation: "claude", Investigation: "gpt", Documentation: "gpt", Operation: "gpt" };
  for (const type of ExecutionType.options) assert.deepEqual(await startedBy(card(type)), [expected[type]], type);
  const change = (patch: object, defaults?: object) => async (use: Awaited<ReturnType<typeof governed>>["use"], id: string) => {
    const now = await use.actors.get(id);
    await use.actors.save(id, { ...now, defaults: { ...now.defaults, ...defaults }, executionDefaults: { ...now.executionDefaults, ...patch } }, now.revision, "test");
  };
  assert.deepEqual(await startedBy(card("Operation"), change({ Operation: "claude" })), ["claude"], "a changed mapping is honoured");
  assert.deepEqual(await startedBy(card(), change({}, { task: "gpt" })), ["gpt"], "an old card takes the Task default");
  assert.deepEqual(await startedBy(card("Implementation"), change({}, { task: "gpt" })), ["claude"], "the type wins over the Task default");
  assert.deepEqual(await startedBy(card("Implementation"), change({ Implementation: null }, { task: "gpt" })), ["gpt"], "a type with nobody takes the Task default");
});

test("transition matrix: from every State of a Task the engine offers exactly the drawn moves and writes none of the others", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, state, status, tables, send } = await governed(pool);
  const states = DEFAULT_WORKFLOW.states.filter((s) => s.itemType === "task");
  let key = 0;
  for (const from of states) {
    tables.tasks[0].status = status(from.name);
    const drawn = states.filter((to) => DEFAULT_WORKFLOW.transitions.some((t) => t.from === from.id && t.to === to.id)).map((s) => s.name);
    const offered = (await use.executions.transitions(id, { item: 1, actor: "Claude" })).transitions.map((t) => t.to);
    assert.deepEqual(offered.sort(), [...drawn].sort(), from.name);
    for (const to of states.filter((s) => !drawn.includes(s.name))) assert.equal((await send(1, to.name, `matrix-${key++}`)).decision, "DENY", `${from.name} → ${to.name}`);
  }
  assert.equal(state.writes, 0);
}));

test("a status moved by hand gets the assignee of its Transition once; echoes and final States are left alone", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, state, tables, status, patches, move } = await governed(pool);
  await ownAccounts(use, id, tables);
  const connectorProject = String(tables.projects[0].id);
  const userId = (name: string) => tables.users.find((u) => u.username === name)!.id;
  const moved = (from: string, to: string, at = new Date()) => use.executions.statusMoved(connectorProject, { entity: "task", ref: 1, from, to, at: at.toISOString() });
  const put = (name: string, username: string) => { tables.tasks[0].status = status(name); tables.tasks[0].assigned_to_extra_info = { username }; };
  const journal = async () => (await use.audit.list(id, { type: "transition" })).items.filter((e) => e.actor === "NOMOS");

  // The echo of a governed move, even with the assignee changed since, writes nothing.
  tables.tasks[0].assigned_to_extra_info = { username: "claude" };
  assert.equal((await move(1, "In Progress")).decision, "ALLOW");
  tables.tasks[0].assigned_to_extra_info = { username: "owner" };
  await moved("To Do", "In Progress");
  assert.equal(state.writes, 1);

  // By hand, Human Decision -> Validation with the person still on it.
  put("Validation", "owner");
  await moved("Human Decision", "Validation");
  assert.equal(state.writes, 2);
  const repair = patches.at(-1)!;
  assert.equal(repair.status, status("Validation"));
  assert.equal(repair.comment, undefined);
  assert.ok([userId("claude"), userId("gpt")].includes(repair.assigned_to as number));
  assert.equal((await journal())[0].result, "allow");

  // Already right: nothing. A final State keeps who it has. A stale event changes nothing.
  put("Validation", repair.assigned_to === userId("gpt") ? "gpt" : "claude");
  await moved("Human Decision", "Validation");
  put("Done", "owner");
  await moved("Validation", "Done");
  await moved("Human Decision", "Validation");
  assert.deepEqual([state.writes, (await journal()).length], [2, 1]);

  // No such Transition: reported, not written.
  put("In Progress", "owner");
  await moved("Done", "In Progress");
  assert.deepEqual([state.writes, (await journal())[0].result], [2, "deny"]);
}));

test("the webhook reconciles a manual move once, whatever the number of deliveries", needsDatabase, () => withDatabase(async (pool) => {
  const { use, state, tables, status, patches } = await governed(pool);
  const dir = await mkdtemp(path.join(tmpdir(), "nomos-webhook-"));
  const server = await startNomosHttpServer(parseNomosHttpConfig({ NOMOS_HTTP_PORT: "0", NOMOS_WEBHOOK_DIR: dir }), () => createNomosServer(), undefined, use);
  try {
    tables.tasks[0].status = status("Validation");
    const body = JSON.parse(await readFile(path.resolve(import.meta.dirname, "fixtures/taiga-webhook/task-status.json"), "utf8"));
    body.date = new Date().toISOString();
    body.data = { ...body.data, ref: 1, project: { id: tables.projects[0].id }, status: { name: "Validation" } };
    body.change.diff = { status: { from: "Human Decision", to: "Validation" } };
    const post = () => fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/taiga-webhook`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.status);
    // The default actor of a Task here is nobody until the project names one.
    const { revision, actors, defaults, executionDefaults } = await use.actors.get((await use.projects.list())[0].id);
    await use.actors.save((await use.projects.list())[0].id, { actors: actors.map((a) => (a.id === "claude" ? { ...a, account: "claude" } : a)), defaults: { ...defaults, task: "claude" }, executionDefaults }, revision, "test");
    tables.users.push({ id: 8, username: "claude", project: tables.projects[0].id });
    assert.deepEqual([await post(), await post()], [204, 204]);
    for (let i = 0; i < 100 && state.writes === 0; i++) await new Promise((r) => setTimeout(r, 50));
    await new Promise((r) => setTimeout(r, 300));
    assert.deepEqual([state.writes, patches[0]?.assigned_to], [1, 8]);
  } finally {
    server.close();
    await rm(dir, { recursive: true });
  }
}));

test("a success proved later, by the next move or by a person, leaves exactly one pointer", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, source, stateOf } = await governed(pool);
  const count = async () => (await pool.query("SELECT 1 FROM notifications")).rowCount;
  const broken = createExecutions(pool, source, { ...use, notifications: { ...use.notifications, emit: async () => { throw new Error("inbox down"); } } });
  const move = () => use.executions.execute(id, { item: 1, to: "In Progress", actor: "GPT", artifact: BLUEPRINT }, "p1");
  await broken.execute(id, { item: 1, to: "In Progress", actor: "GPT", artifact: BLUEPRINT }, "p1");
  assert.deepEqual([stateOf(1), await count()], ["In Progress", 0]);
  await move();
  await move();
  assert.equal(await count(), 1);
  assert.equal("handoff" in (await move()), false);
}));

test("someone else moving the Task to the same status is not credited to an unproven write", needsDatabase, () => withDatabase(async (pool) => {
  const { use, state, tables, status, open } = await governed(pool);
  state.move = async () => { throw new Error("connection lost"); };
  const lost = await use.executions.execute((await pool.query("SELECT id FROM projects")).rows[0].id, { item: 1, to: "In Progress", actor: "GPT", artifact: BLUEPRINT }, "lost");
  assert.equal(lost.decision, "UNCERTAIN");
  tables.tasks[0].status = status("In Progress");
  await use.executions.execute((await pool.query("SELECT id FROM projects")).rows[0].id, { item: 2, to: "Done", actor: "GPT" }, "other");
  assert.deepEqual(await open(), ["UNCERTAIN"]);
  assert.equal((await pool.query("SELECT 1 FROM notifications")).rowCount, 0);
}));

test("a settled key answers without the Connector, refuses another move, and nothing is written after the deadline", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, source, state } = await governed(pool);
  const request = { item: 1, to: "In Progress", actor: "GPT", artifact: BLUEPRINT };
  let clock = 0;
  const late = createExecutions(pool, source, use, 5000, 500, () => (clock += 1000));
  assert.equal((await late.execute(id, request, "d1")).decision, "DENY");
  assert.equal(state.writes, 0);
  const first = await use.executions.execute(id, request, "d1");
  assert.equal(first.decision, "ALLOW");
  const offline = createExecutions(pool, { ...source, liveTasks: async () => { throw new Error("offline"); }, liveStories: async () => { throw new Error("offline"); } }, use);
  assert.deepEqual(await offline.execute(id, request, "d1"), JSON.parse(JSON.stringify(first)));
  await assert.rejects(offline.execute(id, { ...request, item: 2 }, "d1"), /another move/);
  await assert.rejects(offline.execute(id, { ...request, to: "Done" }, "d1"), /another move/);
  assert.equal(state.writes, 1);
}));

test("a deleted Story column refuses the Story promotion: nothing is written in the Connector or the journal", needsDatabase, () => withDatabase(async (pool) => {
  const { state, tables, patches, moveStory, storyIs } = await withStory(pool);
  const columns = tables["userstory-statuses"];
  columns.find((s) => s.name === "Ready")!.name = "Waiting"; // only the name differs: no block
  const at = columns.findIndex((s) => s.name === "In Progress");
  const [gone] = columns.splice(at, 1);
  const refused = await moveStory("In Progress", "g1");
  assert.equal(refused.decision, "DENY");
  assert.match(refused.reason, /column linked to In Progress no longer exists/);
  assert.deepEqual([state.writes, patches.length, storyIs()], [0, 0, "Waiting"]);
  assert.equal((await pool.query("SELECT 1 FROM transition_executions WHERE status <> 'FAILED'")).rowCount, 0);
  columns.splice(at, 0, gone);
  assert.equal((await moveStory("In Progress", "g2")).decision, "ALLOW");
  assert.equal(storyIs(), "In Progress");
}));

test("the owner is the one the Connector shows at the move, not the one an earlier preview read", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, state, tables, stateOf } = await governed(pool);
  await ownAccounts(use, id, tables);
  const request = { item: 1, to: "In Progress", actor: "GPT", artifact: BLUEPRINT };
  const held = (username: string | null) => { tables.tasks[0].assigned_to_extra_info = username === null ? null : { username }; };
  held("gpt");
  assert.equal((await use.executions.transitions(id, { item: 1, actor: "GPT" })).transitions.find((t) => t.to === "In Progress")?.decision, "ALLOW");
  for (const [n, owner] of ["claude", null].entries()) {
    held(owner);
    assert.equal((await use.executions.execute(id, request, `late-${n}`)).decision, "DENY", String(owner));
  }
  assert.deepEqual([state.writes, stateOf(1)], [0, "To Do"]);
  held("gpt");
  assert.equal((await use.executions.execute(id, request, "now")).decision, "ALLOW");
}));

test("automatic promotion follows the active workflow version: without Tasks Closed nothing is promoted, and the version that has it pays once", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, state, moveStory, storyIs, finish, move } = await withStory(pool);
  const { document } = await use.workflows.get(id);
  const activate = async (transitions: typeof document.transitions, key: string) => {
    const draft = await use.workflows.createDraft(id, { ...document, transitions }, 1, "test");
    await use.activations.activate(id, draft.number, draft.revision, key, "test");
  };
  await activate(document.transitions.map((t) => ({ ...t, guards: t.guards.filter((g) => g.pill !== "tasks-closed") })), "without");
  await moveStory("In Progress", "s1");
  await finish(1);
  await finish(2);
  assert.equal(storyIs(), "In Progress");

  await activate(document.transitions, "with");
  const writes = state.writes;
  assert.equal((await move(3, "In Progress")).decision, "ALLOW");
  assert.deepEqual([storyIs(), state.writes], ["Validation", writes + 2]);
  assert.equal((await move(3, "Cancelled")).decision, "ALLOW");
  assert.equal(state.writes, writes + 3);
}));

test("the key answers only for its intent: actor, item and destination, even while the Connector is offline", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, source, state } = await governed(pool);
  const request = { item: 1, to: "In Progress", actor: "GPT", artifact: BLUEPRINT };
  const first = await use.executions.execute(id, request, "i1");
  let calls = 0;
  const count = () => { calls++; throw new Error("offline"); };
  const offline = createExecutions(pool, { ...source, liveTasks: async () => count(), liveStories: async () => count(), moveTask: async () => count(), moveStory: async () => count() }, use);
  assert.deepEqual(await offline.execute(id, request, "i1"), JSON.parse(JSON.stringify(first)));
  assert.deepEqual(await offline.execute(id, { ...request, actor: "gpt", to: "in progress" }, "i1"), JSON.parse(JSON.stringify(first)));
  for (const changed of [{ actor: "Claude" }, { item: 2 }, { to: "Cancelled" }, { type: "story" as const }]) await assert.rejects(offline.execute(id, { ...request, ...changed }, "i1"), { code: "idempotency-conflict" });
  assert.deepEqual([calls, state.writes], [0, 1]);
}));

test("a request already past its deadline writes nothing and journals nothing, so the key stays free", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, source, state, open } = await governed(pool);
  const request = { item: 1, to: "In Progress", actor: "GPT", artifact: BLUEPRINT };
  let clock = 0;
  const late = createExecutions(pool, source, use, 5000, 500, () => (clock += 1000));
  assert.equal((await late.execute(id, request, "e1")).decision, "DENY");
  assert.deepEqual([state.writes, await open()], [0, []]);
  assert.equal((await use.executions.execute(id, request, "e1")).decision, "ALLOW");
  assert.deepEqual([state.writes, await open()], [1, ["SUCCEEDED"]]);
}));

test("a write that started and got no answer in time is UNCERTAIN, is never repeated, and a late finish cannot rewrite it", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, source, state, stateOf, open } = await governed(pool);
  const request = { item: 1, to: "In Progress", actor: "GPT", artifact: BLUEPRINT };
  let release!: () => void, sent = 0;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const slow = createExecutions(pool, { ...source, moveTask: async (...args) => { sent++; await gate; return source.moveTask(...args); } }, use, 1);
  const lost = await slow.execute(id, request, "u1");
  assert.equal(lost.decision, "UNCERTAIN");
  assert.deepEqual([sent, state.writes, await open()], [1, 0, ["UNCERTAIN"]]);
  // Same key and a new key are refused a second write while the first is unknown.
  assert.equal((await slow.execute(id, request, "u1")).decision, "UNCERTAIN");
  assert.equal((await use.executions.execute(id, request, "u2")).decision, "DENY");
  assert.deepEqual([sent, state.writes], [1, 0]);
  // The late write finishes after NOMOS gave up: the journal is not rewritten by it.
  release();
  await gate;
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(await open(), ["UNCERTAIN"]);
  // The Connector shows the move later: the next read proves it without writing again.
  assert.equal(stateOf(1), "In Progress");
  await use.executions.execute(id, { item: 2, to: "Cancelled", actor: "Claude" }, "u3");
  assert.deepEqual([await open(), state.writes], [["SUCCEEDED", "SUCCEEDED"], 2]);
}));

test("two requests with the same key at once make one write", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, state } = await governed(pool);
  const request = { item: 1, to: "In Progress", actor: "GPT", artifact: BLUEPRINT };
  const results = await Promise.allSettled([use.executions.execute(id, request, "c1"), use.executions.execute(id, request, "c1")]);
  const settled = results.filter((r) => r.status === "fulfilled");
  assert.ok(settled.length >= 1);
  for (const r of results) if (r.status === "rejected") assert.match((r.reason as { code: string }).code, /busy/);
  assert.equal(state.writes, 1);
  assert.equal((await use.executions.execute(id, request, "c1")).decision, "ALLOW");
  assert.equal(state.writes, 1);
}));

/** Pointer rows as SQL shows them: the proof is in the table, not in the answer. */
const pointers = async (pool: pg.Pool) => (await pool.query("SELECT item_kind, item_ref, from_actor, to_actor, read_at IS NOT NULL AS read FROM notifications ORDER BY id")).rows;

test("a crash at the transaction boundary leaves no pointer and no SUCCEEDED row; the next server settles it with exactly one pointer, read across instances", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, source, stateOf, open } = await governed(pool);
  const request = { item: 1, to: "In Progress", actor: "GPT", artifact: BLUEPRINT };
  // The pointer is written, then the process dies before COMMIT: the whole settlement rolls back.
  const dying = createExecutions(pool, source, { ...use, notifications: { ...use.notifications, emit: async (db, ...rest) => { await use.notifications.emit(db, ...rest); throw new Error("killed before commit"); } } });
  await dying.execute(id, request, "k1");
  assert.deepEqual([stateOf(1), await pointers(pool), (await open()).includes("SUCCEEDED")], ["In Progress", [], false]);
  // A new server, same database: the Connector proves the write, and one pointer is committed.
  const second = createUseCases(pool, source);
  assert.equal((await second.executions.execute(id, request, "k1")).decision, "ALLOW");
  assert.deepEqual(await pointers(pool), [{ item_kind: "task", item_ref: 1, from_actor: "gpt", to_actor: "claude", read: false }]);
  assert.deepEqual(await open(), ["SUCCEEDED"]);
  // Killed after the commit and before the wake: two other servers each see the same single pointer; reading on one is seen by the other.
  const [a, b] = [createUseCases(pool, source), createUseCases(pool, source)];
  const [seenA, seenB] = [await a.notifications.pending(id, "claude"), await b.notifications.pending(id, "claude")];
  assert.deepEqual([seenA.map((n) => n.id), seenB.map((n) => n.id)], [seenB.map((n) => n.id), seenA.map((n) => n.id)]);
  assert.equal(seenA.length, 1);
  assert.deepEqual(await a.notifications.markRead(id, "claude", [seenA[0].id]), { read: 1 });
  assert.deepEqual([await b.notifications.pending(id, "claude"), await b.notifications.markRead(id, "claude", [seenA[0].id])], [[], { read: 0 }]);
  assert.deepEqual((await pointers(pool)).map((p) => p.read), [true]);
}));

test("a write whose answer was lost is UNCERTAIN with no pointer; the Connector proving it later gives one, and retries add none", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, source, real, state, stateOf, open } = await governed(pool);
  const hurried = createExecutions(pool, source, use, 50);
  const request = { item: 1, to: "In Progress", actor: "GPT", artifact: BLUEPRINT };
  state.move = async (...args) => { await real.moveTask(...args); return new Promise(() => {}); };
  assert.equal((await hurried.execute(id, request, "u1")).decision, "UNCERTAIN");
  assert.deepEqual([stateOf(1), await open(), await pointers(pool)], ["In Progress", ["UNCERTAIN"], []]);
  state.move = real.moveTask;
  for (let i = 0; i < 3; i++) assert.equal((await use.executions.execute(id, request, "u1")).decision, "ALLOW");
  assert.deepEqual(await open(), ["SUCCEEDED"]);
  assert.equal((await pointers(pool)).length, 1);
  assert.equal(state.writes, 1);
}));

test("an uncertain write the Connector does not show stays UNCERTAIN with no pointer, however often it is retried", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, state, open } = await governed(pool);
  state.move = async () => { throw new Error("connection lost"); };
  const request = { item: 1, to: "In Progress", actor: "GPT", artifact: BLUEPRINT };
  assert.equal((await use.executions.execute(id, request, "x1")).decision, "UNCERTAIN");
  for (let i = 0; i < 2; i++) await use.executions.execute(id, { item: 2, to: "In Progress", actor: "GPT", artifact: BLUEPRINT }, `x-other${i}`);
  assert.deepEqual([await open(), await pointers(pool)], [["UNCERTAIN"], []]);
}));

test("a person settling an uncertain move as succeeded leaves one pointer; as failed, none; settling again adds none", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, real, state, open, tables } = await governed(pool);
  tables.tasks[2].assigned_to_extra_info = { username: "owner" };
  const lose = async (item: number, to: string, key: string, artifact?: ArtifactInput) => {
    state.move = async () => { throw new Error("connection lost"); };
    assert.equal((await use.executions.execute(id, { item, to, actor: "GPT", artifact }, key)).decision, "UNCERTAIN");
    state.move = real.moveTask;
    return (await use.audit.list(id, { result: "uncertain" })).items.find((e) => e.summary.includes(`#${item}:`) && !e.resolution)!;
  };
  const resolve = (event: { id: string }, outcome: "succeeded" | "failed", key: string) => use.executions.resolve(id, event.id, { outcome, note: "Looked in Taiga" }, key);
  // Succeeded: one pointer; the same key and a new key add none.
  const first = await lose(1, "In Progress", "h1", BLUEPRINT);
  assert.equal((await pointers(pool)).length, 0);
  await resolve(first, "succeeded", "s1");
  await resolve(first, "succeeded", "s1");
  await assert.rejects(resolve(first, "succeeded", "s2"), { code: "already-settled" });
  assert.deepEqual(await pointers(pool), [{ item_kind: "task", item_ref: 1, from_actor: "gpt", to_actor: "claude", read: false }]);
  // Failed: no pointer.
  const second = await lose(3, "Cancelled", "h3");
  await resolve(second, "failed", "f3");
  assert.equal((await pointers(pool)).length, 1);
  assert.deepEqual((await open()).sort(), ["FAILED", "SUCCEEDED"]);
}));

test("the automatic Story promotion leaves its own single story pointer, and a retry of the trigger adds none", needsDatabase, () => withDatabase(async (pool) => {
  const { storyIs, moveStory, finish, move, open } = await withStory(pool);
  await moveStory("In Progress", "s1");
  await finish(1);
  await move(2, "In Progress"); await move(2, "Validation");
  const before = (await pointers(pool)).filter((p) => p.item_kind === "story").length;
  assert.equal((await move(2, "Done", "last")).decision, "ALLOW");
  assert.equal(storyIs(), "Validation");
  assert.equal((await move(2, "Done", "last")).decision, "ALLOW");
  const stories = (await pointers(pool)).filter((p) => p.item_kind === "story");
  assert.deepEqual([stories.length - before, stories.at(-1)!.item_ref], [1, 5]);
  assert.equal((await pool.query("SELECT 1 FROM notifications WHERE item_kind = 'story' AND item_ref = 5 AND to_actor = from_actor")).rowCount, 0);
  assert.ok((await open()).every((s) => s === "SUCCEEDED"));
}));

/** A Story in progress, held by Claude, in a workflow where GPT moves it when its last Task closes. */
async function withMover(pool: pg.Pool) {
  const world = await withStory(pool);
  const { id, use, tables, moveStory, move, send, finish } = world;
  await ownAccounts(use, id, tables);
  const draft = await use.workflows.createDraft(id, (await use.workflows.get(id)).document, null, "test");
  const transitions = draft.document.transitions.map((t) => ({ ...t, guards: t.guards.map((g) => (g.pill === "tasks-closed" ? { ...g, params: { mover: "gpt" } } : g)) }));
  const saved = await use.workflows.saveDraft(id, draft.number, { ...draft.document, transitions }, draft.revision, "test");
  await use.activations.activate(id, draft.number, saved.revision, "mover", "test");
  for (const item of [...tables.tasks, tables.userstories[0]]) item.assigned_to_extra_info = { username: "claude" };
  await moveStory("In Progress", "s1");
  await finish(1);
  assert.equal((await move(2, "In Progress")).decision, "ALLOW");
  assert.equal((await move(2, "Validation")).decision, "ALLOW");
  const story = () => tables.userstories[0];
  /** Closes the second and last Task of the Story. */
  const close = () => send(2, "Done", "last", fill("validation-approval"));
  /** Any other move of the project makes NOMOS look again at what it owes. */
  const another = async () => assert.equal((await move(3, "In Progress")).decision, "ALLOW");
  tables.tasks[2].assigned_to_extra_info = { username: "claude" };
  const journal = async () => (await pool.query("SELECT actor, result, steps->-1->>'detail' AS what FROM audit_events WHERE summary = 'Story #5: waits for its mover' ORDER BY id")).rows;
  return { ...world, story, close, another, journal };
}
const GPT_ACCOUNT = 9;

test("19-20/12: given a mover, when the last Task closes, then NOMOS gives that actor the Story and does not move it", needsDatabase, () => withDatabase(async (pool) => {
  const { state, story, close, storyIs, journal, moveStory } = await withMover(pool);
  const writes = state.writes;
  const last = await close();
  assert.deepEqual([last.decision, last.promotion], ["ALLOW", undefined]);
  assert.deepEqual([storyIs(), story().assigned_to, state.writes], ["In Progress", GPT_ACCOUNT, writes + 2]);
  assert.deepEqual(await journal(), [{ actor: "NOMOS", result: "allow", what: "Assigned to GPT." }]);

  story().assigned_to_extra_info = { username: "gpt" };
  const moved = await moveStory("Validation", "s2", fill("story-readiness"), "GPT");
  assert.deepEqual([moved.decision, storyIs()], ["ALLOW", "Validation"]);
}));

test("19-20/12: given the Story was handed over, when a person gives it to someone else, then NOMOS leaves their choice", needsDatabase, () => withDatabase(async (pool) => {
  const { state, story, close, another, journal } = await withMover(pool);
  await close();
  story().assigned_to_extra_info = { username: "owner" };
  const writes = state.writes;
  await another();
  assert.equal(state.writes, writes + 1);
  assert.equal((await journal()).length, 1);
}));

test("19-20/12: given the Connector refuses the assignment, then it is journalled and the next move tries again", needsDatabase, () => withDatabase(async (pool) => {
  const world = await withMover(pool);
  const { story, close, another, journal, storyIs } = world;
  const connector = world.taiga;
  connector.failOn = "/userstories";
  assert.equal((await close()).decision, "ALLOW");
  assert.deepEqual([storyIs(), story().assigned_to], ["In Progress", undefined]);
  assert.match((await journal())[0].what, /did not confirm the assignment to GPT/);
  assert.equal((await journal())[0].result, "deny");

  connector.failOn = "";
  await another();
  assert.deepEqual([storyIs(), story().assigned_to], ["In Progress", GPT_ACCOUNT]);
  assert.deepEqual((await journal()).map((e) => e.result), ["deny", "allow"]);
}));

test("19-20/12: given the mover left the project, then nothing is written and a person is told", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, state, story, close, journal, storyIs } = await withMover(pool);
  const { revision, actors, defaults, executionDefaults } = await use.actors.get(id);
  const without = (value: string | null) => (value === "gpt" ? null : value);
  await use.actors.save(id, {
    actors: actors.filter((a) => a.id !== "gpt"),
    defaults: { story: without(defaults.story), task: without(defaults.task), issue: without(defaults.issue), epic: without(defaults.epic) },
    executionDefaults: Object.fromEntries(Object.entries(executionDefaults).map(([k, v]) => [k, without(v)])) as typeof executionDefaults,
  }, revision, "test");
  const writes = state.writes;
  await close();
  assert.deepEqual([storyIs(), story().assigned_to, state.writes], ["In Progress", undefined, writes + 1]);
  assert.deepEqual((await journal()).map((e) => [e.result, e.what]), [["deny", "The actor chosen to move the Story is not in this project."]]);
}));

test("19-20/12: given the mover already holds the Story, then the Story is not written again", needsDatabase, () => withDatabase(async (pool) => {
  const { state, story, close, journal } = await withMover(pool);
  story().assigned_to_extra_info = { username: "gpt" };
  const writes = state.writes;
  await close();
  assert.equal(state.writes, writes + 1);
  assert.deepEqual((await journal()).map((e) => e.result), ["allow"]);
}));

test("19-20/12: given a new Task of the Story closes later, then the Story is handed over again", needsDatabase, () => withDatabase(async (pool) => {
  const { tables, story, close, move, journal, storyIs } = await withMover(pool);
  await close();
  tables.tasks.push({ id: 1004, ref: 4, version: 1, project: tables.projects[0].id, subject: "Late", status: tables["task-statuses"].find((x) => x.name === "To Do")!.id, assigned_to_extra_info: { username: "claude" }, user_story: 501 });
  story().assigned_to_extra_info = { username: "owner" };
  assert.equal((await move(4, "Cancelled")).decision, "ALLOW");
  assert.deepEqual([storyIs(), story().assigned_to], ["In Progress", GPT_ACCOUNT]);
  assert.deepEqual((await journal()).map((e) => e.result), ["allow", "allow"]);
}));

test("#164: To Do to In Progress asks for the pinned Blueprint, and only a valid one moves the Task and hands it to the configured actor", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, state, tables, patches, stateOf } = await governed(pool);
  await ownAccounts(use, id, tables);
  tables.tasks[0].assigned_to_extra_info = { username: "gpt" };
  tables.tasks[0].description = card("Implementation");
  const pinned = DEFAULT_WORKFLOW.artifacts.find((a) => a.id === "implementation-blueprint")!.version;
  const born = (await use.templates.library()).versions.find((v) => v.id === "implementation-blueprint" && v.version === pinned)!;
  await use.templates.publish({ id: born.id, type: "artifact", name: born.name, version: "9.0.0", text: "**Newer**\nSay it." });
  const start = (key: string, artifact?: ArtifactInput) => use.executions.execute(id, { item: 1, to: "In Progress", actor: "GPT", artifact }, key);

  for (const [key, artifact] of [["none", undefined], ["newer", { model: "claude-test", effort: "High", sections: { Newer: "n" } }]] as const) {
    assert.equal((await start(key, artifact)).decision, "DENY", key);
  }
  assert.deepEqual([state.writes, patches.length, stateOf(1)], [0, 0, "To Do"]);

  assert.equal((await start("valid", BLUEPRINT)).decision, "ALLOW");
  const claude = tables.users.find((u) => u.username === "claude")!.id;
  assert.deepEqual([state.writes, patches[0].assigned_to, stateOf(1)], [1, claude, "In Progress"]);
  assert.match(String(patches[0].comment), new RegExp(`Schema: ${born.name} ${born.version}\n`));
}));

/** The project of `withStory` with each agent on its own account and the active workflow rewritten: the effects of one Transition, as a version published earlier could hold them. */
async function rewired(pool: pg.Pool) {
  const world = await withStory(pool);
  const { id, use, tables } = world;
  await ownAccounts(use, id, tables);
  const stored = async () => (await pool.query("SELECT document FROM workflow_versions WHERE project_id = $1 AND status = 'active'", [id])).rows[0].document as typeof DEFAULT_WORKFLOW;
  const effects = async (type: "task" | "story", from: string, to: string, list: { pill: string; params: Record<string, string> }[]) => {
    const document = await stored();
    const stateId = (name: string) => document.states.find((s) => s.itemType === type && s.name === name)!.id;
    const transition = document.transitions.find((t) => t.from === stateId(from) && t.to === stateId(to))!;
    transition.effects = list.map((e, i) => ({ id: `rewired-${i}`, version: 1, ...e }));
    await pool.query("UPDATE workflow_versions SET document = $2 WHERE project_id = $1 AND status = 'active'", [id, JSON.stringify(document)]);
  };
  const put = (ref: number, username: string) => { tables.tasks[ref - 1].assigned_to_extra_info = { username }; };
  /** Who the Connector shows on the item after a move wrote it, else who it already had. */
  const holder = (row: Record<string, unknown>) => tables.users.find((u) => u.id === Number(row.assigned_to))?.username ?? (row.assigned_to_extra_info as { username: string }).username;
  return { ...world, effects, put, holder };
}

test("#187: a removed assignment effect left in an active version is denied before any write, on Tasks and Stories", needsDatabase, () => withDatabase(async (pool) => {
  const { effects, move, moveStory, state, patches, tables, stateOf, storyIs, holder, put } = await rewired(pool);
  put(3, "claude");
  tables.userstories[0].assigned_to_extra_info = { username: "claude" };
  for (const pill of ["assign-recipient", "assign-author"]) {
    await effects("task", "To Do", "Human Decision", [{ pill, params: {} }]);
    await effects("story", "Ready", "In Progress", [{ pill, params: {} }]);
    for (const refused of [await move(3, "Human Decision", `task-${pill}`), await moveStory("In Progress", `story-${pill}`)]) {
      assert.equal(refused.decision, "DENY");
      assert.match(refused.reason, new RegExp(`Unknown Effect ${pill} v1`));
    }
  }
  assert.deepEqual([state.writes, patches.length, stateOf(3), storyIs(), holder(tables.tasks[2]), holder(tables.userstories[0])], [0, 0, "To Do", "Ready", "claude", "claude"]);
  assert.equal((await pool.query("SELECT 1 FROM notifications")).rowCount, 0);
}));

test("#187: no effect keeps the assignee, an explicit or default actor is the Workflow's, and a replay writes and tells once", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, effects, put, holder, move, moveStory, state, patches, tables } = await rewired(pool);
  const pointers = async () => (await pool.query("SELECT item_kind, item_ref, to_actor FROM notifications ORDER BY item_kind, item_ref")).rows;
  put(3, "claude");

  // Story: no effect keeps whoever holds it.
  tables.userstories[0].assigned_to_extra_info = { username: "claude" };
  await effects("story", "Ready", "In Progress", []);
  const kept = await moveStory("In Progress", "s-keep");
  assert.deepEqual([kept.decision, kept.steps.some((s) => s.name === "Assign Actor"), "assigned_to" in patches.at(-1)!], ["ALLOW", false, false]);

  // Task: no effect keeps too.
  await effects("task", "To Do", "Cancelled", []);
  assert.equal((await move(3, "Cancelled")).decision, "ALLOW");
  assert.deepEqual(["assigned_to" in patches.at(-1)!, holder(tables.tasks[2])], [false, "claude"]);

  // Story: a named actor, then the default of the Story. A replay is one write and one pointer.
  await effects("story", "In Progress", "Human Decision", [{ pill: "assign-actor", params: { actor: "gpt" } }]);
  tables.userstories[0].assigned_to_extra_info = { username: "claude" };
  delete tables.userstories[0].assigned_to;
  const writes = state.writes;
  const artifact = fill("human-decision-request");
  const named = await moveStory("Human Decision", "s-named", artifact);
  assert.equal(named.decision, "ALLOW");
  assert.deepEqual(await moveStory("Human Decision", "s-named", artifact), named);
  assert.deepEqual([state.writes, holder(tables.userstories[0])], [writes + 1, "gpt"]);
  assert.deepEqual(await pointers(), [{ item_kind: "story", item_ref: 5, to_actor: "gpt" }]);

  // Task: the default actor follows the project; with nobody for it, the move is denied and nothing is written.
  await effects("task", "To Do", "Human Decision", [{ pill: "assign-actor", params: { actor: "default" } }]);
  const setDefaults = async (task: string | null) => {
    const now = await use.actors.get(id);
    await use.actors.save(id, { ...now, defaults: { ...now.defaults, task }, executionDefaults: Object.fromEntries(Object.keys(now.executionDefaults!).map((k) => [k, null])) }, now.revision, "test");
  };
  await setDefaults(null);
  tables.tasks[0].status = tables["task-statuses"].find((s) => s.name === "To Do")!.id;
  put(1, "claude");
  const before = state.writes;
  const nobody = await move(1, "Human Decision", "t-nobody");
  assert.equal(nobody.decision, "DENY");
  assert.match(nobody.reason, /no default actor for a task/);
  assert.equal(state.writes, before);
  await setDefaults("gpt");
  assert.equal((await move(1, "Human Decision", "t-default")).decision, "ALLOW");
  assert.equal(holder(tables.tasks[0]), "gpt");
}));

test("the workflow in force is edited in the same version: the next move obeys it and the journal says who changed what", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, stateOf, move } = await governed(pool);
  const before = await use.workflows.get(id, 1);
  const document = { ...before.document, transitions: before.document.transitions.filter((t) => t.id !== "to-do--in-progress") };
  // A plain draft save never reaches it: someone may have put in force the draft an autosave is still writing.
  await assert.rejects(use.workflows.saveDraft(id, 1, document, before.revision, "Ana"), { code: "version-immutable" });
  const saved = await use.workflows.saveInForce(id, 1, document, before.revision, "Ana");
  assert.deepEqual([saved.number, saved.release, saved.status, saved.activatedAt, saved.revision, saved.author], [1, before.release, "active", before.activatedAt, before.revision + 1, "Ana"]);
  assert.equal((await use.workflows.versions(id)).length, 1);
  const moved = await move(1, "in progress");
  assert.deepEqual([moved.decision, stateOf(1)], ["DENY", "To Do"]);
  assert.match(moved.reason, /no Transition/);
  const event = (await use.audit.list(id, { type: "configuration" })).items[0];
  assert.deepEqual([event.actor, event.summary, event.workflowVersion], ["Ana", `Workflow ${before.release} edited in force: To Do → In Progress`, 1]);
  assert.match(event.steps[0].detail, /removed/);
}));

test("an edit of the version in force that cannot be put in force, or that read an older revision, writes nothing", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, state } = await governed(pool);
  const before = await use.workflows.get(id, 1);
  const events = (await use.audit.list(id, {})).items;
  const [first, second, ...rest] = before.document.states;
  const save = (states: typeof before.document.states, revision = before.revision) => use.workflows.saveInForce(id, 1, { ...before.document, states }, revision, "Ana");
  await assert.rejects(save([first, { ...second, name: first.name }, ...rest]), { code: "workflow-invalid" });
  // The same rule as activation: NOMOS does not write the column in the Connector.
  await assert.rejects(save([{ ...first, name: "Backlog" }, second, ...rest]), { code: "connector-writes-unsupported" });
  await assert.rejects(save(before.document.states, before.revision + 1), { code: "revision-conflict" });
  assert.deepEqual(await use.workflows.get(id, 1), before);
  assert.deepEqual((await use.audit.list(id, {})).items, events);
  assert.equal(state.writes, 0);
}));

test("a move in progress finishes under one document: the version in force cannot be edited in the middle of it", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, state, real, move, stateOf } = await governed(pool);
  const before = await use.workflows.get(id, 1);
  const save = () => use.workflows.saveInForce(id, 1, { ...before.document, settings: { ...before.document.settings, maxActiveTasks: 2 } }, before.revision, "Ana");
  const writing = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  state.move = async (...args) => { writing.resolve(); await release.promise; return real.moveTask(...args); };
  const moving = move(1, "in progress");
  await writing.promise;
  await assert.rejects(save(), { code: "busy" });
  release.resolve();
  assert.deepEqual([(await moving).decision, stateOf(1)], ["ALLOW", "In Progress"]);
  assert.equal((await save()).revision, before.revision + 1);
}));

test("in the version in force an effect can gain or lose an actor, never one that left the project", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use } = await governed(pool);
  const before = await use.workflows.get(id, 1);
  const actor = (await use.actors.get(id)).actors.find((a) => a.name === "Claude")!.id;
  const to = (value: string | null) => ({ ...before.document, transitions: before.document.transitions.map((t) => (t.id !== "to-do--in-progress" ? t : { ...t, effects: value === null ? [] : [{ ...t.effects[0], params: { actor: value } }] })) });
  await assert.rejects(use.workflows.saveInForce(id, 1, to("nobody"), before.revision, "Ana"), { code: "workflow-invalid" });
  const added = await use.workflows.saveInForce(id, 1, to(actor), before.revision, "Ana");
  assert.equal((await use.workflows.saveInForce(id, 1, to(null), added.revision, "Ana")).revision, before.revision + 2);
}));

test("of two saves of the version in force from one revision only one wins, and a version that left force refuses", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use } = await governed(pool);
  const before = await use.workflows.get(id, 1);
  const save = (maxActiveTasks: number, revision = before.revision) => use.workflows.saveInForce(id, 1, { ...before.document, settings: { ...before.document.settings, maxActiveTasks } }, revision, "Ana");
  const both = await Promise.allSettled([save(2), save(3)]);
  assert.equal(both.filter((r) => r.status === "fulfilled").length, 1);
  assert.match(String((both.find((r) => r.status === "rejected") as PromiseRejectedResult).reason.code), /^(busy|revision-conflict)$/);
  assert.equal((await use.audit.list(id, { type: "configuration" })).items.filter((e) => e.summary.includes("edited in force")).length, 1);
  const draft = await use.workflows.createDraft(id, before.document, 1, "Ana");
  await use.activations.activate(id, draft.number, draft.revision, "v2", "test");
  await assert.rejects(save(4, before.revision + 1), { code: "version-not-in-force" });
}));

test("an edit of the version in force through the HTTP route is signed by the person of the directory, never by the browser", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use } = await governed(pool);
  const http = await startNomosHttpServer(parseNomosHttpConfig({ NOMOS_HTTP_PORT: "0" }), () => createNomosServer(), undefined, use);
  const origin = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  const before = await use.workflows.get(id, 1);
  const put = async (maxActiveTasks: number, revision: number) => {
    const body = { ...before.document, settings: { ...before.document.settings, maxActiveTasks }, actor: "Claude" };
    const r = await fetch(`${origin}/api/v1/projects/${id}/workflow-versions/1/in-force`, { method: "PUT", headers: { origin, "content-type": "application/json", "if-match": `"${revision}"`, "x-actor": "Claude" }, body: JSON.stringify(body) });
    return { status: r.status, body: await r.json() };
  };
  const state = async () => ({ version: await use.workflows.get(id, 1), events: (await use.audit.list(id, { type: "configuration" })).items.filter((e) => e.summary.includes("edited in force")) });
  const saveActors = async (change: (a: Awaited<ReturnType<typeof use.actors.get>>["actors"]) => Awaited<ReturnType<typeof use.actors.get>>["actors"]) => {
    const { revision, actors, defaults } = await use.actors.get(id);
    await use.actors.save(id, { actors: change(actors), defaults }, revision, "test");
  };
  try {
    const saved = await put(2, before.revision);
    assert.deepEqual([saved.status, saved.body.number, saved.body.release, saved.body.status, saved.body.revision, saved.body.author], [200, 1, before.release, "active", before.revision + 1, "Product Owner"]);
    assert.deepEqual((await state()).events.map((e) => e.actor), ["Product Owner"]);

    const quiet = await state();
    const original = (await use.actors.get(id)).actors;
    await saveActors((a) => a.map((x) => (x.kind === "person" ? { ...x, permissions: ["read", "execute"] } : x)));
    const none = await put(3, saved.body.revision);
    await saveActors(() => [...original, { id: "second", name: "Second", kind: "person", account: "second", permissions: ["read", "execute", "administrator"] }]);
    const many = await put(3, saved.body.revision);
    for (const r of [none, many]) assert.deepEqual([r.status, r.body.code], [409, "ambiguous-human-identity"]);
    assert.deepEqual(await state(), quiet);
  } finally {
    http.close();
    http.closeAllConnections();
  }
}));
