import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_TEMPLATE, DEFAULT_WORKFLOW, validateWorkflow } from "@nomos/shared";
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

const columns = (kind: "task" | "story") => DEFAULT_WORKFLOW.states.filter((s) => s.itemType === kind);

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
  assert.deepEqual(names(tables["task-statuses"]), wanted(columns("task")));
  assert.deepEqual(names(tables["userstory-statuses"]), wanted(columns("story")));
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

test("a creation interrupted at any stored step is finished by asking again, on the same Connector project", needsDatabase, () => withDatabase(async (pool) => {
  await migrate(pool);
  const { state, tables, client } = memoryTaiga();
  const taiga = client as unknown as { post(path: string, body: object): Promise<unknown>; delete(path: string): Promise<void> };
  const { post, delete: remove } = taiga;
  const use = createUseCases(pool, taigaProjectSource(async () => client));
  const { revision, template } = await use.templates.get();
  await use.templates.save({ ...template, actors: template.actors.map((a) => (a.id === "claude" ? { ...a, account: "claude-code" } : a)) }, revision);
  // Each try has a new key, as when the dialog is opened again.
  let tries = 0;
  const create = () => use.projects.create({ name: "Shop", start: "template" }, `k${tries++}`, "test");

  // The answer of the create is lost.
  taiga.post = async (path, body) => { const row = await post(path, body); if (path === "/projects") throw new Error("reset"); return row; };
  await assert.rejects(create(), { code: "connector-unavailable" });
  taiga.post = post;
  // Halfway through the template, and after the members, with no chance to delete.
  taiga.delete = async () => { throw new Error("gone"); };
  for (const failOn of ["/severities", "/memberships"]) {
    state.failOn = failOn;
    await assert.rejects(create());
    state.failOn = "";
  }
  // The Connector project is complete and NOMOS cannot store it.
  await pool.query("CREATE FUNCTION refuse() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'db down'; END $$; CREATE TRIGGER refuse BEFORE INSERT ON actor_directories FOR EACH ROW EXECUTE FUNCTION refuse()");
  await assert.rejects(create(), /db down/);
  await pool.query("DROP TRIGGER refuse ON actor_directories");
  taiga.delete = remove;
  assert.deepEqual([tables.projects.length, (await use.projects.list()).length], [1, 0]);

  const born = await create();
  assert.equal(born.connectorProject, String(tables.projects[0].id));
  assert.deepEqual([tables.projects.length, tables.roles.length, tables.memberships.length, tables.projects[0].description], [1, 1, 1, "Shop"]);
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM workflow_versions WHERE project_id = $1", [born.id])).rows[0].n, 1);

  // A project already under NOMOS is never taken over, even still marked: the same name then makes another one.
  tables.projects[0].description = "[nomos:creating]";
  assert.notEqual((await create()).connectorProject, born.connectorProject);
  assert.equal(tables.projects.length, 2);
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
  for (const change of ["kanban: turn on", "epic-statuses: create Archived"]) assert.ok(preview.changes.includes(change), change);
  const applied = await use.projects.applyTemplate(id, { dryRun: false }, "test");
  assert.deepEqual([applied.ok, applied.failures], [true, []]);
  assert.ok(!preview.changes.some((c) => c.startsWith("task-statuses")), "a project that exists keeps the statuses of its workflow");
  assert.deepEqual(names(tables.priorities), wanted(DEFAULT_TEMPLATE.priorities));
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
  tables.tasks = Array.from({ length: 31 }, (_, i) => ({ id: i + 1, version: 1, project: id, status: old.id }));
  const before = state.writes;
  const blocked = await applyTemplate(client, id, DEFAULT_TEMPLATE, { dryRun: false, states: DEFAULT_WORKFLOW.states });
  assert.deepEqual([blocked.ok, blocked.profile.blockers.map((b) => [b.value, b.cards]), state.writes], [false, [["Wishlist", { tasks: 31 }]], before]);
  await applyTemplate(client, id, DEFAULT_TEMPLATE, { dryRun: false, states: DEFAULT_WORKFLOW.states, remap: { "task-statuses": { Wishlist: "Request" } } });
  assert.deepEqual([...new Set(tables.tasks.map((t) => tables["task-statuses"].find((s) => s.id === t.status)?.name))], ["Request"]);
  assert.ok(!tables["task-statuses"].some((s) => s.name === "Wishlist"));
});

test("the default is one activated version: new projects copy it, and changing it leaves the others alone", needsDatabase, () => withDatabase(async (pool) => {
  await migrate(pool);
  const { tables, client } = memoryTaiga();
  const use = createUseCases(pool, taigaProjectSource(async () => client));
  const born = (name: string) => use.projects.create({ name, start: "template" }, name, "test");
  const source = await born("Source");
  await assert.rejects(use.workflows.setDefault(source.id, 1, "test"), { code: "version-not-eligible" });
  await use.activations.activate(source.id, 1, 1, "a1", "test");
  const v1 = await use.workflows.get(source.id, 1);
  const changed = { ...v1.document, states: v1.document.states.map((s) => (s.id === "to-do" ? { ...s, name: "Queue", color: "#123456" } : s)) };
  const draft = await use.workflows.createDraft(source.id, { ...changed, states: changed.states.map((s) => ({ ...s, connectorStatus: null })) }, 1, "test");
  await pool.query("UPDATE workflow_versions SET status = 'archived' WHERE project_id = $1 AND number = $2", [source.id, draft.number]);
  assert.deepEqual(await use.workflows.setDefault(source.id, 1, "test"), { projectId: source.id, number: 1 });
  const a = await born("A");
  await use.workflows.setDefault(source.id, draft.number, "test");
  const b = await born("B");
  const first = async (id: string) => (await use.workflows.get(id)).document.states.find((s) => s.id === "to-do")!;
  assert.deepEqual([(await first(a.id)).name, (await first(b.id)).name, (await first(b.id)).color], ["To Do", "Queue", "#123456"]);
  const column = tables["task-statuses"].find((s) => String(s.project) === b.connectorProject && s.name === "Queue")!;
  assert.equal(column.color, "#123456");
  assert.equal((await first(b.id)).connectorStatus, String(column.id));
  assert.deepEqual(await use.workflows.clearDefault(), null);
}));

test("recovery fails closed on an ambiguous name, survives a lost acknowledgement, and never touches an unrelated project", needsDatabase, () => withDatabase(async (pool) => {
  await migrate(pool);
  const { tables, client } = memoryTaiga();
  const taiga = client as unknown as { post(path: string, body: object): Promise<unknown>; patch(path: string, body: object): Promise<unknown>; delete(path: string): Promise<void> };
  const use = createUseCases(pool, taigaProjectSource(async () => client));
  const counts = async () => (await Promise.all(["projects", "connector_bindings", "workflow_versions", "actor_directories"].map(async (t) => (await pool.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n)));
  const create = (key: string) => use.projects.create({ name: "Shop", start: "template" }, key, "test");

  // An unrelated project of the same name, not marked as creating, is never claimed.
  (tables.projects ??= []).push({ id: 900, name: "Shop", description: "mine, hands off" } as Row);
  // The deletion of a failed creation removes only what this call created.
  const { delete: remove } = taiga;
  taiga.delete = async (path) => { assert.notEqual(path, "/projects/900"); return remove.call(taiga, path); };

  // The acknowledgement (created) is lost: the project is already stored and the retry with the same key returns it, creating nothing.
  const { patch } = taiga;
  taiga.patch = async (path, body) => { if (path.startsWith("/projects/") && (body as { description?: string }).description === "Shop") throw new Error("process died"); return patch.call(taiga, path, body); };
  const born = await create("k1");
  taiga.patch = patch;
  const before = [tables.projects.length, tables.roles?.length, tables.memberships?.length, ...(await counts())];
  assert.deepEqual(await create("k1"), born);
  assert.deepEqual([tables.projects.length, tables.roles?.length, tables.memberships?.length, ...(await counts())], before);
  assert.ok(tables.projects.some((p) => p.id === 900), "unrelated project untouched");

  // Two unfinished projects of one name: nothing is claimed, nothing is created, nothing is stored.
  for (const id of [901, 902]) tables.projects.push({ id, name: "Other", description: `Other\n\n[nomos:creating]` } as Row);
  const total = tables.projects.length, stored = await counts();
  await assert.rejects(use.projects.create({ name: "Other", start: "template" }, "k2", "test"), { code: "ambiguous-unfinished-project" });
  assert.deepEqual([tables.projects.length, await counts()], [total, stored]);
  // Once one is left, the retry finishes exactly that one.
  tables.projects.splice(tables.projects.findIndex((p) => p.id === 902), 1);
  assert.equal((await use.projects.create({ name: "Other", start: "template" }, "k2", "test")).connectorProject, "901");
}));
