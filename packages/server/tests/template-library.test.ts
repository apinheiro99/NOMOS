import assert from "node:assert/strict";
import { copyFile, mkdtemp, readdir, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { TEMPLATE_CATALOG } from "@nomos/shared";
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
    assert.equal((await send("POST", "/templates", draft)).status, 201);
    assert.equal((await send("POST", "/templates", draft)).status, 409);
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

test("a saved workflow keeps the reference it names: not the twin of its content, and no copy when name or body differ", needsDatabase, () => withDatabase(async (pool) => {
  const { use } = await setup(pool);
  const project = await use.projects.create({ name: "P", start: "template" }, "k", "test");
  const draft = await use.workflows.createDraft(project.id, (await use.workflows.get(project.id)).document, 1, "x");
  const [first, ...others] = draft.document.artifacts;
  await twin(pool, first.templateId!, first.version, "aaa-twin");
  const changed = { ...draft.document, artifacts: [{ ...first, name: "Renamed here", sections: ["Edited"], fieldRules: { Edited: { requirement: "required" as const, instructions: "x" } } }, ...others] };
  const saved = await use.workflows.saveDraft(project.id, draft.number, changed, draft.revision, "x");
  const kept = (await pool.query("SELECT document->'artifacts'->0 AS a FROM workflow_versions WHERE number = $1", [draft.number])).rows[0].a;
  assert.deepEqual([kept.templateId, kept.version, kept.name, kept.sections, kept.fieldRules], [first.templateId, first.version, undefined, undefined, undefined]);
  assert.equal(saved.document.artifacts[0].name, first.name);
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
  const withOwn = { ...document, artifacts: [...document.artifacts, { id: "own", templateId: "own", name: "Own", version: "1.0.0", startsRound: false, answers: [], sections: ["One"], fieldRules: { One: { requirement: "required" as const, instructions: "Say it." } } }] };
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
