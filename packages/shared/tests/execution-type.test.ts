import assert from "node:assert/strict";
import test from "node:test";
import { ActorDirectory, DEFAULT_ACTOR, ExecutionType, defaultActorId, descriptionContract, descriptionProblem, emptyDirectory, executionTypeOf, simulate, type WorkflowDocument } from "../src/index.ts";

const directory = (patch: Partial<ActorDirectory> = {}): ActorDirectory => ({
  ...emptyDirectory(),
  actors: [
    { id: "claude", name: "Claude", kind: "agent", account: "c", permissions: ["read", "execute"] },
    { id: "gpt", name: "GPT", kind: "agent", account: "g", permissions: ["read", "execute"] },
  ],
  defaults: { story: "gpt", task: "gpt", issue: "gpt" },
  executionDefaults: { Implementation: "claude", Investigation: "gpt", Documentation: "gpt", Operation: "gpt" },
  ...patch,
});

test("there are exactly four Execution Types and Validation is not one", () => {
  assert.deepEqual(ExecutionType.options, ["Implementation", "Investigation", "Documentation", "Operation"]);
  assert.equal(ExecutionType.safeParse("Validation").success, false);
});

test("a directory saved before Execution Types existed still reads, with nobody for each type", () => {
  const old: Partial<ActorDirectory> = directory();
  delete old.executionDefaults;
  assert.deepEqual(ActorDirectory.parse(old).executionDefaults, { Implementation: null, Investigation: null, Documentation: null, Operation: null });
  assert.equal(ActorDirectory.safeParse({ ...old, executionDefaults: { Validation: "gpt" } }).success, false);
});

test("a Task takes the actor of its Execution Type; with none, Stories, Issues and the type fall back to the item type", () => {
  const d = directory();
  assert.equal(defaultActorId(d, "task", "Implementation"), "claude");
  for (const t of ["Investigation", "Documentation", "Operation"] as const) assert.equal(defaultActorId(d, "task", t), "gpt");
  assert.equal(defaultActorId(d, "task", null), "gpt");
  assert.equal(defaultActorId(d, "task"), "gpt");
  assert.equal(defaultActorId(directory({ executionDefaults: { Implementation: null, Investigation: null, Documentation: null, Operation: null } }), "task", "Implementation"), "gpt");
  assert.equal(defaultActorId(d, "story", "Implementation"), "gpt");
  assert.equal(defaultActorId(directory({ defaults: { story: "claude", task: "gpt", issue: null } }), "issue", "Implementation"), null);
});

const doc = {
  schemaVersion: 1, artifacts: [], cardSections: ["Purpose"], settings: { maxActiveTasks: null, taskSelection: "FIRST" },
  states: [
    { id: "a", itemType: "task", name: "A", color: "#000000", initial: true, terminal: false, active: false, connectorStatus: "a" },
    { id: "b", itemType: "task", name: "B", color: "#000000", initial: false, terminal: true, active: false, connectorStatus: "b" },
  ],
  transitions: [{ from: "a", to: "b", guards: [], effects: [{ pill: "assign-actor", version: 1, params: { actor: DEFAULT_ACTOR } }] }],
} as unknown as WorkflowDocument;

test("the simulation assigns the default actor of the Execution Type, like the real move", () => {
  const ask = { stateId: "a", toId: "b", actorId: "gpt", itemType: "task", ownerId: "gpt" } as const;
  assert.match(simulate(doc, directory(), { ...ask, executionType: "Implementation" }).steps.at(-1)!.detail, /Claude/);
  assert.match(simulate(doc, directory(), { ...ask, executionType: "Operation" }).steps.at(-1)!.detail, /GPT/);
  assert.match(simulate(doc, directory(), ask).steps.at(-1)!.detail, /GPT/);
});

const TASK = ["Execution Type", "Purpose", "Context", "What to do", "Deliverables", "Acceptance / Evidence", "TDD Strategy", "Do not", "Dependencies", "Documentation", "Execution Notes"];
const make = (type: string | null, sections = TASK) => sections.map((s) => `**${s}**\n${s === "Execution Type" ? type : `Text of ${s}.`}`).join("\n\n");

test("a Task description names exactly one valid Execution Type, first", () => {
  assert.deepEqual(descriptionContract("task"), TASK);
  for (const t of ExecutionType.options) assert.equal(descriptionProblem("task", make(t)), null);
  for (const bad of ["Validation", "implementation", "Implementation, Operation", "Implementation\nOperation", "Implementation.", "None"]) assert.match(descriptionProblem("task", make(bad))!, /Execution Type/, bad);
  assert.match(descriptionProblem("task", make(null, TASK.slice(1)))!, /missing: Execution Type/);
});

test("the Execution Type is read from the card; a card without one has none", () => {
  assert.equal(executionTypeOf(make("Documentation")), "Documentation");
  assert.equal(executionTypeOf(make("Documentation").replaceAll("\n", "\r\n")), "Documentation");
  assert.equal(executionTypeOf(make("Validation")), null);
  assert.equal(executionTypeOf(make(null, TASK.slice(1))), null);
  assert.equal(executionTypeOf(`**Purpose**\nx\n\`\`\`\n**Execution Type**\nOperation\n\`\`\``), null);
});
