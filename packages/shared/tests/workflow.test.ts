import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_ACTOR, diffWorkflows, emptyWorkflow, hasErrors, simulate, validateWorkflow, type ActorDirectory, type PillUse, type Transition, type WorkflowDocument, type WorkflowState } from "../src/index.ts";

const state = (id: string, patch: Partial<WorkflowState> = {}): WorkflowState => ({ id, name: id, initial: false, terminal: false, active: false, connectorStatus: null, x: 0, y: 0, ...patch });
const edge = (from: string, to: string, patch: Partial<Transition> = {}): Transition => ({ id: `${from}-${to}`, from, to, guards: [], effects: [], ...patch });
const pill = (id: string, params: Record<string, string> = {}, version = 1): PillUse => ({ id, pill: id, version, params });
const doc = (states: WorkflowState[], transitions: Transition[] = []): WorkflowDocument => ({ ...emptyWorkflow(), states, transitions });

const context = { capabilities: ["work_item.read", "work_item.assign"], statuses: ["new", "closed"], actors: ["x"] };
const codes = (d: WorkflowDocument, c = context) => validateWorkflow(d, c).map((p) => p.code);

const good = doc([state("a", { initial: true, connectorStatus: "new" }), state("b", { terminal: true })], [edge("a", "b", { guards: [pill("owner-required")], effects: [pill("assign-actor", { actor: "x" })] })]);

test("a complete workflow has no problems, and rework cycles are normal", () => {
  assert.deepEqual(codes(good), []);
  assert.deepEqual(codes(doc([state("a", { initial: true }), state("b"), state("c", { terminal: true })], [edge("a", "b"), edge("b", "a"), edge("b", "c")])), []);
});

test("each error is found", () => {
  const [a, b] = good.states;
  const withEdges = (...t: Transition[]) => doc([a, b], t);
  assert.ok(codes(emptyWorkflow()).includes("initial-missing"));
  assert.ok(codes(doc([a, { ...b, initial: true }])).includes("initial-duplicate"));
  assert.ok(codes(doc([a, { ...b, name: " A " }])).includes("state-name-duplicate"));
  assert.ok(codes(withEdges(edge("a", "b"), { ...edge("a", "b"), id: "other" })).includes("transition-duplicate"));
  assert.ok(codes(withEdges(edge("a", "ghost"))).includes("transition-dangling"));
  assert.ok(codes(withEdges(edge("a", "b", { guards: [pill("nope")] }))).includes("pill-unknown"));
  assert.ok(codes(withEdges(edge("a", "b", { guards: [pill("owner-required", {}, 9)] }))).includes("pill-unknown"));
  assert.ok(codes(withEdges(edge("a", "b", { guards: [pill("assign-actor", { actor: "x" })] }))).includes("pill-unknown"));
  assert.ok(codes(withEdges(edge("a", "b", { effects: [pill("assign-actor")] }))).includes("pill-params"));
  assert.ok(codes(good, { ...context, actors: [] }).includes("actor-unknown"));
  assert.ok(codes(good, { ...context, capabilities: [] }).includes("capability-missing"));
  assert.ok(codes(doc([{ ...a, connectorStatus: "gone" }, b])).includes("mapping-missing"));
  assert.ok(codes(doc([a, { ...b, connectorStatus: "new" }])).includes("mapping-duplicate"));
});

test("warnings do not block", () => {
  const problems = validateWorkflow(doc([state("a", { initial: true }), state("island")]), context);
  assert.deepEqual(new Set(problems.map((p) => p.code)), new Set(["terminal-missing", "state-dead-end", "state-unreachable"]));
  assert.equal(hasErrors(problems), false);
});

const directory: ActorDirectory = {
  revision: 1,
  actors: [
    { id: "x", name: "X", kind: "agent", account: "x", permissions: ["read", "execute"] },
    { id: "r", name: "Reader", kind: "person", account: "r", permissions: ["read"] },
  ],
  defaults: { story: null, task: "x", issue: null },
};
const ask = { stateId: "a", toId: "b", actorId: "x", itemType: "task", ownerId: "x" } as const;

test("simulation allows only what is drawn, permitted and guarded", () => {
  const ok = simulate(good, directory, ask);
  assert.equal(ok.decision, "ALLOW");
  assert.deepEqual(ok.steps.map((s) => s.outcome), ["pass", "pass", "pass", "planned"]);
  const denied = (patch: Partial<Parameters<typeof simulate>[2]>, d = good) => simulate(d, directory, { ...ask, ...patch });
  assert.match(denied({ stateId: "b", toId: "a" }).reason, /no Transition/);
  assert.match(denied({ actorId: "r" }).reason, /not allowed/);
  assert.match(denied({ actorId: "ghost" }).reason, /does not belong/);
  assert.match(denied({ ownerId: null }).reason, /no owner/);
  assert.equal(denied({}, doc(good.states, [edge("a", "b", { guards: [pill("nope")] })])).decision, "DENY");
});

test("the default actor depends on the type of the item", () => {
  const d = doc(good.states, [edge("a", "b", { effects: [pill("assign-actor", { actor: DEFAULT_ACTOR })] })]);
  assert.equal(simulate(d, directory, ask).decision, "ALLOW");
  assert.match(simulate(d, directory, { ...ask, itemType: "story" }).reason, /no default actor for a story/);
});

test("the diff describes behavior and ignores positions", () => {
  assert.deepEqual(diffWorkflows(good, { ...good, states: good.states.map((s) => ({ ...s, x: 99 })) }), []);
  const after = { ...good, states: [{ ...good.states[0], name: "Start" }, good.states[1], state("c")], transitions: [edge("a", "b"), edge("b", "c")], settings: { maxActiveTasks: null, taskSelection: "LAST" as const } };
  assert.deepEqual(diffWorkflows(good, after).map((c) => `${c.kind} ${c.subject}`), ["changed a", "added c", "changed Start → b", "added b → c", "changed Settings"]);
  assert.deepEqual(diffWorkflows(good, emptyWorkflow()).map((c) => c.kind), ["removed", "removed", "removed"]);
});
