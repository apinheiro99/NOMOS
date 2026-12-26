import assert from "node:assert/strict";
import { copyFile, mkdtemp, readdir, rm, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { DEFAULT_WORKFLOW, TEMPLATE_CATALOG, headings, seedLibrary } from "@nomos/shared";
import { createConnectorSettings } from "../dist/connectors/settings.js";
import { createTaigaConnector } from "../dist/connectors/taiga/connector.js";
import { taigaProjectSource } from "../dist/connectors/taiga/projects.js";
import { migrate } from "../dist/db/migrate.js";
import { createNomosServer } from "../dist/server.js";
import { createUseCases } from "../dist/use-cases.js";
import { handleApi } from "../dist/api.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { needsDatabase, withDatabase } from "./support/pg.ts";
import { memoryTaiga } from "./support/taiga.ts";

process.env.NOMOS_SECRET_KEY ??= Buffer.alloc(32, 7).toString("base64");

const setup = async (pool: Parameters<typeof createUseCases>[0]) => {
  await migrate(pool);
  const { client } = memoryTaiga();
  return { client, use: createUseCases(pool, taigaProjectSource(async () => client), createConnectorSettings(pool, "taiga")) };
};
const draft = { id: "task-description", type: "description", name: "Task Description", version: "2.0.0", text: "**Goal**\nSay it.\n\n**Proof**\nShow it." };

test("the library is born with the shipped templates, and a published version never changes", needsDatabase, () => withDatabase(async (pool) => {
  const { use } = await setup(pool);
  const born = await use.templates.library();
  assert.equal(born.versions.length, TEMPLATE_CATALOG.length);
  assert.deepEqual(born.cards, { epic: null, story: "story-description", task: "task-description", issue: null });
  const before = born.versions.filter((v) => v.id === "task-description");

  const after = await use.templates.publish(draft);
  assert.deepEqual(after.versions.filter((v) => v.id === "task-description" && v.version !== "2.0.0"), before);
  assert.deepEqual(after.versions.find((v) => v.version === "2.0.0")?.fieldRules.Goal, { requirement: "required_allow_none", instructions: "Say it." });
  for (const version of ["2.0.0", "1.9.9"]) await assert.rejects(use.templates.publish({ ...draft, version }), { code: "template-version-taken" });
  await assert.rejects(use.templates.publish({ ...draft, id: "other" }), { code: "template-name-taken" });
  await assert.rejects(use.templates.publish({ ...draft, version: "3.0.0", text: "no heading" }), { code: "invalid-template" });

  assert.equal((await use.templates.setStartsRound("task-description", { startsRound: true })).versions.every((v) => v.id !== "task-description" || v.startsRound), true);
  await assert.rejects(use.templates.setStartsRound("nothing", { startsRound: true }), { code: "template-not-found" });
  await assert.rejects(use.templates.setCards({ ...born.cards, task: "implementation-blueprint" }), { code: "template-not-found" });
  assert.deepEqual((await use.templates.setCards({ ...born.cards, story: null })).cards.story, null);
  // A restart reads what was saved, and fills nothing again.
  assert.equal((await use.templates.library()).versions.length, TEMPLATE_CATALOG.length + 1);
}));

test("headings are the ones a card or an artifact can actually have", needsDatabase, () => withDatabase(async (pool) => {
  const { use } = await setup(pool);
  await use.templates.library();
  // A bold line inside fenced code is an example, not a section; the spaces inside the marks are not part of the name.
  await use.templates.publish({ ...draft, text: "** Goal **\nSay it.\n```\n**Example**\n```\n**Proof**\nShow it." });
  assert.deepEqual((await use.templates.cardSections()).task, ["Goal", "Proof"]);
  // A workflow refuses a section name above 60 characters, so the library does too.
  await assert.rejects(use.templates.publish({ ...draft, version: "3.0.0", text: `**${"a".repeat(61)}**\nx` }), { code: "invalid-template" });
}));

test("two people publishing the same number: one wins", needsDatabase, () => withDatabase(async (pool) => {
  const { use } = await setup(pool);
  await use.templates.library();
  const results = await Promise.allSettled([use.templates.publish(draft), use.templates.publish(draft)]);
  assert.deepEqual(results.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
}));

test("the card tools ask for the headings of the chosen description", needsDatabase, () => withDatabase(async (pool) => {
  const { use, client } = await setup(pool);
  await use.templates.publish(draft);
  const create = async (description: string) => {
    const mcp = new Client({ name: "test", version: "1" });
    const [near, far] = InMemoryTransport.createLinkedPair();
    await Promise.all([createNomosServer([createTaigaConnector(client, await use.templates.cardSections())], use).connect(far), mcp.connect(near)]);
    return mcp.callTool({ name: "taiga_tasks_create", arguments: { project: 1, subject: "s", description } });
  };
  assert.match(JSON.stringify(await create("**Purpose**\nx")), /Goal, Proof/);
  assert.doesNotMatch(JSON.stringify(await create("**Goal**\nx\n\n**Proof**\ny")), /description must have/);
  await use.templates.setCards({ epic: null, story: null, task: null, issue: null });
  assert.doesNotMatch(JSON.stringify(await create("anything")), /description must have/);
}));

test("the API reads, publishes and chooses", needsDatabase, () => withDatabase(async (pool) => {
  const { use } = await setup(pool);
  const server = createServer((req, res) => void handleApi(use, new URL(req.url!, "http://x").pathname, req, res));
  await new Promise<void>((done) => server.listen(0, done));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/v1`;
  const send = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(base + path, { method, ...(body !== undefined && { body: JSON.stringify(body), headers: { "content-type": "application/json" } }) });
    return { status: res.status, body: await res.json() };
  };
  try {
    assert.equal((await send("GET", "/templates")).status, 200);
    assert.equal((await send("POST", "/templates", { type: "artifact" })).body.version, "1.0.0");
    const edit = { baseVersion: (await use.templates.version(draft.id)).version, version: draft.version, text: draft.text };
    assert.equal((await send("POST", `/templates/${draft.id}/versions`, edit)).status, 201);
    assert.equal((await send("POST", `/templates/${draft.id}/versions`, edit)).status, 409);
    assert.equal((await send("PATCH", "/templates/task-description/name", { name: "Task card", from: "Task description" })).status, 200);
    assert.equal((await send("PATCH", "/templates/task-description/name", { name: "", from: "Task card" })).status, 422);
    assert.equal((await send("PATCH", "/templates/task-description/name", { name: "Story description", from: "Task card" })).status, 409);
    assert.equal((await send("PATCH", "/templates/nothing/name", { name: "X", from: "Y" })).status, 404);
    assert.equal((await send("PATCH", "/templates/task-description/name", { name: "Task Description", from: "Task card" })).status, 200);
    assert.equal((await send("PUT", "/templates/task-description/starts-round", { startsRound: true })).status, 200);
    assert.equal((await send("PUT", "/card-templates", { epic: null, story: null, task: null, issue: null })).body.cards.task, null);
    assert.equal((await send("DELETE", "/templates/task-description/versions/2.0.0")).status, 200);
    assert.equal((await send("DELETE", "/templates/task-description")).status, 200);
    assert.equal((await send("DELETE", "/templates/task-description")).status, 404);
    assert.equal((await send("GET", "/template-usage")).status, 200);
    assert.equal((await send("PUT", "/retention", { days: 7 })).body.days, 7);
    assert.equal((await send("POST", "/deleted-items/nothing/restore")).status, 404);
  } finally {
    server.close();
  }
}));

test("Task and Story cards follow a chosen description other than the one NOMOS ships, also after a restart", needsDatabase, () => withDatabase(async (pool) => {
  const { use } = await setup(pool);
  await use.templates.publish({ ...draft, id: "our-story", name: "Our story", version: "1.0.0", text: "**Need**\nSay it." });
  await use.templates.publish({ ...draft, id: "our-task", name: "Our task", version: "1.0.0", text: "**Change**\nSay it." });
  await use.templates.setCards({ epic: null, story: "our-story", task: "our-task", issue: null });
  const { use: restarted } = await setup(pool);
  const { story, task } = (await restarted.templates.library()).cards;
  assert.deepEqual([story, task], ["our-story", "our-task"]);
  const sections = await restarted.templates.cardSections();
  assert.deepEqual([sections.story, sections.task], [["Need"], ["Change"]]);
}));

test("delete removes the rows: one version, or the whole template, which leaves its card type as None", needsDatabase, () => withDatabase(async (pool) => {
  const { use } = await setup(pool);
  await use.templates.publish(draft);
  await use.templates.setStartsRound("task-description", { startsRound: true });
  const count = async (table: string) => (await pool.query(`SELECT 1 FROM ${table} WHERE id = 'task-description'`)).rowCount;

  const one = await use.templates.remove("task-description", "2.0.0");
  assert.equal(one.versions.some((v) => v.version === "2.0.0" && v.id === "task-description"), false);
  assert.equal(one.cards.task, "task-description");
  await assert.rejects(use.templates.remove("task-description", "2.0.0"), { code: "template-not-found" });

  await assert.rejects(use.templates.remove("task-description"), { code: "template-in-use" });
  await use.templates.setCards({ epic: null, story: "story-description", task: null, issue: null });
  const gone = await use.templates.remove("task-description");
  assert.equal(gone.versions.some((v) => v.id === "task-description"), false);
  assert.equal(gone.cards.task, null);
  assert.deepEqual([await count("template_versions"), await count("template_rounds")], [0, 0]);
  assert.equal((await use.templates.cardSections()).task, null);
  await assert.rejects(use.templates.remove("task-description"), { code: "template-not-found" });
}));

test("what is used needs a replacement, workflows keep a reference, and the deleted comes back", needsDatabase, () => withDatabase(async (pool) => {
  const { use } = await setup(pool);
  const project = await use.projects.create({ name: "P", start: "template" }, "k", "test");
  const artifacts = async () => (await use.workflows.versions(project.id))[0].document.artifacts;
  const stored = async () => (await pool.query("SELECT document->'artifacts' AS a FROM workflow_versions")).rows[0].a as Record<string, unknown>[];
  assert.equal((await stored()).every((a) => a.templateId !== undefined && a.sections === undefined && a.name === undefined), true);
  const [first] = await artifacts();
  assert.ok((await use.templates.usage()).some((u) => u.templateId === first.templateId && u.where.startsWith("P ")));

  await use.templates.publish({ id: first.templateId!, type: "artifact", name: first.name, version: "9.0.0", text: "**Other**\nSay it." });
  await assert.rejects(use.templates.remove(first.templateId!, first.version), { code: "template-in-use" });
  await use.templates.remove(first.templateId!, first.version, { id: first.templateId!, version: "9.0.0" });
  assert.deepEqual((await artifacts()).find((a) => a.id === first.id)!.sections, ["Other"]);

  const { days, items } = await use.retention.get();
  assert.deepEqual([days, items.length, items[0].kind, items[0].daysLeft], [5, 1, "Template version", 5]);
  await use.retention.restore(items[0].key);
  assert.ok((await use.templates.library()).versions.some((v) => v.id === first.templateId && v.version === first.version));

  const draft = await use.workflows.createDraft(project.id, (await use.workflows.get(project.id)).document, 1, "x");
  await use.workflows.deleteVersion(project.id, draft.number, "x");
  await use.retention.restore((await use.retention.get()).items[0].key);
  assert.equal((await use.workflows.versions(project.id))[0].number, draft.number);
  await use.retention.setDays({ days: 0 });
  await use.workflows.deleteVersion(project.id, draft.number, "x");
  assert.deepEqual((await use.retention.get()).items, []);
}));

test("the last template of a kind in use stays, and an emptied library stays empty after a restart", needsDatabase, () => withDatabase(async (pool) => {
  const { use } = await setup(pool);
  const ids = [...new Set((await use.templates.library()).versions.map((v) => v.id))];
  for (const id of ids.filter((i) => i !== "story-description" && i !== "task-description")) await use.templates.remove(id);
  await use.templates.remove("story-description", undefined, { id: "task-description", version: "1.1.0" });
  await assert.rejects(use.templates.remove("task-description"), { code: "template-in-use" });
  await use.templates.setCards({ epic: null, story: null, task: null, issue: null });
  await use.templates.remove("task-description");
  const { use: restarted } = await setup(pool);
  assert.deepEqual(await restarted.templates.library(), { versions: [], cards: { epic: null, story: null, task: null, issue: null } });
}));

test("data from before 0022: a filled library stays, and the copies in workflows become references", needsDatabase, () => withDatabase(async (pool) => {
  const before = await mkdtemp(path.join(tmpdir(), "nomos-mig-"));
  const all = path.resolve(import.meta.dirname, "../migrations");
  for (const file of await readdir(all)) if (file < "0022") await copyFile(path.join(all, file), path.join(before, file));
  await migrate(pool, before);
  const rules = { One: { requirement: "required", instructions: "Say it." } };
  await pool.query("INSERT INTO template_versions (id, version, type, name, body, field_rules) VALUES ('mine', '1.0.0', 'artifact', 'Mine', E'**One**\\nSay it.', $1)", [JSON.stringify(rules)]);
  await pool.query("INSERT INTO template_library_seed DEFAULT VALUES");
  const copy = { id: "a", name: "Mine", version: "1.0.0", startsRound: false, answers: [], sections: ["One"], fieldRules: rules };
  const lost = { ...copy, id: "b", name: "Lost" };
  const project = (await pool.query("INSERT INTO projects (name) VALUES ('Old') RETURNING id")).rows[0].id;
  await pool.query("INSERT INTO workflow_versions (project_id, number, status, author, document) VALUES ($1, 1, 'draft', 'x', $2)", [project, JSON.stringify({ artifacts: [copy, lost] })]);
  await migrate(pool);
  assert.deepEqual((await pool.query("SELECT document->'artifacts' AS a FROM workflow_versions")).rows[0].a, [{ id: "a", templateId: "mine", version: "1.0.0", answers: [] }, lost]);
  assert.deepEqual((await pool.query("SELECT id FROM template_versions")).rows, [{ id: "mine" }]);
  await rm(before, { recursive: true });
}));

const artifactsOf = async (pool: import("pg").Pool) => (await pool.query("SELECT document->'artifacts' AS a FROM workflow_versions ORDER BY number")).rows[0].a as Record<string, unknown>[];
/** A second template exactly like the first: the library refuses the name, so only the database can hold it. Its id sorts first. */
const twin = (pool: import("pg").Pool, id: string, version: string, as: string) => pool.query("INSERT INTO template_versions (id, version, type, name, body, field_rules) SELECT $3, version, type, name, body, field_rules FROM template_versions WHERE id = $1 AND version = $2", [id, version, as]);

test("a saved workflow keeps the reference it names, not the twin of its content, and refuses to change what the library owns", needsDatabase, () => withDatabase(async (pool) => {
  const { use } = await setup(pool);
  const project = await use.projects.create({ name: "P", start: "template" }, "k", "test");
  const draft = await use.workflows.createDraft(project.id, (await use.workflows.get(project.id)).document, 1, "x");
  const [first, ...others] = draft.document.artifacts;
  await twin(pool, first.templateId!, first.version, "aaa-twin");
  const changed = { ...draft.document, artifacts: [{ ...first, sections: ["Edited"], fieldRules: { Edited: { requirement: "required" as const, instructions: "x" } } }, ...others] };
  await assert.rejects(use.workflows.saveDraft(project.id, draft.number, changed, draft.revision, "x"), { code: "template-content-changed" });
  await use.workflows.saveDraft(project.id, draft.number, draft.document, draft.revision, "x");
  const kept = (await pool.query("SELECT document->'artifacts'->0 AS a FROM workflow_versions WHERE number = $1", [draft.number])).rows[0].a;
  assert.deepEqual([kept.templateId, kept.version, kept.name, kept.sections, kept.fieldRules], [first.templateId, first.version, undefined, undefined, undefined]);
}));

test("replacing a used version points the workflow at the chosen id, never at a template alike", needsDatabase, () => withDatabase(async (pool) => {
  const { use } = await setup(pool);
  await use.projects.create({ name: "P", start: "template" }, "k", "test");
  const first = (await artifactsOf(pool))[0] as { id: string; templateId: string; version: string };
  await twin(pool, first.templateId, first.version, "aaa-twin");
  await twin(pool, first.templateId, first.version, "zzz-chosen");
  await use.templates.remove(first.templateId, first.version, { id: "zzz-chosen", version: first.version });
  const after = (await artifactsOf(pool))[0];
  assert.deepEqual([after.id, after.templateId, after.version, after.name, after.sections], [first.id, "zzz-chosen", first.version, undefined, undefined]);
}));

test("deleted items expire, survive a restart, and a restore that cannot be whole changes nothing and keeps the item", needsDatabase, () => withDatabase(async (pool) => {
  const { use } = await setup(pool);
  await use.templates.library();
  await use.templates.publish(draft);
  await use.templates.publish({ ...draft, version: "3.0.0" });
  await use.templates.setCards({ epic: null, story: null, task: null, issue: null });
  await use.templates.remove("task-description");

  // Another process reads the same list and restores from it.
  const { use: restarted } = await setup(pool);
  const [item] = (await restarted.retention.get()).items;
  // The last number of it was published again: nothing of the others comes back, and the item stays.
  await restarted.templates.publish({ ...draft, version: "3.0.0" });
  await assert.rejects(restarted.retention.restore(item.key), { code: "template-version-taken" });
  assert.deepEqual((await restarted.templates.library()).versions.filter((v) => v.id === "task-description").map((v) => v.version), ["3.0.0"]);
  assert.equal((await restarted.retention.get()).items.some((i) => i.key === item.key), true);
  await restarted.templates.remove("task-description", "3.0.0");
  await restarted.retention.restore(item.key);
  assert.ok((await restarted.templates.library()).versions.filter((v) => v.id === "task-description").length > 1);

  await pool.query("UPDATE deleted_items SET expires_at = now() - interval '1 second'");
  assert.deepEqual((await restarted.retention.get()).items, []);
  assert.equal((await pool.query("SELECT 1 FROM deleted_items")).rowCount, 0);
}));

test("a deleted workflow version whose template is gone is not restored until the template is, and a deleted base is forgotten", needsDatabase, () => withDatabase(async (pool) => {
  const { use } = await setup(pool);
  const project = await use.projects.create({ name: "P", start: "template" }, "k", "test");
  const document = (await use.workflows.get(project.id)).document;
  const base = await use.workflows.createDraft(project.id, document, 1, "x");
  const own = { id: "own", type: "artifact" as const, name: "Own", version: "1.0.0", text: "**One**\nSay it." };
  await use.templates.publish(own);
  const withOwn = { ...document, artifacts: [...document.artifacts, { id: "own", templateId: "own", name: "Own", version: "1.0.0", startsRound: false, answers: [], sections: ["One"] }] };
  const child = await use.workflows.createDraft(project.id, withOwn, base.number, "x");
  await use.workflows.deleteVersion(project.id, child.number, "x");
  await use.workflows.deleteVersion(project.id, base.number, "x");
  await use.templates.remove("own");

  const item = async (kind: string) => (await use.retention.get()).items.find((i) => i.kind === kind && i.name.length > 0)!;
  const workflows = (await use.retention.get()).items.filter((i) => i.kind === "Workflow version");
  const childItem = workflows[1]; // newest deletion first: the base, then the child
  await assert.rejects(use.retention.restore(childItem.key), { code: "cannot-restore" });
  assert.equal((await use.retention.get()).items.some((i) => i.key === childItem.key), true);
  assert.equal((await use.workflows.versions(project.id)).length, 1);

  await use.retention.restore((await item("Template")).key);
  await use.retention.restore(childItem.key);
  const back = (await use.workflows.versions(project.id)).find((v) => v.number === child.number)!;
  assert.deepEqual([back.basedOn, back.document.artifacts.at(-1)!.name], [null, "Own"]);
}));

test("what is deleted is kept for 5 days unless someone chooses otherwise", needsDatabase, () => withDatabase(async (pool) => {
  await migrate(pool);
  assert.equal((await pool.query("SELECT days FROM retention")).rows[0].days, 5);
}));

test("the owner and actor rules leave every stored workflow: published, draft and deleted", needsDatabase, () => withDatabase(async (pool) => {
  const before = await mkdtemp(path.join(tmpdir(), "nomos-mig-"));
  const all = path.resolve(import.meta.dirname, "../migrations");
  for (const file of await readdir(all)) if (file < "0026") await copyFile(path.join(all, file), path.join(before, file));
  await migrate(pool, before);
  const use = (pill: string) => ({ id: pill, pill, version: 1, params: {} });
  const document = { states: [], artifacts: [], transitions: [
    { id: "a", guards: [use("owner-required"), use("artifact-required"), use("actor-required")], effects: [use("set-blocked")] },
    { id: "b", guards: [use("owner-required")], effects: [] },
    { id: "c", guards: [], effects: [] },
    { id: "d", guards: [use("tasks-closed"), use("actor-required"), use("artifact-required")], effects: [] },
  ] };
  const bare = { states: [], artifacts: [] };
  const project = (await pool.query("INSERT INTO projects (name) VALUES ('Old') RETURNING id")).rows[0].id;
  await pool.query("INSERT INTO workflow_versions (project_id, number, status, author, document) VALUES ($1, 1, 'draft', 'x', $2)", [project, JSON.stringify(document)]);
  await pool.query("INSERT INTO deleted_items (name, kind, expires_at, data) VALUES ('Old v1', 'Workflow version', now() + interval '1 day', $1)", [JSON.stringify({ project_id: project, number: 2, document })]);
  await pool.query("INSERT INTO workflow_versions (project_id, number, status, author, document) VALUES ($1, 3, 'draft', 'x', $2)", [project, JSON.stringify(bare)]);
  const template = { versions: [{ id: "t" }], document };
  await pool.query("INSERT INTO deleted_items (name, kind, expires_at, data) VALUES ('T', 'Template', now() + interval '1 day', $1)", [JSON.stringify(template)]);
  await migrate(pool);
  const kept = [{ id: "a", guards: [use("artifact-required")], effects: [use("set-blocked")] }, { id: "b", guards: [], effects: [] }, { id: "c", guards: [], effects: [] }, { id: "d", guards: [use("tasks-closed"), use("artifact-required")], effects: [] }];
  assert.deepEqual((await pool.query("SELECT document->'transitions' AS t FROM workflow_versions")).rows[0].t, kept);
  assert.deepEqual((await pool.query("SELECT data->'document'->'transitions' AS t FROM deleted_items WHERE kind = 'Workflow version'")).rows[0].t, kept);
  assert.deepEqual((await pool.query("SELECT data FROM deleted_items WHERE kind = 'Template'")).rows[0].data, template);
  assert.deepEqual((await pool.query("SELECT document FROM workflow_versions WHERE number = 3")).rows[0].document, bare);
  // Running the conversion again changes nothing.
  const once = (await pool.query("SELECT document FROM workflow_versions ORDER BY number")).rows;
  await pool.query((await readFile(path.join(all, "0026_assignee_rules.sql"), "utf8")));
  assert.deepEqual((await pool.query("SELECT document FROM workflow_versions ORDER BY number")).rows, once);
  await rm(before, { recursive: true });
}));

test("19-20/12: a State only one actor could leave still gets the card to that actor on the way in", needsDatabase, () => withDatabase(async (pool) => {
  const before = await mkdtemp(path.join(tmpdir(), "nomos-mig-"));
  const all = path.resolve(import.meta.dirname, "../migrations");
  for (const file of await readdir(all)) if (file < "0026") await copyFile(path.join(all, file), path.join(before, file));
  await migrate(pool, before);
  const only = (actor: string) => ({ id: "g", pill: "actor-required", version: 1, params: { actor } });
  const to = (id: string, actor: string) => ({ id, pill: "assign-actor", version: 1, params: { actor } });
  const move = (id: string, from: string, target: string, guards: object[] = [], effects: object[] = []) => ({ id, from, to: target, guards, effects });
  const document = { states: [], artifacts: [], transitions: [
    move("in-kept", "work", "decision"),
    move("in-named", "ready", "decision", [], [to("e", "gpt")]),
    move("out-a", "decision", "work", [only("owner")]),
    move("out-b", "decision", "done", [only("owner")]),
    // Leaves that do not all ask for the same actor name nobody.
    move("in-mixed", "work", "review"),
    move("mixed-a", "review", "done", [only("gpt")]),
    move("mixed-b", "review", "ready"),
  ] };
  const project = (await pool.query("INSERT INTO projects (name) VALUES ('Old') RETURNING id")).rows[0].id;
  await pool.query("INSERT INTO workflow_versions (project_id, number, status, author, document) VALUES ($1, 1, 'draft', 'x', $2)", [project, JSON.stringify(document)]);
  await migrate(pool);
  const after = (await pool.query("SELECT document->'transitions' AS t FROM workflow_versions")).rows[0].t as { id: string; effects: { pill: string; params: Record<string, string> }[] }[];
  assert.deepEqual(after.map((t) => [t.id, t.effects.map((e) => `${e.pill} ${e.params.actor}`)]), [
    ["in-kept", ["assign-actor owner"]], ["in-named", ["assign-actor gpt"]], ["out-a", []], ["out-b", []], ["in-mixed", []], ["mixed-a", []], ["mixed-b", []],
  ]);
  await rm(before, { recursive: true });
}));

const renamed = "Delivery Blueprint";
const rows = async (pool: Parameters<typeof createUseCases>[0]) => (await pool.query("SELECT version, name, body, field_rules, published_at FROM template_versions WHERE id = 'implementation-blueprint' ORDER BY version")).rows;

test("#163: a rename changes the name of every version and nothing else", needsDatabase, () => withDatabase(async (pool) => {
  const { use } = await setup(pool);
  await use.templates.library();
  await use.templates.publish({ id: "implementation-blueprint", type: "artifact", name: "Implementation Blueprint", version: "9.0.0", text: "**Goal**\nSay it." });
  const before = await rows(pool);
  const after = await use.templates.rename("implementation-blueprint", { name: `  ${renamed}  `, from: "Implementation Blueprint" });
  assert.deepEqual(await rows(pool), before.map((r) => ({ ...r, name: renamed })));
  assert.deepEqual([...new Set(after.versions.filter((v) => v.id === "implementation-blueprint").map((v) => v.name))], [renamed]);
  // Saying the same again is no conflict, even from a screen that had not seen it.
  await use.templates.rename("implementation-blueprint", { name: renamed, from: "Implementation Blueprint" });
}));

test("#163: a rename refuses a taken, empty, long or outdated name, and an unknown template", needsDatabase, () => withDatabase(async (pool) => {
  const { use } = await setup(pool);
  await use.templates.library();
  const rename = (name: string, from = "Implementation Blueprint", id = "implementation-blueprint") => use.templates.rename(id, { name, from });
  await assert.rejects(rename("execution HANDOFF"), { code: "template-name-taken" });
  for (const name of ["   ", "a".repeat(61)]) await assert.rejects(rename(name), { code: "invalid-template" });
  await assert.rejects(rename("Other", "What it was called before"), { code: "template-renamed" });
  await assert.rejects(rename("Other", "Implementation Blueprint", "nothing"), { code: "template-not-found" });
  // Only the letter case is a change too.
  assert.ok((await rename("IMPLEMENTATION Blueprint")).versions.some((v) => v.name === "IMPLEMENTATION Blueprint"));
}));

test("#163: two renames at once: one wins and the versions never split", needsDatabase, () => withDatabase(async (pool) => {
  const { use } = await setup(pool);
  await use.templates.library();
  const text = "**Goal**\nSay it.";
  const results = await Promise.allSettled([
    use.templates.rename("implementation-blueprint", { name: "First", from: "Implementation Blueprint" }),
    use.templates.rename("implementation-blueprint", { name: "Second", from: "Implementation Blueprint" }),
    use.templates.publish({ id: "implementation-blueprint", type: "artifact", name: "Implementation Blueprint", version: "9.0.0", text }),
  ]);
  assert.equal(results.slice(0, 2).filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(new Set((await rows(pool)).map((r) => r.name)).size, 1);
}));

test("#163: publishing does not rename, so a stale screen cannot split the name", needsDatabase, () => withDatabase(async (pool) => {
  const { use } = await setup(pool);
  await use.templates.library();
  await use.templates.rename("task-description", { name: "Task card", from: "Task description" });
  const after = await use.templates.publish(draft);
  assert.deepEqual([...new Set(after.versions.filter((v) => v.id === "task-description").map((v) => v.name))], ["Task card"]);
}));

test("#163: a deleted version comes back under the name the template has now", needsDatabase, () => withDatabase(async (pool) => {
  const { use } = await setup(pool);
  await use.templates.library();
  await use.templates.publish(draft);
  await use.templates.remove("task-description", "2.0.0");
  await use.templates.rename("task-description", { name: "Task card", from: "Task description" });
  const [item] = (await use.retention.get()).items;
  await use.retention.restore(item.key);
  assert.deepEqual([...new Set((await use.templates.library()).versions.filter((v) => v.id === "task-description").map((v) => v.name))], ["Task card"]);
}));

test("#163: a workflow opened before the rename still saves, and keeps only the reference", needsDatabase, () => withDatabase(async (pool) => {
  const { use } = await setup(pool);
  await use.templates.library();
  const project = await use.projects.create({ name: "Shop", start: "template" }, "k", "test");
  const draftVersion = await use.workflows.createDraft(project.id, (await use.workflows.get(project.id)).document, 1, "x");
  const artifact = draftVersion.document.artifacts.find((a) => a.templateId === "implementation-blueprint")!;
  await use.templates.rename("implementation-blueprint", { name: renamed, from: artifact.name });
  await use.workflows.saveDraft(project.id, draftVersion.number, draftVersion.document, draftVersion.revision, "x");
  const stored = (await pool.query("SELECT document FROM workflow_versions WHERE project_id = $1 AND number = $2", [project.id, draftVersion.number])).rows[0].document;
  const kept = stored.artifacts.find((a: { id: string }) => a.id === artifact.id);
  assert.deepEqual([kept.templateId, kept.version, kept.name, kept.sections], ["implementation-blueprint", artifact.version, undefined, undefined]);
  assert.deepEqual(stored.transitions, draftVersion.document.transitions);
}));

test("#163: one workflow holds the same template at two versions, each by reference", needsDatabase, () => withDatabase(async (pool) => {
  const { use } = await setup(pool);
  const born = (await use.templates.library()).versions.find((v) => v.id === "implementation-blueprint")!;
  const published = (await use.templates.publish({ id: born.id, type: "artifact", name: born.name, version: "9.0.0", text: born.text })).versions.find((v) => v.id === born.id && v.version === "9.0.0")!;
  const project = await use.projects.create({ name: "Shop", start: "template" }, "k", "test");
  const draftVersion = await use.workflows.createDraft(project.id, (await use.workflows.get(project.id)).document, 1, "x");
  const held = draftVersion.document.artifacts.find((a) => a.templateId === born.id)!;
  // As the inspector builds it: the content of the version picked, never the other version's.
  const newer = { ...held, id: "newer", version: "9.0.0", sections: headings(published.text), fieldRules: published.fieldRules };
  await use.workflows.saveDraft(project.id, draftVersion.number, { ...draftVersion.document, artifacts: [...draftVersion.document.artifacts, newer] }, draftVersion.revision, "x");
  const stored = (await pool.query("SELECT document FROM workflow_versions WHERE project_id = $1 AND number = $2", [project.id, draftVersion.number])).rows[0].document;
  assert.deepEqual(stored.artifacts.filter((a: { templateId?: string }) => a.templateId === born.id).map((a: { version: string }) => a.version), [held.version, "9.0.0"]);
  const read = await use.workflows.get(project.id, draftVersion.number);
  assert.deepEqual(read.document.artifacts.filter((a) => a.templateId === born.id).map((a) => [a.version, a.name]), [[held.version, born.name], ["9.0.0", born.name]]);
}));

test("#164: a workflow stores only the reference, keeps the version it pinned, and a refused save changes nothing", needsDatabase, () => withDatabase(async (pool) => {
  const { use } = await setup(pool);
  const pinned = DEFAULT_WORKFLOW.artifacts.find((a) => a.id === "implementation-blueprint")!.version;
  const born = (await use.templates.library()).versions.find((v) => v.id === "implementation-blueprint" && v.version === pinned)!;
  const project = await use.projects.create({ name: "Shop", start: "template" }, "k", "test");
  const draftVersion = await use.workflows.createDraft(project.id, (await use.workflows.get(project.id)).document, 1, "x");
  await use.templates.publish({ id: born.id, type: "artifact", name: born.name, version: "9.0.0", text: "**Newer**\nSay it." });

  const stored = async () => (await pool.query("SELECT revision, document FROM workflow_versions WHERE project_id = $1 AND number = $2", [project.id, draftVersion.number])).rows[0];
  const held = draftVersion.document.artifacts.find((a) => a.templateId === born.id)!;
  const kept = (await stored()).document.artifacts.find((a: { id: string }) => a.id === held.id);
  assert.deepEqual(Object.keys(kept).sort(), ["answers", "id", "templateId", "version"]);
  assert.equal(kept.version, born.version);

  // A restarted server reads the pinned version, though a newer one is in the library.
  const { use: restarted } = await setup(pool);
  const read = (await restarted.workflows.get(project.id, draftVersion.number)).document.artifacts.find((a) => a.id === held.id)!;
  assert.deepEqual([read.version, read.sections, read.fieldRules], [born.version, headings(born.text), born.fieldRules]);

  const before = await stored();
  for (const [patch, code] of [[{ version: "8.0.0" }, "template-missing"], [{ templateId: "nothing" }, "template-missing"], [{ sections: ["Edited"], fieldRules: undefined }, "template-content-changed"]] as const) {
    const artifacts = draftVersion.document.artifacts.map((a) => (a.id === held.id ? { ...a, ...patch } : a));
    await assert.rejects(use.workflows.saveDraft(project.id, draftVersion.number, { ...draftVersion.document, artifacts }, draftVersion.revision, "x"), { code, status: 422 });
  }
  assert.deepEqual(await stored(), before);
}));

const rules = { Goal: { requirement: "required" as const, instructions: "Say it." }, Proof: { requirement: "required_allow_none" as const, instructions: "Show it." }, Notes: { requirement: "optional" as const, instructions: "Explain." } };
const ruled = { ...draft, text: "**Goal**\nSay it.\n\n**Proof**\nShow it.\n\n**Notes**\nExplain.", fieldRules: rules, agentInstructions: "AUTHOR_ONLY_200" };
const COLUMNS_0026 = "id, version, type, name, body, field_rules, published_at";

test("#200: 0027 recovers the author instructions of the exact rows 0022 wrote, and changes nothing else", needsDatabase, () => withDatabase(async (pool) => {
  const before = await mkdtemp(path.join(tmpdir(), "nomos-mig-"));
  const all = path.join(import.meta.dirname, "..", "migrations");
  for (const file of await readdir(all)) if (file < "0027") await copyFile(path.join(all, file), path.join(before, file));
  await migrate(pool, before);
  await rm(before, { recursive: true });
  const rows = async () => (await pool.query(`SELECT ${COLUMNS_0026} FROM template_versions ORDER BY id, version`)).rows;
  await pool.query("UPDATE template_versions SET name = 'Renamed' WHERE id = 'implementation-blueprint'");
  await pool.query("UPDATE template_versions SET body = body || ' edited' WHERE id = 'validation-approval'");
  await pool.query("DELETE FROM template_versions WHERE id = 'story-readiness'");
  await pool.query("INSERT INTO template_versions (id, version, type, name, body, field_rules) VALUES ('mine', '1.0.0', 'artifact', 'Mine', '**One**\nx', '{}')");
  const old = await rows();
  await migrate(pool);
  await migrate(pool);
  assert.deepEqual(await rows(), old);
  const found = (await pool.query<{ id: string; version: string; text: string | null }>("SELECT id, version, agent_instructions AS text FROM template_versions")).rows;
  assert.deepEqual(found.filter((r) => r.text === null).map((r) => r.id).sort(), ["mine", "validation-approval"]);
  assert.equal(found.length, 21);
  assert.equal(found.filter((r) => r.text !== null).length, 19);
  assert.match(found.find((r) => r.id === "implementation-blueprint" && r.version === "1.4.2")!.text!, /Mandatory GPT preflight checklist/);
}));

test("#200: a new database holds what the shipped catalog says, instruction by instruction", needsDatabase, () => withDatabase(async (pool) => {
  const { use } = await setup(pool);
  const born = (await use.templates.library()).versions;
  assert.deepEqual(born.map((v) => [v.id, v.version, v.agentInstructions]).sort(), seedLibrary().versions.map((v) => [v.id, v.version, v.agentInstructions]).sort());
  assert.equal(born.filter((v) => v.agentInstructions).length, 21);
}));

test("#200: rules and instructions are published with the version, leave the older one alone and come back after a delete", needsDatabase, () => withDatabase(async (pool) => {
  const { use } = await setup(pool);
  const of = async (version: string) => (await use.templates.library()).versions.find((v) => v.id === draft.id && v.version === version)!;
  await use.templates.publish(ruled);
  const first = await of("2.0.0");
  assert.deepEqual([first.fieldRules, first.agentInstructions], [rules, "AUTHOR_ONLY_200"]);
  // An older client sends only the text: nothing it does not know about is lost.
  await use.templates.publish({ ...draft, version: "2.0.1", text: ruled.text });
  assert.deepEqual([(await of("2.0.1")).fieldRules, (await of("2.0.1")).agentInstructions], [rules, "AUTHOR_ONLY_200"]);
  await use.templates.publish({ ...ruled, version: "2.0.2", agentInstructions: "" });
  await use.templates.publish({ ...ruled, version: "2.0.3", agentInstructions: null });
  assert.deepEqual([(await of("2.0.2")).agentInstructions, (await of("2.0.3")).agentInstructions], ["", null]);
  assert.deepEqual(await of("2.0.0"), first);
  await assert.rejects(use.templates.publish({ ...ruled, version: "3.0.0", fieldRules: { Goal: rules.Goal } }), { code: "invalid-template" });
  assert.equal((await use.templates.library()).versions.filter((v) => v.id === draft.id && v.version === "3.0.0").length, 0);
  await use.templates.remove(draft.id, "2.0.0");
  const [item] = (await use.retention.get()).items;
  await use.retention.restore(item.key);
  assert.deepEqual(await of("2.0.0"), first);
}));

test("#200: the card tools hold a Task and a Story to the rules before anything is written", needsDatabase, () => withDatabase(async (pool) => {
  const { use, client } = await setup(pool);
  await use.templates.publish(ruled);
  await use.templates.publish({ ...ruled, id: "story-description", name: "Story Description" });
  const mcp = new Client({ name: "test", version: "1" });
  const [near, far] = InMemoryTransport.createLinkedPair();
  await Promise.all([createNomosServer([createTaigaConnector(client, await use.templates.cardContracts())], use).connect(far), mcp.connect(near)]);
  const good = "**Goal**\nreal\n\n**Proof**\nNone";
  const tools = (await mcp.listTools()).tools;
  for (const kind of ["tasks", "userstories"]) {
    const told = JSON.stringify(tools.find((t) => t.name === `taiga_${kind}_create`)!.inputSchema);
    assert.match(told, /Goal \(required, not None\).*Notes \(optional, may be left out\).*AUTHOR_ONLY_200/);
    const refused = await mcp.callTool({ name: `taiga_${kind}_create`, arguments: { project: 1, subject: "s", description: "**Goal**\nNone\n\n**Proof**\np" } });
    assert.match(JSON.stringify(refused), /cannot be None: Goal/);
    const made = await mcp.callTool({ name: `taiga_${kind}_create`, arguments: { project: 1, subject: "s", description: good } });
    assert.equal(made.isError, undefined, JSON.stringify(made));
    // A description update is held to the same rules, and a refused one changes nothing.
    const card = JSON.parse((made.content as { text: string }[])[0].text) as { id: number; version: number };
    const update = await mcp.callTool({ name: `taiga_${kind}_update`, arguments: { id: card.id, version: card.version, description: "**Goal**\nNone\n\n**Proof**\np" } });
    assert.match(JSON.stringify(update), /cannot be None: Goal/);
  }
}));

test("#200: with every section optional the card tools take an empty description", needsDatabase, () => withDatabase(async (pool) => {
  const { use, client } = await setup(pool);
  const text = "**Notes**\nn";
  const fieldRules = { Notes: { requirement: "optional" as const, instructions: "n" } };
  for (const id of ["task-description", "story-description"]) await use.templates.publish({ ...ruled, id, name: id, text, fieldRules });
  const mcp = new Client({ name: "test", version: "1" });
  const [near, far] = InMemoryTransport.createLinkedPair();
  await Promise.all([createNomosServer([createTaigaConnector(client, await use.templates.cardContracts())], use).connect(far), mcp.connect(near)]);
  for (const kind of ["tasks", "userstories"]) {
    const made = await mcp.callTool({ name: `taiga_${kind}_create`, arguments: { project: 1, subject: "s", description: "" } });
    assert.equal(made.isError, undefined, JSON.stringify(made));
    const card = JSON.parse((made.content as { text: string }[])[0].text) as { id: number; version: number };
    const update = await mcp.callTool({ name: `taiga_${kind}_update`, arguments: { id: card.id, version: card.version, description: "" } });
    assert.equal(update.isError, undefined, JSON.stringify(update));
  }
}));

test("#200: over HTTP a publication is 201, a taken number 409, a wrong rule 422, and two writers give one version", needsDatabase, () => withDatabase(async (pool) => {
  const { use } = await setup(pool);
  const server = createServer((req, res) => void handleApi(use, new URL(req.url!, "http://x").pathname, req, res));
  await new Promise<void>((done) => server.listen(0, done));
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/v1/templates`;
  const post = async (body: unknown) => (await fetch(`${url}/${draft.id}/versions`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } })).status;
  const count = async (version: string) => (await pool.query("SELECT 1 FROM template_versions WHERE id = $1 AND version = $2", [draft.id, version])).rowCount;
  const requirements = Object.fromEntries(Object.entries(rules).map(([name, rule]) => [name, rule.requirement]));
  const edit = (baseVersion: string, version: string, more: object = {}) => ({ baseVersion, version, text: ruled.text, requirements, agentInstructions: ruled.agentInstructions, ...more });
  try {
    const first = (await use.templates.version(draft.id)).version;
    assert.equal(await post(edit(first, "2.0.0")), 201);
    const read = await (await fetch(url)).json() as { versions: { id: string; version: string; agentInstructions: string | null; fieldRules: unknown }[] };
    const found = read.versions.find((v) => v.id === draft.id && v.version === "2.0.0")!;
    assert.deepEqual([found.agentInstructions, found.fieldRules], ["AUTHOR_ONLY_200", rules]);
    assert.equal(await post(edit(first, "2.0.0")), 409);
    assert.equal(await post(edit("2.0.0", "3.0.0", { requirements: { ...requirements, Extra: "required" } })), 422);
    for (const text of ["**__proto__**\nSay it.", "no heading"]) assert.equal(await post(edit("2.0.0", "3.0.0", { text, requirements: {} })), 422, text);
    assert.equal(await count("3.0.0"), 0);
    const twice = edit("2.0.0", "4.0.0", { agentInstructions: "Twice." });
    assert.deepEqual((await Promise.all([post(twice), post(twice)])).sort(), [201, 409]);
    assert.equal(await count("4.0.0"), 1);
    assert.equal(await post(edit("4.0.0", "5.0.0", { text: "**constructor**\nSay it.", requirements: { constructor: "optional" } })), 201);
    assert.equal(await count("5.0.0"), 1);
  } finally {
    server.close();
  }
}));

test("#200: a template deleted before the instructions existed comes back with them unknown", needsDatabase, () => withDatabase(async (pool) => {
  const { use } = await setup(pool);
  await use.templates.publish(ruled);
  await use.templates.remove(draft.id, "2.0.0");
  await pool.query("UPDATE deleted_items SET data = jsonb_set(data, '{versions,0}', (data->'versions'->0) - 'agent_instructions')");
  await use.retention.restore((await use.retention.get()).items[0].key);
  assert.equal((await use.templates.library()).versions.find((v) => v.id === draft.id && v.version === "2.0.0")!.agentInstructions, null);
}));
