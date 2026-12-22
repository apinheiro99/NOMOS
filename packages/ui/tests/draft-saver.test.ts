import assert from "node:assert/strict";
import test from "node:test";
import type { WorkflowDocument } from "@nomos/shared";
import { createMockApi } from "../src/api/mock-api.ts";
import type { NomosApi } from "../src/api/nomos-api.ts";
import { DraftSaver, type SaveStatus } from "../src/workflow/draft-saver.ts";

async function setup(api = createMockApi(), projectId = "empty") {
  const [version] = await api.workflows.versions(projectId);
  const seen: SaveStatus[] = [];
  const saver = new DraftSaver({ api: api.workflows, projectId, version, onChange: (s) => seen.push(s), delayMs: 1, retryMs: 1 });
  return { api, saver, seen, version, projectId };
}
const limit = (doc: WorkflowDocument, maxActiveTasks: number): WorkflowDocument => ({ ...doc, settings: { ...doc.settings, maxActiveTasks } });
const stored = async (api: NomosApi, projectId: string) => (await api.workflows.versions(projectId)).map((v) => v.document.settings.maxActiveTasks);

test("changes made while a save is running are saved too, in order", async () => {
  const { api, saver, seen, version, projectId } = await setup();
  saver.push(limit(version.document, 2));
  const running = saver.flush();
  saver.push(limit(version.document, 3));
  await running;
  assert.deepEqual(await stored(api, projectId), [3]);
  assert.equal(seen.at(-1), "saved");
});

test("going back to what is already saved does not write", async () => {
  const { saver, seen, version } = await setup();
  saver.push(version.document);
  assert.deepEqual(seen, []);
});

test("while offline the work stays pending and is saved when the server returns", async () => {
  const { api, saver, seen, version, projectId } = await setup();
  const { saveDraft } = api.workflows;
  let down = true;
  api.workflows.saveDraft = (...args) => (down ? Promise.reject(new TypeError("fetch failed")) : saveDraft(...args));
  saver.push(limit(version.document, 5));
  await saver.flush();
  assert.equal(seen.at(-1), "offline");
  down = false;
  await saver.flush();
  assert.equal(seen.at(-1), "saved");
  assert.deepEqual(await stored(api, projectId), [5]);
});

test("a conflict stops saving, keeps later edits and can become a new draft without touching the other one", async () => {
  const { api, saver, seen, version, projectId } = await setup(createMockApi("conflict"));
  saver.push(limit(version.document, 5));
  await saver.flush();
  saver.push(limit(version.document, 6));
  await saver.flush();
  assert.equal(seen.at(-1), "conflict");
  assert.deepEqual(await stored(api, projectId), [1]);
  await saver.keepAsNewDraft();
  assert.equal(seen.at(-1), "saved");
  assert.deepEqual(await stored(api, projectId), [6, 1]);
});

test("a draft deleted elsewhere keeps the work, which becomes a new draft", async () => {
  const { api, saver, seen, version, projectId } = await setup();
  await api.workflows.createDraft(projectId, version.document, version.number);
  await api.workflows.deleteVersion(projectId, version.number);
  saver.push(limit(version.document, 5));
  await saver.flush();
  assert.equal(seen.at(-1), "conflict");
  await saver.keepAsNewDraft();
  assert.equal(seen.at(-1), "saved");
  assert.equal((await stored(api, projectId))[0], 5);
});

test("editing an active version starts a new draft and leaves the active one alone", async () => {
  const api = createMockApi();
  const active = (await api.workflows.versions("gpt-only")).find((v) => v.status === "active")!;
  const saver = new DraftSaver({ api: api.workflows, projectId: "gpt-only", version: active, onChange: () => undefined });
  saver.push(limit(active.document, 9));
  await saver.flush();
  const versions = await api.workflows.versions("gpt-only");
  assert.deepEqual([versions[0].number, versions[0].status, versions[0].basedOn, versions[0].document.settings.maxActiveTasks], [4, "draft", active.number, 9]);
  assert.equal(versions.find((v) => v.number === active.number)?.document.settings.maxActiveTasks, 1);
});
