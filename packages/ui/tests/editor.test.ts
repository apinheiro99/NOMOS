import assert from "node:assert/strict";
import test from "node:test";
import { WorkflowDocument, emptyWorkflow } from "@nomos/shared";
import { applyEdit, artifactReferences, editorReducer, startHistory, type Edit, type History } from "../src/workflow/editor.ts";

const pill = (id: string) => ({ id, pill: "owner-required", version: 1, params: {} });
const run = (edits: Edit[], start = emptyWorkflow()) => edits.reduce(editorReducer, startHistory(start));
const drawn = run([
  { type: "add-state", id: "a", x: 0, y: 0 },
  { type: "add-state", id: "b", x: 1, y: 1 },
  { type: "connect", id: "ab", from: "a", to: "b" },
  { type: "connect", id: "ba", from: "b", to: "a" },
]).present;

test("the first State is initial, names are unique, and choosing another initial releases the first", () => {
  assert.deepEqual(drawn.states.map((s) => [s.name, s.initial]), [["State 1", true], ["State 2", false]]);
  const next = applyEdit(drawn, { type: "update-state", id: "b", patch: { initial: true } });
  assert.deepEqual(next.states.map((s) => s.initial), [false, true]);
});

test("edits that change nothing are not steps", () => {
  const nothing: Edit[] = [
    { type: "connect", id: "x", from: "a", to: "b" },
    { type: "connect", id: "x", from: "a", to: "a" },
    { type: "move-states", moves: [{ id: "a", x: 0, y: 0 }] },
    { type: "update-state", id: "a", patch: { name: "State 1", initial: true } },
    { type: "update-settings", patch: { maxActiveTasks: 1 } },
    { type: "remove-transition", id: "ghost" },
    { type: "remove-state", id: "ghost" },
  ];
  for (const edit of nothing) assert.equal(applyEdit(drawn, edit), drawn, edit.type);
});

test("removing a State removes its Transitions; one undo brings all back", () => {
  const history = editorReducer(startHistory(drawn), { type: "remove-state", id: "a" });
  assert.equal(history.present.transitions.length, 0);
  assert.equal(editorReducer(history, { type: "undo" }).present, drawn);
});

test("a pill is added once per Transition", () => {
  const once = applyEdit(drawn, { type: "add-pill", transitionId: "ab", kind: "guard", use: pill("g1") });
  assert.equal(applyEdit(once, { type: "add-pill", transitionId: "ab", kind: "guard", use: pill("g2") }), once);
});

test("property: undo all returns to the start, redo all returns to the end, every step is a valid document", () => {
  let seed = 42;
  const random = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  for (let round = 0; round < 40; round++) {
    let history: History = startHistory(emptyWorkflow());
    const start = history.present;
    for (let i = 0; i < 60; i++) {
      const { states, transitions } = history.present;
      const state = states[random(Math.max(1, states.length))]?.id ?? "none";
      const other = states[random(Math.max(1, states.length))]?.id ?? "none";
      const transitionId = transitions[random(Math.max(1, transitions.length))]?.id ?? "none";
      const id = `${round}-${i}`;
      const edits: Edit[] = [
        { type: "add-state", id, x: random(500), y: random(500) },
        { type: "connect", id, from: state, to: other },
        { type: "connect", id, from: other, to: state },
        { type: "move-states", moves: [{ id: state, x: random(500), y: random(500) }] },
        { type: "update-state", id: state, patch: { name: `n${random(5)}`, terminal: random(2) === 1 } },
        { type: "update-state", id: state, patch: { initial: true } },
        { type: "add-pill", transitionId, kind: "guard", use: pill(id) },
        { type: "update-pill", transitionId, id, params: { actor: "x" } },
        { type: "remove-pill", transitionId, id: history.present.transitions.find((t) => t.id === transitionId)?.guards[0]?.id ?? "none" },
        { type: "remove-transition", id: transitionId },
        { type: "remove-state", id: state },
        { type: "update-settings", patch: { maxActiveTasks: random(3) + 1 } },
      ];
      const edit = edits[random(edits.length)];
      // "connect" trusts the canvas to offer existing States only.
      if (edit.type === "connect" && (state === "none" || other === "none")) continue;
      history = editorReducer(history, edit);
      WorkflowDocument.parse(history.present);
      assert.ok(history.present.transitions.every((t) => [t.from, t.to].every((s) => history.present.states.some((x) => x.id === s))));
      assert.ok(history.present.states.filter((s) => s.initial).length <= 1);
    }
    const end = history.present;
    while (history.past.length) history = editorReducer(history, { type: "undo" });
    assert.equal(history.present, start);
    while (history.future.length) history = editorReducer(history, { type: "redo" });
    assert.equal(history.present, end);
  }
});

const withTemplates = run([{ type: "add-artifact", id: "t1" }, { type: "add-artifact", id: "t2" }]);

test("artifacts are added with unique names, edited without changing the id, and deleted", () => {
  const doc = withTemplates.present;
  assert.deepEqual(doc.artifacts.map((a) => [a.id, a.name]), [["t1", "Artifact 1"], ["t2", "Artifact 2"]]);
  WorkflowDocument.parse(doc);
  const renamed = applyEdit(doc, { type: "update-artifact", id: "t1", patch: { name: "Plan", sections: ["Goal", "Risks"], startsRound: true } });
  assert.deepEqual([renamed.artifacts[0].id, renamed.artifacts[0].name, renamed.artifacts[0].sections], ["t1", "Plan", ["Goal", "Risks"]]);
  assert.equal(applyEdit(doc, { type: "update-artifact", id: "t1", patch: { name: "Artifact 1" } }), doc);
  assert.equal(applyEdit(doc, { type: "add-artifact", id: "t1" }), doc);
  assert.deepEqual(applyEdit(doc, { type: "remove-artifact", id: "t2" }).artifacts.map((a) => a.id), ["t1"]);
});

test("an edit that would make the artifacts invalid is not applied", () => {
  const doc = withTemplates.present;
  for (const patch of [{ name: "artifact 2" }, { name: "" }, { sections: [] }, { sections: ["A", "a"] }, { version: " " }]) {
    assert.equal(applyEdit(doc, { type: "update-artifact", id: "t1", patch }), doc, JSON.stringify(patch));
  }
});

test("an artifact required by a Transition or answered by another is not deleted", () => {
  const doc = run([
    { type: "add-artifact", id: "t1" }, { type: "add-artifact", id: "t2" },
    { type: "update-artifact", id: "t2", patch: { answers: ["t1"] } },
    { type: "add-state", id: "a", x: 0, y: 0 }, { type: "add-state", id: "b", x: 1, y: 1 }, { type: "connect", id: "ab", from: "a", to: "b" },
    { type: "add-pill", transitionId: "ab", kind: "guard", use: { id: "p", pill: "artifact-required", version: 1, params: { artifact: "t2" } } },
  ]).present;
  assert.equal(artifactReferences(doc, "t1").length, 1);
  assert.equal(artifactReferences(doc, "t2").length, 1);
  assert.equal(applyEdit(doc, { type: "remove-artifact", id: "t1" }), doc);
  assert.equal(applyEdit(doc, { type: "remove-artifact", id: "t2" }), doc);
});

test("artifact edits are undo steps", () => {
  const history = editorReducer(withTemplates, { type: "update-artifact", id: "t1", patch: { name: "Plan" } });
  assert.equal(editorReducer(history, { type: "undo" }).present, withTemplates.present);
  assert.equal(editorReducer(editorReducer(withTemplates, { type: "undo" }), { type: "redo" }).present, withTemplates.present);
});

test("field rules follow the sections: a removed one loses its rule, a new one is born required", () => {
  const rule = { requirement: "optional" as const, instructions: "Say it." };
  const start = applyEdit(withTemplates.present, { type: "update-artifact", id: "t1", patch: { sections: ["Goal", "Risks"], fieldRules: { Goal: rule, Risks: rule } } });
  const next = applyEdit(start, { type: "update-artifact", id: "t1", patch: { sections: ["Goal", "Proof"] } });
  assert.deepEqual(next.artifacts[0].fieldRules, { Goal: rule, Proof: { requirement: "required", instructions: "Write Proof." } });
  assert.equal(applyEdit(withTemplates.present, { type: "update-artifact", id: "t1", patch: { sections: ["Goal"] } }).artifacts[0].fieldRules, undefined);
});
