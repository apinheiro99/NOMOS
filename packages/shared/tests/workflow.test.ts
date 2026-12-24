import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_ACTOR, PILLS, assigneeId, isAssign, diffWorkflows, emptyWorkflow, hasErrors, simulate, validateWorkflow, type ActorDirectory, type PillUse, type Transition, type WorkflowDocument, type WorkflowState } from "../src/index.ts";

const state = (id: string, patch: Partial<WorkflowState> = {}): WorkflowState => ({ id, itemType: "task", name: id, initial: false, terminal: false, active: false, connectorStatus: null, x: 0, y: 0, ...patch });
const edge = (from: string, to: string, patch: Partial<Transition> = {}): Transition => ({ id: `${from}-${to}`, from, to, guards: [], effects: [], ...patch });
const pill = (id: string, params: Record<string, string> = {}, version = 1): PillUse => ({ id, pill: id, version, params });
const doc = (states: WorkflowState[], transitions: Transition[] = []): WorkflowDocument => ({ ...emptyWorkflow(), states, transitions });

const context = { capabilities: ["work_item.read", "work_item.assign"], statuses: ["new", "closed"], actors: ["x"] };
const codes = (d: WorkflowDocument, c = context) => validateWorkflow(d, c).map((p) => p.code);

const good = doc([state("a", { initial: true, connectorStatus: "new" }), state("b", { terminal: true })], [edge("a", "b", { guards: [], effects: [pill("assign-actor", { actor: "x" })] })]);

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
  assert.ok(codes(withEdges(edge("a", "b", { guards: [pill("tasks-closed", {}, 9)] }))).includes("pill-unknown"));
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
  defaults: { story: null, task: "x", issue: null }, executionDefaults: { Implementation: null, Investigation: null, Documentation: null, Operation: null },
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
  assert.match(denied({ ownerId: null }).reason, /no assignee/);
  assert.equal(denied({}, doc(good.states, [edge("a", "b", { guards: [pill("nope")] })])).decision, "DENY");
});

test("the assignee owns the card: only the assignee moves it, and nobody moves a card without one", () => {
  const bare = doc(good.states, [edge("a", "b")]);
  const two: ActorDirectory = { ...directory, actors: [...directory.actors, { id: "y", name: "Y", kind: "person", account: "y", permissions: ["execute", "administrator"] }] };
  const move = (patch: Partial<Parameters<typeof simulate>[2]>) => simulate(bare, two, { ...ask, ...patch });
  assert.deepEqual(move({}).steps.map((s) => [s.name, s.outcome]), [["Transition", "pass"], ["Permission", "pass"], ["Assignee", "pass"]]);
  assert.deepEqual([move({ ownerId: null }).decision, move({ ownerId: null }).reason], ["DENY", "The item has no assignee, so nobody moves it."]);
  assert.deepEqual([move({ actorId: "y" }).decision, move({ actorId: "y" }).reason], ["DENY", "Only X moves it: the item is assigned to them."]);
  assert.match(move({ ownerId: "someone-outside" }).reason, /Only someone-outside moves it/);
});

test("the assignee is known by its account: the one who asks when it is theirs", () => {
  const shared: ActorDirectory = { ...directory, actors: [...directory.actors, { id: "y", name: "Y", kind: "agent", account: "x", permissions: ["execute"] }] };
  assert.equal(assigneeId(shared, "x", "y"), "y");
  assert.equal(assigneeId(shared, "x", "r"), "x");
  assert.equal(assigneeId(shared, "stranger", "x"), "stranger");
  assert.equal(assigneeId(shared, null, "x"), null);
});

test("a Transition assigns once at most", () => {
  const twice = doc(good.states, [edge("a", "b", { effects: [pill("assign-actor", { actor: "x" }), { ...pill("assign-actor", { actor: "x" }), id: "again" }] })]);
  assert.ok(codes(twice).includes("assign-duplicate"));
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

test("Stories have States of their own: each list is checked alone, and a Transition never joins the two", () => {
  const story = (id: string, patch: Partial<WorkflowState> = {}) => state(id, { itemType: "story", ...patch });
  const both = doc([state("a", { initial: true }), state("b", { terminal: true }), story("a-story", { name: "a", initial: true, connectorStatus: "s1" }), story("done", { terminal: true, connectorStatus: "s2" })], [edge("a", "b"), edge("a-story", "done")]);
  const withStories = { ...context, storyStatuses: ["s1", "s2"] };
  assert.deepEqual(codes(both, withStories), []);
  assert.ok(codes(both, context).includes("mapping-missing"));
  assert.ok(codes(doc([...both.states, story("second", { initial: true })], both.transitions), withStories).includes("initial-duplicate"));
  assert.ok(codes(doc([...both.states.slice(0, 3), story("done", { terminal: true, connectorStatus: "s1" })], both.transitions), withStories).includes("mapping-duplicate"));
  assert.ok(codes(doc(both.states, [...both.transitions, edge("a", "done")]), withStories).includes("transition-mixed"));
  assert.ok(codes(doc(both.states, [edge("a", "b", { guards: [pill("tasks-closed")] }), edge("a-story", "done")]), withStories).includes("pill-item"));
});

test("All Tasks closed asks a Story to have no open Task, and says what it will need when it is only asked what exists", () => {
  const stories = doc([state("a"), state("b"), state("s1", { itemType: "story" }), state("s2", { itemType: "story", terminal: true })], [edge("s1", "s2", { guards: [pill("tasks-closed")] })]);
  const ask = (patch: Partial<Parameters<typeof simulate>[2]>) => simulate(stories, directory, { stateId: "s1", toId: "s2", actorId: "x", itemType: "story", ownerId: "x", ...patch });
  assert.equal(ask({ openTasks: [] }).decision, "ALLOW");
  assert.match(ask({ openTasks: [4, 7] }).reason, /#4, #7/);
  assert.equal(ask({}).steps.at(-1)?.outcome, "planned");
  assert.match(ask({ itemType: "task", openTasks: [] }).reason, /Only a Story/);
});

test("the diff names the flow of each change and sees a new color", () => {
  const after = { ...good, states: [{ ...good.states[0], color: "#000000" }, good.states[1]], settings: { ...good.settings, maxActiveTasks: 9 } };
  assert.deepEqual(diffWorkflows(good, after).map((c) => [c.subject, c.detail.split(":")[0], c.itemType]), [["a", "color changed", "task"], ["Settings", "active tasks", undefined]]);
});

test("which rules assign is data of the pill", () => {
  assert.deepEqual(PILLS.filter((p) => isAssign(p.id)).map((p) => p.id), ["assign-actor"]);
  assert.equal(isAssign("assign-nothing"), false);
});

test("an assignment the artifact or the history would choose is unknown: refused at validation and at run time, never read as keep", () => {
  for (const gone of ["assign-recipient", "assign-author"]) {
    const old = doc([state("a", { initial: true }), state("b", { terminal: true })], [edge("a", "b", { effects: [{ id: "e", pill: gone, version: 1, params: {} }] })]);
    assert.ok(codes(old, context).includes("pill-unknown"));
    const answer = simulate(old, directory, { stateId: "a", toId: "b", actorId: "x", itemType: "task", ownerId: "x" });
    assert.equal(answer.decision, "DENY");
    assert.match(answer.reason, /Unknown Effect/);
  }
});
