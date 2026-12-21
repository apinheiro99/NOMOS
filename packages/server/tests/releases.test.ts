import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { emptyWorkflow } from "@nomos/shared";
import { migrate } from "../dist/db/migrate.js";
import { parseNomosHttpConfig, startNomosHttpServer } from "../dist/http.js";
import { createNomosServer } from "../dist/server.js";
import { createUseCases } from "../dist/use-cases.js";
import { mcpCaller } from "./support/mcp.ts";
import { needsDatabase, withDatabase } from "./support/pg.ts";
import { fakeTaiga } from "./support/taiga.ts";

const imported = { name: "Site", connectorProject: "1", start: "import" };

test("publish: the number only goes up, a published version never changes and can be put in force again later", needsDatabase, () => withDatabase(async (pool) => {
  await migrate(pool);
  const use = createUseCases(pool, fakeTaiga().source);
  const { id } = await use.projects.create(imported, "k", "test");
  await assert.rejects(use.workflows.publish(id, 1, "1.0", 1, "test"), { code: "invalid-release" });
  const one = await use.workflows.publish(id, 1, "1.0.0", 1, "test");
  assert.deepEqual([one.status, one.release], ["published", "1.0.0"]);
  await assert.rejects(use.workflows.saveDraft(id, 1, one.document, one.revision, "test"), { code: "version-immutable" });
  await assert.rejects(use.workflows.publish(id, 1, "2.0.0", 1, "test"), { code: "version-immutable" });
  const two = await use.workflows.createDraft(id, one.document, 1, "test");
  assert.equal(two.release, null);
  await assert.rejects(use.workflows.publish(id, 2, "1.0.0", 1, "test"), { code: "release-not-higher" });
  await assert.rejects(use.workflows.publish(id, 2, "1.1.0", 9, "test"), { code: "revision-conflict" });
  await use.workflows.publish(id, 2, "1.1.0", 1, "test");
  assert.equal((await use.activations.activate(id, 2, 1, "a", "test")).status, "active");
  await assert.rejects(use.activations.activate(id, 2, 1, "b", "test"), { code: "version-in-force" });
  assert.equal((await use.activations.activate(id, 1, 1, "c", "test")).release, "1.0.0");
  assert.equal((await use.activations.activate(id, 2, 1, "d", "test")).release, "1.1.0");
  // A draft put in force without being published gets the next number.
  await use.workflows.createDraft(id, one.document, 2, "test");
  assert.equal((await use.activations.activate(id, 3, 1, "e", "test")).release, "1.2.0");
}));

test("publish refuses a version with errors, lists them and leaves it a draft", needsDatabase, () => withDatabase(async (pool) => {
  await migrate(pool);
  const use = createUseCases(pool, fakeTaiga().source);
  const { id } = await use.projects.create(imported, "k", "test");
  const { document } = await use.workflows.get(id, 1);
  const broken = await use.workflows.createDraft(id, { ...document, states: document.states.map((s) => ({ ...s, initial: false })) }, 1, "test");
  await assert.rejects(use.workflows.publish(id, broken.number, "1.0.0", 1, "test"), { code: "workflow-invalid", message: /Choose the initial State/ });
  assert.deepEqual([(await use.workflows.get(id, broken.number)).status, (await use.workflows.get(id, broken.number)).release], ["draft", null]);
}));

test("publish through the API and MCP", needsDatabase, () => withDatabase(async (pool) => {
  await migrate(pool);
  const use = createUseCases(pool, fakeTaiga().source);
  const { id } = await use.projects.create(imported, "k", "test");
  const http = await startNomosHttpServer(parseNomosHttpConfig({ NOMOS_HTTP_PORT: "0" }), () => createNomosServer(), undefined, use);
  const origin = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  try {
    const answer = await fetch(`${origin}/api/v1/projects/${id}/workflow-versions/1/publish`, { method: "POST", headers: { origin, "content-type": "application/json", "if-match": '"1"' }, body: JSON.stringify({ release: "1.0.0" }) });
    assert.deepEqual([answer.status, (await answer.json()).release], [200, "1.0.0"]);
  } finally {
    http.close();
  }
  const { revision, ...directory } = await use.actors.get(id);
  await use.actors.save(id, { ...directory, actors: [{ id: "a", name: "Ana", kind: "agent", account: "ana", permissions: ["administrator"] }] }, revision, "test");
  const call = await mcpCaller(use);
  const draft = await call("nomos_create_draft", { project_id: id, actor: "Ana" });
  const published = await call("nomos_publish_workflow", { project_id: id, actor: "Ana", version: draft.number, revision: 1, release: "1.1.0" });
  assert.deepEqual([published.status, published.release], ["published", "1.1.0"]);
}));

test("a project without a Stories flow gets the default one in a new draft, once; nothing else changes", needsDatabase, () => withDatabase(async (pool) => {
  await migrate(pool);
  const use = createUseCases(pool, fakeTaiga().source);
  const { id } = await use.projects.create(imported, "k", "test");
  // As projects were before Stories were governed: Tasks only, and in force.
  const [born] = await use.workflows.versions(id);
  const tasksOnly = { ...born.document, states: born.document.states.filter((s) => s.itemType === "task") };
  await pool.query("UPDATE workflow_versions SET document = $1", [JSON.stringify(tasksOnly)]);
  await use.activations.activate(id, 1, 1, "a", "test");
  const blank = await use.projects.create({ name: "Empty", connectorProject: "2", start: "blank" }, "k2", "test");
  const statuses = async () => [{ id: "s1", name: "Ready", closed: false }];
  await use.workflows.addStoryFlows(statuses);
  await use.workflows.addStoryFlows(statuses);
  const [draft, active, ...rest] = await use.workflows.versions(id);
  assert.equal(rest.length, 0);
  assert.deepEqual([draft.status, draft.basedOn, active.status, active.document], ["draft", 1, "active", tasksOnly]);
  const stories = draft.document.states.filter((s) => s.itemType === "story");
  assert.deepEqual(stories.map((s) => s.name), ["Ready", "In Progress", "Validation", "Human Decision", "Done", "Cancelled"]);
  assert.deepEqual(stories.map((s) => s.connectorStatus), ["s1", null, null, null, null, null]);
  assert.ok(draft.document.artifacts.some((a) => a.id === "story-readiness"));
  assert.deepEqual((await use.workflows.get(blank.id)).document, emptyWorkflow());
}));

test("migration 0020 numbers what was in force and leaves drafts without a number", needsDatabase, () => withDatabase(async (pool) => {
  const all = path.resolve(import.meta.dirname, "../migrations");
  const before = mkdtempSync(path.join(tmpdir(), "nomos-migrations-"));
  cpSync(all, before, { recursive: true });
  for (const file of readdirSync(before)) if (file >= "0020") rmSync(path.join(before, file));
  await migrate(pool, before);
  const { rows: [{ id }] } = await pool.query("INSERT INTO projects (name) VALUES ('old') RETURNING id");
  for (const [number, status] of [[1, "archived"], [2, "active"], [3, "draft"]]) await pool.query("INSERT INTO workflow_versions (project_id, number, status, author, document) VALUES ($1, $2, $3, 'x', '{}')", [id, number, status]);
  await migrate(pool);
  assert.deepEqual((await pool.query("SELECT release FROM workflow_versions ORDER BY number")).rows.map((r) => r.release), ["1.0.0", "1.1.0", null]);
}));

test("delete removes a version for good, except the one in force and the default of new projects; history keeps reading", needsDatabase, () => withDatabase(async (pool) => {
  await migrate(pool);
  const use = createUseCases(pool, fakeTaiga().source);
  const { id } = await use.projects.create(imported, "k", "test");
  const one = await use.workflows.publish(id, 1, "1.0.0", 1, "test");
  await use.activations.activate(id, 1, 1, "a", "test");
  for (const [number, release] of [[2, "1.1.0"], [3, "1.2.0"]] as const) {
    await use.workflows.createDraft(id, one.document, 1, "test");
    await use.workflows.publish(id, number, release, 1, "test");
  }
  await use.activations.activate(id, 2, 1, "b", "test");
  await use.workflows.setDefault(id, 3, "test");
  await assert.rejects(use.workflows.deleteVersion(id, 2, "test"), { code: "version-in-force" });
  await assert.rejects(use.workflows.deleteVersion(id, 3, "test"), { code: "version-default" });
  const before = (await use.audit.list(id, {})).items;

  // Version 1 was in force: it goes, and so does its row.
  assert.equal((await use.workflows.deleteVersion(id, 1, "test")).release, "1.0.0");
  assert.equal((await pool.query("SELECT 1 FROM workflow_versions WHERE number = 1")).rowCount, 0);
  assert.deepEqual((await use.workflows.versions(id)).map((v) => [v.number, v.basedOn]), [[3, null], [2, null]]);
  const after = (await use.audit.list(id, {})).items;
  assert.deepEqual(after.slice(1), before);
  assert.equal(after[0].summary, "Workflow 1.0.0 deleted");
}));
