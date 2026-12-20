import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_ACTOR, DEFAULT_TEMPLATE, DEFAULT_WORKFLOW, ExecutionType, defaultActorId, simulate, templateDirectory, type Transition, type WorkflowDocument } from "../dist/index.js";

const directory = templateDirectory(DEFAULT_TEMPLATE, DEFAULT_WORKFLOW, "someone");
const itemTypeOf = (t: Transition) => DEFAULT_WORKFLOW.states.find((s) => s.id === t.from)!.itemType;
const paramOf = (t: Transition) => t.guards.find((g) => g.pill === "actor-required")?.params.actor;
/** Every Transition of the workflow that asks for an owner or for an actor. */
const guarded = DEFAULT_WORKFLOW.transitions.filter((t) => t.guards.some((g) => g.pill === "owner-required" || g.pill === "actor-required"));
const ask = (t: Transition, actorId: string, ownerId: string | null, doc: WorkflowDocument = DEFAULT_WORKFLOW, extra: object = {}) =>
  simulate(doc, directory, { stateId: t.from, toId: t.to, actorId, ownerId, itemType: itemTypeOf(t), ...extra });

test("owner and actor guards: every use in the workflow, from the workflow itself", () => {
  assert.ok(guarded.some((t) => paramOf(t)) && guarded.some((t) => !paramOf(t)));
  for (const t of guarded) {
    const required = paramOf(t);
    const right = required ?? "claude";
    assert.equal(ask(t, right, right).decision, "ALLOW", t.id);
    assert.equal(ask(t, right, null).decision, "DENY", `${t.id} without owner`);
    assert.equal(ask(t, "stranger", "stranger").decision, "DENY", `${t.id} unknown actor`);
    for (const other of directory.actors.filter((a) => a.id !== right)) {
      // Not the assignee: refused. As the assignee: refused only where the Transition names another actor.
      assert.equal(ask(t, other.id, right).decision, "DENY", `${t.id} ${other.id} is not the assignee`);
      if (required && other.permissions.includes("execute")) assert.match(ask(t, other.id, other.id).reason, /^Only .* can take/, `${t.id} ${other.id}`);
    }
  }
});

test("the default actor of a guard follows the Execution Type, and nobody to name refuses", () => {
  for (const original of guarded.filter((t) => paramOf(t))) {
    const doc: WorkflowDocument = { ...DEFAULT_WORKFLOW, transitions: DEFAULT_WORKFLOW.transitions.map((t) => (t.id !== original.id ? t : { ...t, guards: t.guards.map((g) => (g.pill === "actor-required" ? { ...g, params: { actor: DEFAULT_ACTOR } } : g)) })) };
    for (const executionType of [null, ...ExecutionType.options]) {
      const expected = defaultActorId(directory, itemTypeOf(original), executionType)!;
      for (const actor of directory.actors.filter((a) => a.permissions.includes("execute"))) {
        assert.equal(ask(original, actor.id, actor.id, doc, { executionType }).decision, actor.id === expected ? "ALLOW" : "DENY", `${original.id} ${executionType} ${actor.id}`);
      }
    }
    const unnamed: WorkflowDocument = { ...doc, transitions: doc.transitions.map((t) => ({ ...t, guards: t.guards.map((g) => (g.pill === "actor-required" ? { ...g, params: { actor: "gone" } } : g)) })) };
    assert.match(ask(original, "claude", "claude", unnamed).reason, /does not belong to this project/);
  }
});

test("Tasks Closed: every use belongs to Stories, blocks with an open Task and passes with none", () => {
  const uses = DEFAULT_WORKFLOW.transitions.filter((t) => t.guards.some((g) => g.pill === "tasks-closed"));
  assert.ok(uses.length > 0);
  for (const t of uses) {
    assert.equal(itemTypeOf(t), "story", t.id);
    assert.match(ask(t, "claude", "claude", DEFAULT_WORKFLOW, { openTasks: [7] }).reason, /open Tasks: #7/, t.id);
    assert.equal(ask(t, "claude", "claude", DEFAULT_WORKFLOW, { openTasks: [] }).decision, "ALLOW", t.id);
  }
});
