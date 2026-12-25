import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { ARTIFACT_TEMPLATES, DEFAULT_WORKFLOW, TEMPLATE_CATALOG, LATEST_ARTIFACT_TEMPLATES, latestVersions, readTemplates } from "../src/index.ts";
import { TEMPLATE_FILES } from "../src/templates.gen.ts";

const seeds = {
  "library.json": JSON.stringify([{ type: "artifact", id: "a", name: "N", version: "1.0.0", sections: ["One"], fieldRules: {} }]),
  "default-project-v1.0.0.json": "{}",
  "default-workflow-v1.0.0.json": JSON.stringify({ artifacts: [{ id: "a", version: "1.0.0" }] }),
};

test("the default workflow takes its content from the library seed and keeps the reference", () => {
  assert.deepEqual(readTemplates(seeds).workflow, { artifacts: [{ id: "a", version: "1.0.0", templateId: "a", sections: ["One"], fieldRules: {} }] });
});

test("a bad or missing file fails and is named", () => {
  assert.throws(() => readTemplates({ ...seeds, "library.json": "[]" }), /artifact a@1.0.0 is missing/);
  assert.throws(() => readTemplates({}), /library.json is missing/);
  assert.throws(() => readTemplates({ ...seeds, "default-project-v1.0.0.json": "{" }), /default-project-v1.0.0.json: /);
});

test("the shipped catalog is complete and the default workflow is built from it", () => {
  assert.equal(TEMPLATE_CATALOG.filter((t) => t.type === "description").length, 3); // task-description 1.0.0 stays: a version never changes
  for (const a of DEFAULT_WORKFLOW.artifacts) assert.deepEqual(a.sections, ARTIFACT_TEMPLATES.find((t) => t.id === a.templateId && t.version === a.version)?.sections);
  for (const a of DEFAULT_WORKFLOW.artifacts) assert.deepEqual(Object.keys(a.fieldRules ?? {}).sort(), [...a.sections].sort());
});

test("templates have no files in the repository: the database holds them", () => {
  assert.equal(existsSync(path.resolve(import.meta.dirname, "../../../templates")), false);
});

test("the latest version of each template is the greatest by number, never by file name or order", () => {
  const of = (...list: [string, string][]) => latestVersions(list.map(([id, version]) => ({ id, version }))).map((t) => `${t.id}@${t.version}`);
  assert.deepEqual(of(["a", "2.0.0"], ["a", "1.4.2"]), ["a@2.0.0"]);
  assert.deepEqual(of(["a", "1.9.0"], ["a", "1.10.0"], ["b", "1.0.9"], ["b", "1.0.10"]), ["a@1.10.0", "b@1.0.10"]);
});

test("the selector offers one version of each shipped artifact template, the newest", () => {
  const ids = LATEST_ARTIFACT_TEMPLATES.map((t) => t.id);
  assert.deepEqual([...ids].sort(), [...new Set(ARTIFACT_TEMPLATES.map((t) => t.id))].sort());
  assert.equal(LATEST_ARTIFACT_TEMPLATES.find((t) => t.id === "implementation-blueprint")?.version, "1.4.2");
  assert.equal(LATEST_ARTIFACT_TEMPLATES.find((t) => t.id === "execution-handoff")?.version, "1.2.0");
});

test("#200: recovered instructions go only to the exact contract they were written for", () => {
  type Entry = { id: string; version: string; agentInstructions?: string | null; fieldRules: Record<string, { requirement: string; instructions: string }> };
  const of = (change: (t: Entry) => void) => {
    const library = JSON.parse(TEMPLATE_FILES["library.json"]) as Entry[];
    change(library.find((t) => t.id === "implementation-blueprint" && t.version === "1.4.2")!);
    return readTemplates({ ...TEMPLATE_FILES, "library.json": JSON.stringify(library) }).catalog.find((t) => t.id === "implementation-blueprint" && t.version === "1.4.2")!.agentInstructions;
  };
  assert.equal(readTemplates(TEMPLATE_FILES).catalog.filter((t) => t.agentInstructions).length, 21);
  assert.equal(of((t) => { t.fieldRules.Objective.requirement = "optional"; }), undefined);
  assert.equal(of((t) => { t.fieldRules.Extra = { requirement: "optional", instructions: "x" }; }), undefined);
  assert.equal(of((t) => { t.fieldRules.Objective.instructions += " "; }), undefined);
  assert.ok(of((t) => { t.fieldRules = Object.fromEntries(Object.entries(t.fieldRules).reverse().map(([name, r]) => [name, { instructions: r.instructions, requirement: r.requirement }])); }));
});
