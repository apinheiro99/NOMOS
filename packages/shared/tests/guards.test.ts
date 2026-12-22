import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_TEMPLATE, DEFAULT_WORKFLOW, PILLS, findPill, pillParams, simulate, validateWorkflow, templateDirectory, type Transition, type WorkflowDocument } from "../dist/index.js";

const directory = templateDirectory(DEFAULT_TEMPLATE, DEFAULT_WORKFLOW, "someone");
const itemTypeOf = (t: Transition) => DEFAULT_WORKFLOW.states.find((s) => s.id === t.from)!.itemType;
const ask = (t: Transition, actorId: string, ownerId: string | null, doc: WorkflowDocument = DEFAULT_WORKFLOW, extra: object = {}) =>
  simulate(doc, directory, { stateId: t.from, toId: t.to, actorId, ownerId, itemType: itemTypeOf(t), ...extra });

test("19-20/12: no rule asks for an owner or for an actor, in the catalog or in the shipped workflow", () => {
  assert.deepEqual(PILLS.filter((p) => ["owner-required", "actor-required"].includes(p.id)), []);
  assert.deepEqual(DEFAULT_WORKFLOW.transitions.flatMap((t) => t.guards.filter((g) => ["owner-required", "actor-required"].includes(g.pill))), []);
});

/** Given a card held by `assignee`, when `actor` asks for a move the shipped workflow draws, then this is the answer. */
const WHO_MOVES: readonly [assignee: string | null, actor: string, decision: "ALLOW" | "DENY"][] = [
  ["owner", "owner", "ALLOW"], ["owner", "claude", "DENY"], ["owner", "gpt", "DENY"],
  ["claude", "claude", "ALLOW"], ["claude", "owner", "DENY"], ["claude", "gpt", "DENY"],
  ["gpt", "gpt", "ALLOW"], ["gpt", "owner", "DENY"], ["gpt", "claude", "DENY"],
  [null, "owner", "DENY"], [null, "claude", "DENY"], [null, "gpt", "DENY"],
  ["stranger", "stranger", "DENY"],
];

test("19-20/12: the assignee alone decides every Transition of the shipped workflow, Human Decision included", async (t) => {
  for (const [assignee, actor, decision] of WHO_MOVES) {
    await t.test(`card of ${assignee ?? "nobody"}, asked by ${actor}: ${decision}`, () => {
      const answers = DEFAULT_WORKFLOW.transitions.map((move) => [move.id, ask(move, actor, assignee, DEFAULT_WORKFLOW, { openTasks: itemTypeOf(move) === "story" ? [] : undefined }).decision]);
      assert.deepEqual(answers, DEFAULT_WORKFLOW.transitions.map((move) => [move.id, decision]));
    });
  }
});

test("19-20/12: given All Tasks closed, then it names who moves the Story, or nobody and NOMOS does", () => {
  const params = pillParams(findPill("tasks-closed", 1)!);
  assert.equal(params.safeParse({}).success, true);
  assert.equal(params.safeParse({ mover: "gpt" }).success, true);
  assert.equal(params.safeParse({ mover: "" }).success, false);
  const named = (mover: string): WorkflowDocument => ({ ...DEFAULT_WORKFLOW, transitions: DEFAULT_WORKFLOW.transitions.map((t) => ({ ...t, guards: t.guards.map((g) => (g.pill === "tasks-closed" ? { ...g, params: { mover } } : g)) })) });
  const codes = (doc: WorkflowDocument) => validateWorkflow(doc, { capabilities: ["work_item.read", "work_item.comment", "work_item.assign", "work_item.block"], actors: directory.actors.map((a) => a.id) }).map((p) => p.code);
  assert.equal(codes(named("gpt")).includes("actor-unknown"), false);
  assert.equal(codes(named("gone")).includes("actor-unknown"), true);
  assert.equal(codes(DEFAULT_WORKFLOW).includes("pill-params"), false);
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
