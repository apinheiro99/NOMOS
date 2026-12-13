import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_TEMPLATE, validateWorkflow } from "@nomos/shared";
import { createConnectorSettings } from "../dist/connectors/settings.js";
import { taigaProjectSource } from "../dist/connectors/taiga/projects.js";
import { applyTemplate } from "../dist/connectors/taiga/template.js";
import { migrate } from "../dist/db/migrate.js";
import { withProjectLock } from "../dist/db/project-lock.js";
import { createUseCases } from "../dist/use-cases.js";
import { mcpCaller } from "./support/mcp.ts";
import { needsDatabase, withDatabase } from "./support/pg.ts";
import { memoryTaiga, type Row } from "./support/taiga.ts";

process.env.NOMOS_SECRET_KEY ??= Buffer.alloc(32, 7).toString("base64");

const names = (rows: Row[]) => [...rows].sort((a, b) => Number(a.order) - Number(b.order)).map((r) => [r.name, r.color]);
const wanted = (items: { name: string; color: string }[]) => items.map((i) => [i.name, i.color]);

test("a project from the template is born complete in the Connector, with a workflow ready to activate", needsDatabase, () => withDatabase(async (pool) => {
  await migrate(pool);
  const { tables, client } = memoryTaiga();
  const settings = createConnectorSettings(pool, "taiga");
  await settings.save({ url: "https://taiga.example.com", username: "robot", password: "p" });
  const use = createUseCases(pool, taigaProjectSource(async () => client), settings);
  const create = (key: string) => use.projects.create({ name: "Shop", start: "template" }, key, "test");

  const [first, second] = await Promise.allSettled([create("k"), create("k")]);
  const done = [first, second].filter((r) => r.status === "fulfilled").map((r) => r.value);
  assert.ok(done.length >= 1);
  for (const r of [first, second]) if (r.status === "rejected") assert.equal(r.reason.code, "project-being-created");
  assert.equal((await create("k")).id, done[0].id);
  assert.equal(tables.projects.length, 1);

  for (const module of ["backlog", "kanban", "epics", "issues", "wiki"]) assert.equal(tables.projects[0][`is_${module}_activated`], true);
  assert.deepEqual(names(tables["task-statuses"]), wanted(DEFAULT_TEMPLATE.taskStatuses));
  assert.deepEqual(names(tables["userstory-statuses"]), wanted(DEFAULT_TEMPLATE.storyStatuses));
  assert.deepEqual(names(tables["epic-statuses"]), wanted(DEFAULT_TEMPLATE.epicStatuses));
  assert.deepEqual(names(tables.priorities), wanted(DEFAULT_TEMPLATE.priorities));
  assert.equal(tables["task-statuses"].find((s) => s.id === tables.projects[0].default_task_status)?.name, "To Do");
  for (const kind of ["task", "userstory", "epic", "issue"]) assert.equal(tables[`${kind}-custom-attributes`][0].name, "UUID");

  const project = await use.projects.get(done[0].id);
  const { document } = await use.workflows.get(project.id);
  const directory = await use.actors.get(project.id);
  assert.deepEqual(validateWorkflow(document, { capabilities: project.capabilities, statuses: (await use.projects.liveStatuses(project.id)).map((s) => s.id), storyStatuses: (await use.projects.liveStoryStatuses(project.id)).map((s) => s.id), actors: directory.actors.map((a) => a.id) }), []);
  assert.ok(directory.actors.every((a) => a.account === "robot"));
  assert.equal((await use.activations.activate(project.id, 1, 1, "a", "test")).status, "active");
}));

test("an agent creates projects through MCP: from the template once per key, and never one that is already under NOMOS", needsDatabase, () => withDatabase(async (pool) => {
  await migrate(pool);
  const { tables, client } = memoryTaiga();
  const call = await mcpCaller(createUseCases(pool, taigaProjectSource(async () => client)));
  const born = await call("nomos_create_project", { name: "Shop", idempotency_key: "k" });
  assert.equal(born.name, "Shop");
  assert.deepEqual(await call("nomos_create_project", { name: "Shop", idempotency_key: "k" }), born);
  assert.equal(tables.projects.length, 1);
  assert.equal((await call("nomos_create_project", { name: "Again", start: "import", connector_project: born.connectorProject, idempotency_key: "k2" })).code, "connector-project-taken");
  assert.deepEqual(await call("nomos_list_projects"), [born]);
}));

test("a failure halfway leaves nothing behind, and the same request can be repeated", needsDatabase, () => withDatabase(async (pool) => {
  await migrate(pool);
  const { state, tables, client } = memoryTaiga();
  const use = createUseCases(pool, taigaProjectSource(async () => client));
  const create = () => use.projects.create({ name: "Shop", start: "template" }, "k", "test");
  state.failOn = "/severities";
  await assert.rejects(create(), { code: "connector-unavailable" });
  assert.deepEqual([tables.projects.length, (await use.projects.list()).length], [0, 0]);
  state.failOn = "/memberships";
  const { revision, template } = await use.templates.get();
  await use.templates.save({ ...template, actors: template.actors.map((a) => ({ ...a, account: "stranger" })) }, revision);
  await assert.rejects(create(), { code: "member-refused", message: /"stranger"/ });
  assert.equal(tables.projects.length, 0);
  state.failOn = "";
  assert.equal((await create()).name, "Shop");
}));

test("the template in the database wins over the one that ships with NOMOS", needsDatabase, () => withDatabase(async (pool) => {
  await migrate(pool);
  const { tables, client } = memoryTaiga();
  const use = createUseCases(pool, taigaProjectSource(async () => client));
  assert.deepEqual(await use.templates.get(), { revision: 1, template: DEFAULT_TEMPLATE });
  const actors = DEFAULT_TEMPLATE.actors.map((a) => (a.id === "claude" ? { ...a, account: "claude-code" } : a));
  const edited = { ...DEFAULT_TEMPLATE, actors, severities: [{ id: "only", name: "Only", color: "#123456" }] };
  assert.equal((await use.templates.save(edited, 1)).revision, 2);
  await assert.rejects(use.templates.save(edited, 1), { code: "revision-conflict" });
  await assert.rejects(use.templates.save({ ...edited, priorities: [] }, 2), { code: "invalid-template" });
  assert.deepEqual((await use.templates.get()).template, edited);
  await use.projects.create({ name: "Shop", start: "template" }, "k", "test");
  assert.deepEqual(names(tables.severities), [["Only", "#123456"]]);
  // Only the actor with an account of its own becomes a member; the others act through the account that created the project.
  assert.deepEqual(tables.memberships.map((m) => [m.username, m.role]), [["claude-code", tables.roles.find((r) => r.name === "Claude")?.id]]);
}));

test("an existing project is brought to the template only after a dry run says what changes", needsDatabase, () => withDatabase(async (pool) => {
  await migrate(pool);
  const { state, tables, client } = memoryTaiga();
  const old = await (client as { post(p: string, b: object): Promise<Row> }).post("/projects", { name: "Old" });
  const use = createUseCases(pool, taigaProjectSource(async () => client));
  const { id } = await use.projects.create({ name: "Old", start: "import", connectorProject: String(old.id) }, "k", "test");
  const before = state.writes;
  const preview = await use.projects.applyTemplate(id, { dryRun: true }, "test");
  assert.equal(state.writes, before);
  for (const change of ["kanban: turn on", "task-statuses: rename New to To Do", "epic-statuses: create Archived"]) assert.ok(preview.changes.includes(change), change);
  const applied = await use.projects.applyTemplate(id, { dryRun: false }, "test");
  assert.deepEqual([applied.ok, applied.failures], [true, []]);
  assert.deepEqual((await use.projects.liveStatuses(id)).map((s) => s.name).sort(), DEFAULT_TEMPLATE.taskStatuses.map((s) => s.name).sort());
  assert.equal(tables.projects[0].is_epics_activated, true);
  assert.deepEqual((await use.projects.applyTemplate(id, { dryRun: true }, "test")).changes, []);
}));

test("an interrupted template application is found, rechecked against the Connector and finished by running again", needsDatabase, () => withDatabase(async (pool) => {
  await migrate(pool);
  const { state, client } = memoryTaiga();
  const old = await (client as { post(p: string, b: object): Promise<Row> }).post("/projects", { name: "Old" });
  const use = createUseCases(pool, taigaProjectSource(async () => client));
  const { id } = await use.projects.create({ name: "Old", start: "import", connectorProject: String(old.id) }, "k", "test");
  const rows = async (sql: string) => (await pool.query(sql)).rows;

  // Something fails between two writes: the intent stays on record and the Connector keeps what was already written.
  const start = state.writes;
  state.failOn = "/epic-statuses";
  const broken = await use.projects.applyTemplate(id, { dryRun: false }, "test").catch((e: Error) => e);
  state.failOn = "";
  assert.ok(broken instanceof Error || (broken as { ok: boolean }).ok === false);
  assert.ok((await rows("SELECT * FROM template_applications WHERE status IN ('FAILED', 'UNCERTAIN')")).length === 1);
  assert.ok(state.writes > start, "some writes landed before the failure");

  // A process killed before it could write the result leaves PENDING behind.
  await pool.query("INSERT INTO template_applications (project_id, actor, intent) VALUES ($1, 'test', '{}')", [id]);
  const again = await use.projects.applyTemplate(id, { dryRun: false }, "test");
  assert.deepEqual([again.ok, again.failures], [true, []]);
  assert.deepEqual((await rows("SELECT status FROM template_applications ORDER BY id")).map((r) => r.status).slice(-2), ["UNCERTAIN", "SUCCEEDED"]);
  assert.ok((await rows("SELECT summary FROM audit_events")).some((r) => r.summary === "Interrupted template application found"));
  assert.equal((await rows("SELECT 1 FROM template_applications WHERE status = 'PENDING'")).length, 0);
  assert.deepEqual((await use.projects.liveStatuses(id)).map((s) => s.name).sort(), DEFAULT_TEMPLATE.taskStatuses.map((s) => s.name).sort());
  // Nothing is left to change: running again writes nothing in the Connector.
  const before = state.writes;
  assert.equal((await use.projects.applyTemplate(id, { dryRun: false }, "test")).changes.length, 0);
  assert.equal(state.writes, before);
}));

test("applying the template is refused while another change holds the project", needsDatabase, () => withDatabase(async (pool) => {
  await migrate(pool);
  const { state, client } = memoryTaiga();
  const old = await (client as { post(p: string, b: object): Promise<Row> }).post("/projects", { name: "Old" });
  const use = createUseCases(pool, taigaProjectSource(async () => client));
  const { id } = await use.projects.create({ name: "Old", start: "import", connectorProject: String(old.id) }, "k", "test");
  const before = state.writes;
  await withProjectLock(pool, id, async () => {
    await assert.rejects(use.projects.applyTemplate(id, { dryRun: false }, "test"), { code: "busy" });
  });
  assert.equal(state.writes, before);
}));

test("a status that still holds cards blocks the template until somebody says where they go", async () => {
  const { state, tables, client } = memoryTaiga();
  const { id } = await (client as { post(p: string, b: object): Promise<Row> }).post("/projects", { name: "Old" });
  const old = tables["task-statuses"].find((s) => s.name === "Wishlist")!;
  tables.tasks = [{ id: 1, version: 1, project: id, status: old.id }];
  const before = state.writes;
  const blocked = await applyTemplate(client, id, DEFAULT_TEMPLATE, { dryRun: false });
  assert.deepEqual([blocked.ok, blocked.profile.blockers.map((b) => [b.value, b.cards]), state.writes], [false, [["Wishlist", { tasks: 1 }]], before]);
  await applyTemplate(client, id, DEFAULT_TEMPLATE, { dryRun: false, remap: { "task-statuses": { Wishlist: "Request" } } });
  assert.equal(tables["task-statuses"].find((s) => s.id === tables.tasks[0].status)?.name, "Request");
  assert.ok(!tables["task-statuses"].some((s) => s.name === "Wishlist"));
});

test("a template saved before artifacts existed is completed when read, and nothing is written", needsDatabase, () => withDatabase(async (pool) => {
  await migrate(pool);
  const use = createUseCases(pool, taigaProjectSource(async () => memoryTaiga().client));
  const { artifacts, ...old } = { ...DEFAULT_TEMPLATE, transitions: [{ from: "to-do", to: "in-progress", ownerRequired: true }, { from: "to-do", to: "cancelled", ownerRequired: false }, { from: "done", to: "to-do", ownerRequired: false }] };
  await pool.query("INSERT INTO project_template (template) VALUES ($1)", [JSON.stringify(old)]);
  const { template } = await use.templates.get();
  assert.deepEqual(template.artifacts, artifacts);
  assert.deepEqual(template.transitions.map((t) => t.artifact), ["implementation-blueprint", null, null]);
  assert.deepEqual(template.transitions.map((t) => t.receiver), ["default", null, null]);
  assert.deepEqual((await pool.query("SELECT template FROM project_template")).rows[0].template, old);
  // Once saved, what was edited is kept.
  await use.templates.save({ ...template, artifacts: template.artifacts.slice(0, 1), transitions: template.transitions.slice(0, 2).map((t) => ({ ...t, artifact: t.artifact && "implementation-blueprint" })), storyTransitions: [] }, 1);
  assert.equal((await use.templates.get()).template.artifacts.length, 1);
}));

test("a template saved without receivers gets the default ones only for actors it has, and a receiver outside the actors is refused", needsDatabase, () => withDatabase(async (pool) => {
  await migrate(pool);
  const use = createUseCases(pool, taigaProjectSource(async () => memoryTaiga().client));
  const old = { ...DEFAULT_TEMPLATE, storyTransitions: undefined, actors: DEFAULT_TEMPLATE.actors.filter((a) => a.id !== "owner"), transitions: DEFAULT_TEMPLATE.transitions.map((t) => ({ ...t, receiver: undefined, actor: undefined, blocked: undefined })) };
  await pool.query("INSERT INTO project_template (template) VALUES ($1)", [JSON.stringify(old)]);
  const { template } = await use.templates.get();
  assert.equal(template.transitions.find((t) => t.to === "human-decision")?.receiver, null);
  assert.equal(template.transitions.find((t) => t.to === "validation")?.receiver, "default");
  // An edited value, null included, stays.
  const edited = { ...template, transitions: template.transitions.map((t) => (t.to === "validation" ? { ...t, receiver: null } : t)) };
  await use.templates.save(edited, 1);
  assert.equal((await use.templates.get()).template.transitions.find((t) => t.to === "validation")?.receiver, null);
  await assert.rejects(use.templates.save({ ...template, transitions: template.transitions.map((t) => ({ ...t, receiver: "nobody" })) }, 2), { code: "invalid-template" });
}));
