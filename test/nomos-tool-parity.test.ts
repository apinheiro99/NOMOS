import assert from "node:assert/strict";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createTaigaMcpServer } from "../dist/server.js";
import { createNomosServer } from "../dist/nomos/server.js";
import { createTaigaConnector } from "../dist/nomos/connectors/taiga/connector.js";

const EXPECTED_REMOVED = [
  "taiga_assignees_backfill",
  "taiga_continuation_ack",
  "taiga_continuations_pending",
  "taiga_governance_status",
  "taiga_human_decision_resolve",
  "taiga_milestones_close",
  "taiga_milestones_confirm_merge",
  "taiga_milestones_prepare_close",
  "taiga_project_apply_profile",
  "taiga_task_workflow_state",
  "taiga_workflow_request_answer",
  "taiga_workflow_request_create",
  "taiga_workflow_template",
  "taiga_workflow_transition",
];

async function names(server) {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "nomos-parity", version: "1" });
  await Promise.all([server.connect(a), client.connect(b)]);
  const out = (await client.listTools()).tools.map((tool) => tool.name).sort();
  await client.close();
  return out;
}

test("NOMOS Taiga tool parity differs from the 257-tool legacy catalog only by explicitly retired workflow tools", async () => {
  const legacy = await names(createTaigaMcpServer({}));
  const nomos = await names(createNomosServer([createTaigaConnector({})]));
  const old = new Set(legacy);
  const current = new Set(nomos);
  assert.equal(legacy.length, 257);
  assert.equal(nomos.length, 244);
  assert.deepEqual(legacy.filter((name) => !current.has(name)), EXPECTED_REMOVED);
  assert.deepEqual(nomos.filter((name) => !old.has(name)), ["nomos_info"]);
});
