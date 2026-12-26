import assert from "node:assert/strict";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createNomosServer } from "../dist/server.js";
import type { UseCases } from "../dist/use-cases.js";
import { caller, setup } from "./support/mcp.ts";
import { needsDatabase, withDatabase } from "./support/pg.ts";

test("the advertised schema of a State color takes upper and lower case hex", async () => {
  const client = new Client({ name: "test", version: "1" });
  const [near, far] = InMemoryTransport.createLinkedPair();
  await Promise.all([createNomosServer([], {} as UseCases).connect(far), client.connect(near)]);
  const tool = (await client.listTools()).tools.find((t) => t.name === "nomos_save_draft")!;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- JSON Schema
  const pattern = new RegExp((tool.inputSchema.properties as any).document.properties.states.items.properties.color.pattern);
  for (const color of ["#AABB0F", "#aabb0f"]) assert.match(color, pattern);
  assert.doesNotMatch("#aabbg0", pattern);
});

test("an agent creates, edits, reads back and duplicates a template without choosing an id or a version", needsDatabase, () => withDatabase(async (pool) => {
  const { use } = await setup(pool);
  const claude = await caller(use, "claude");

  const created = (await claude("nomos_create_template", { type: "artifact" })).body;
  assert.equal(created.version, "1.0.0");
  assert.equal(created.name, "New template");
  assert.equal((await claude("nomos_create_template", { type: "artifact" })).body.name, "New template 2");

  const changes = { id: created.id, base_version: "1.0.0", text: "**Goal**\nSay the goal.\n\n**Proof**\nShow it.", agent_instructions: "Be brief.", requirements: { Goal: "required" } };
  const preview = (await claude("nomos_preview_template", changes)).body;
  assert.deepEqual([preview.changed, preview.version], [true, "1.1.0"]);
  assert.deepEqual(preview.fieldRules.Goal, { requirement: "required", instructions: "Say the goal." });
  assert.equal((await use.templates.library()).versions.filter((v) => v.id === created.id).length, 1, "a preview publishes nothing");

  const revised = (await claude("nomos_revise_template", changes)).body;
  assert.deepEqual([revised.version, revised.agentInstructions, revised.fieldRules.Goal.requirement], ["1.1.0", "Be brief.", "required"]);
  assert.equal((await claude("nomos_revise_template", changes)).body.code, "template-version-moved", "an edit of a version that is no longer the newest");

  // Only the wording: what was chosen and written stays, and the number says so.
  const reworded = (await claude("nomos_revise_template", { id: created.id, base_version: "1.1.0", text: "**Goal**\nName the goal.\n\n**Proof**\nShow it." })).body;
  assert.deepEqual([reworded.version, reworded.agentInstructions, reworded.fieldRules.Goal.requirement, reworded.fieldRules.Goal.instructions], ["1.1.1", "Be brief.", "required", "Name the goal."]);
  assert.equal((await claude("nomos_revise_template", { id: created.id, base_version: "1.1.1" })).body.code, "template-unchanged");

  // The screen's policy: only a change of headings is minor; a requirement alone is a patch.
  const ruled = (await claude("nomos_preview_template", { id: created.id, base_version: "1.1.1", requirements: { Proof: "required" } })).body;
  assert.deepEqual([ruled.changed, ruled.version, ruled.level], [true, "1.1.2", "patch"]);

  // A number typed by hand, as on the screen: previewed and published as given, refused when not above the newest.
  const typed = { id: created.id, base_version: "1.1.1", requirements: { Proof: "required" } };
  for (const [version, code] of [["1.0.5", "template-version-taken"], ["1.1.1", "template-version-taken"], ["two", "invalid-template"]]) {
    for (const tool of ["nomos_preview_template", "nomos_revise_template"]) assert.equal((await claude(tool, { ...typed, version })).body.code, code, `${tool} ${version}`);
  }
  assert.equal((await use.templates.library()).versions.filter((v) => v.id === created.id).length, 3, "a refused number publishes nothing");
  assert.equal((await claude("nomos_preview_template", { ...typed, version: "2.5.0" })).body.version, "2.5.0");
  assert.equal((await claude("nomos_preview_template", typed)).body.version, "1.1.2", "without one NOMOS still calculates it");

  const historical = (await claude("nomos_get_template", { id: created.id, version: "1.1.0" })).body;
  assert.deepEqual(historical, revised);
  assert.deepEqual((await claude("nomos_get_template", { id: created.id })).body, reworded);
  assert.equal((await claude("nomos_get_template", { id: created.id, version: "7.0.0" })).body.code, "template-not-found");
  assert.deepEqual((await claude("nomos_search_templates", { query: "name the GOAL" })).body.map((t: { id: string }) => t.id), [created.id]);

  const copy = (await claude("nomos_create_template", { type: "artifact", from: { id: created.id, version: "1.1.0" } })).body;
  assert.notEqual(copy.id, created.id);
  assert.deepEqual([copy.version, copy.text, copy.agentInstructions, copy.fieldRules], ["1.0.0", revised.text, revised.agentInstructions, revised.fieldRules]);

  const invalid = await claude("nomos_revise_template", { id: created.id, base_version: "1.1.1", text: "no heading" });
  assert.equal(invalid.body.code, "invalid-template");

  const gpt = await caller(use, "gpt");
  const before = await use.templates.library();
  for (const [tool, args] of [["nomos_create_template", { type: "artifact" }], ["nomos_revise_template", { id: created.id, base_version: "1.1.1", agent_instructions: "x" }]] as const)
    assert.equal((await gpt(tool, args)).body.code, "permission-denied", tool);
  assert.deepEqual(await use.templates.library(), before);
}));

test("a draft names a template version and the server fills in what it says", needsDatabase, () => withDatabase(async (pool) => {
  const { use, mine } = await setup(pool);
  const claude = await caller(use, "claude");
  const draft = (await claude("nomos_create_draft", { project_id: mine })).body;
  const artifact = draft.document.artifacts.find((a: { templateId?: string }) => a.templateId);
  const newest = (await claude("nomos_get_template", { id: artifact.templateId })).body;
  const next = (await claude("nomos_revise_template", { id: newest.id, base_version: newest.version, text: `${newest.text}\n\n**Extra**\nSay more.`, agent_instructions: "Be brief." })).body;
  const at = { project_id: mine, version: draft.number };

  const updated = (await claude("nomos_set_draft_template", { ...at, revision: draft.revision, artifact_id: artifact.id, template: { id: next.id, version: next.version } })).body;
  const held = updated.document.artifacts.find((a: { id: string }) => a.id === artifact.id);
  assert.deepEqual([held.version, held.agentInstructions, held.fieldRules, held.answers], [next.version, "Be brief.", next.fieldRules, artifact.answers]);
  assert.deepEqual((await claude("nomos_get_workflow", at)).body.document, updated.document);

  const stale = await claude("nomos_set_draft_template", { ...at, revision: draft.revision, artifact_id: artifact.id, template: { id: next.id, version: next.version } });
  assert.equal(stale.body.code, "revision-conflict");
  const missing = await claude("nomos_set_draft_template", { ...at, revision: updated.revision, template: { id: next.id, version: "99.0.0" } });
  assert.equal(missing.body.code, "template-missing");

  const own = (await claude("nomos_create_template", { type: "artifact", name: "Note" })).body;
  const added = (await claude("nomos_set_draft_template", { ...at, revision: updated.revision, template: { id: own.id, version: own.version } })).body;
  const entry = added.document.artifacts.find((a: { templateId?: string }) => a.templateId === own.id);
  assert.equal(entry.name, "Note");
  const removed = (await claude("nomos_set_draft_template", { ...at, revision: added.revision, artifact_id: entry.id, template: null })).body;
  assert.ok(!removed.document.artifacts.some((a: { id: string }) => a.id === entry.id));

  const used = await claude("nomos_set_draft_template", { ...at, revision: removed.revision, artifact_id: artifact.id, template: null });
  assert.equal(used.body.code, "artifact-in-use", "a rule that asks for it keeps it");
  const gpt = await caller(use, "gpt");
  assert.equal((await gpt("nomos_set_draft_template", { ...at, revision: removed.revision, artifact_id: artifact.id, template: null })).body.code, "permission-denied");
  assert.equal((await use.workflows.get(mine, draft.number)).revision, removed.revision);
}));
