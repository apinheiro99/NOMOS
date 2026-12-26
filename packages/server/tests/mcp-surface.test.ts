import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_TEMPLATE } from "@nomos/shared";
import { needsDatabase, withDatabase } from "./support/pg.ts";
import { caller, setup } from "./support/mcp.ts";

const GLOBAL_READS = ["nomos_list_connector_projects", "nomos_get_system_status", "nomos_list_agents", "nomos_list_templates", "nomos_get_template_usage", "nomos_get_retention", "nomos_get_project_template", "nomos_get_default_workflow", "nomos_get_notification_settings", "nomos_list_wakes"];
const PROJECT_READS: [string, object][] = [["nomos_list_workflow_versions", {}], ["nomos_get_activation_plan", { version: 1 }], ["nomos_list_story_statuses", {}], ["nomos_get_drift", {}], ["nomos_list_audit_events", {}]];
const GLOBAL_WRITES: [string, object][] = [
  ["nomos_create_template", { type: "artifact" }], ["nomos_revise_template", { id: "x", base_version: "1.0.0" }], ["nomos_rename_template", { id: "x", name: "n", from: "m" }], ["nomos_set_template_starts_round", { id: "x", starts_round: true }],
  ["nomos_delete_template", { id: "x" }], ["nomos_set_card_templates", { cards: { epic: null, story: null, task: null, issue: null } }], ["nomos_save_project_template", { revision: 1, template: DEFAULT_TEMPLATE }],
  ["nomos_set_retention", { days: 7 }], ["nomos_restore_deleted_item", { key: "x" }], ["nomos_clear_default_workflow", {}], ["nomos_save_notification_settings", { settings: { text: "a", assignedText: "b", textWait: 1, assignedEvery: 1 } }], ["nomos_send_test_wake", { agent_id: "x" }],
];

test("the new read tools answer from the real use cases, and a project read needs read permission", needsDatabase, () => withDatabase(async (pool) => {
  const { use, mine } = await setup(pool);
  const claude = await caller(use, "claude");
  for (const tool of GLOBAL_READS) assert.equal((await claude(tool)).failed, false, tool);
  for (const [tool, args] of PROJECT_READS) assert.equal((await claude(tool, { project_id: mine, ...args })).failed, false, tool);
  assert.deepEqual((await claude("nomos_get_retention")).body, await use.retention.get());
  const stranger = await caller(use, "Stranger");
  for (const [tool, args] of PROJECT_READS) assert.equal((await stranger(tool, { project_id: mine, ...args })).body.code, "unknown-actor", tool);
}));

test("only an agent that administers some project changes a global setting", needsDatabase, () => withDatabase(async (pool) => {
  const { use } = await setup(pool);
  const before = [await use.retention.get(), await use.notifications.settings(), await use.templates.library()];
  for (const [name, args, code] of [["gpt", {}, "permission-denied"], ["Stranger", {}, "permission-denied"], [undefined, {}, "actor-required"], [undefined, { actor: "Product Owner" }, "permission-denied"], ["gpt", { actor: "Claude" }, "not-you"]] as const) {
    const call = await caller(use, name);
    for (const [tool, input] of GLOBAL_WRITES) {
      assert.equal((await call(tool, { ...input, ...args })).body.code, code, `${name} ${tool}`);
    }
  }
  assert.deepEqual([await use.retention.get(), await use.notifications.settings(), await use.templates.library()], before);

  const claude = await caller(use, "claude");
  assert.equal((await claude("nomos_set_retention", { days: 7 })).body.days, 7);
  const settings = await use.notifications.settings();
  assert.equal((await claude("nomos_save_notification_settings", { settings: { ...settings, textWait: settings.textWait + 1 } })).body.textWait, settings.textWait + 1);
  const { revision, template } = (await claude("nomos_get_project_template")).body;
  assert.equal((await claude("nomos_save_project_template", { revision, template })).body.revision, revision + 1);
  assert.equal((await claude("nomos_save_project_template", { revision, template })).body.code, "revision-conflict");
  const published = await claude("nomos_create_template", { type: "artifact", name: "Note" });
  assert.equal(published.failed, false, JSON.stringify(published.body));
  const { id } = published.body;
  assert.equal((await claude("nomos_rename_template", { id, from: "Note", name: "Memo" })).failed, false);
  assert.equal((await claude("nomos_set_template_starts_round", { id, starts_round: true })).failed, false);
  assert.equal((await claude("nomos_delete_template", { id })).failed, false);
  const { items } = (await claude("nomos_get_retention")).body;
  assert.equal((await claude("nomos_restore_deleted_item", { key: items[0].key })).failed, false);
  assert.equal((await claude("nomos_set_card_templates", { cards: (await use.templates.library()).cards })).failed, false);
  assert.equal((await claude("nomos_clear_default_workflow")).body, null);
  assert.equal((await claude("nomos_send_test_wake", { agent_id: "x" })).body.code, "notifier-not-found");
  // Arguments that do not match the schema never reach the use case.
  assert.equal((await claude("nomos_set_retention", { days: -1 })).failed, true);
  assert.equal((await use.retention.get()).days, 7);
}));

test("a project write needs the administrator of that project", needsDatabase, () => withDatabase(async (pool) => {
  const { use, mine, other } = await setup(pool);
  const claude = await caller(use, "claude");
  const writes = (project_id: string): [string, object][] => [["nomos_set_default_workflow", { project_id, version: 1 }], ["nomos_settle_execution", { project_id, event_id: "1", outcome: "failed", note: "seen", idempotency_key: "k" }]];
  for (const [tool, args] of writes(other)) assert.equal((await claude(tool, args)).body.code, "permission-denied", tool);
  assert.equal(await use.workflows.getDefault(), null);
  await use.activations.activate(mine, 1, 1, "a", "test");
  assert.equal((await claude("nomos_set_default_workflow", { project_id: mine, version: 1 })).body.number, 1);
  assert.equal((await claude("nomos_settle_execution", { project_id: mine, event_id: "999999", outcome: "failed", note: "seen", idempotency_key: "k" })).body.code, "event-not-found");
}));
