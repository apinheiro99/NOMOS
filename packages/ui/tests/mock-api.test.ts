import assert from "node:assert/strict";
import test from "node:test";
import { WorkflowVersion, hasErrors, validateWorkflow } from "@nomos/shared";
import { scenarioFrom } from "../src/api/create-api.ts";
import { createMockApi } from "../src/api/mock-api.ts";
import { isConflict } from "../src/api/nomos-api.ts";
import { parseRoute, hrefTo } from "../src/router.ts";
import { apiContract } from "./api-contract.ts";

apiContract("MockApi", () => createMockApi());

test("fixtures obey the shared schemas, and every project with States can be activated", async () => {
  const api = createMockApi();
  for (const p of await api.projects.list()) {
    for (const v of await api.workflows.versions(p.id)) {
      WorkflowVersion.parse(v);
      const problems = validateWorkflow(v.document, { capabilities: p.capabilities, statuses: (await api.projects.statuses(p.id)).map((s) => s.id), actors: (await api.actors.get(p.id)).actors.map((a) => a.id) });
      assert.equal(hasErrors(problems), v.document.states.length === 0, `${p.name} v${v.number}: ${JSON.stringify(problems)}`);
    }
  }
});

test("what the mock returns is a copy: changing it does not change the data", async () => {
  const api = createMockApi();
  (await api.projects.list())[0].name = "hacked";
  assert.notEqual((await api.projects.list())[0].name, "hacked");
});

test("scenarios: error rejects, conflict refuses only the first save, unknown names are no scenario", async () => {
  await assert.rejects(createMockApi("error").projects.list());
  const api = createMockApi("conflict");
  const [draft] = await api.workflows.versions("empty");
  const error = await api.workflows.saveDraft("empty", draft.number, draft.document, draft.revision).catch((e: unknown) => e);
  assert.ok(isConflict(error));
  await api.workflows.saveDraft("empty", draft.number, draft.document, error.problem.revision!);
  assert.equal(scenarioFrom("?scenario=slow"), "slow");
  assert.equal(scenarioFrom("?scenario=nope"), null);
});

test("an uncertain effect is settled once", async () => {
  const api = createMockApi();
  const [event] = (await api.audit.list("gpt-only", { result: "uncertain" })).items;
  const settled = await api.audit.resolve("gpt-only", event.id, "failed", "Checked in Taiga", "k1");
  assert.equal(settled.resolution?.outcome, "failed");
  await assert.rejects(api.audit.resolve("gpt-only", event.id, "succeeded", "again", "k2"));
});

test("routes survive ids that need escaping", () => {
  assert.deepEqual(parseRoute(hrefTo("workflow", "a/b c")), { page: "workflow", projectId: "a/b c", version: null });
  assert.deepEqual(parseRoute(hrefTo("workflow", "a/b c", 3)), { page: "workflow", projectId: "a/b c", version: 3 });
  assert.deepEqual(parseRoute(""), { page: "", projectId: null, version: null });
});
