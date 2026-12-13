import assert from "node:assert/strict";
import test from "node:test";
import { Actor, DEFAULT_TEMPLATE, NewProject, ProjectTemplate, simulate, templateDirectory, templateWorkflow, validateWorkflow } from "../src/index.ts";

const statuses = DEFAULT_TEMPLATE.taskStatuses.map((s, i) => ({ id: String(i), name: s.name, closed: s.closed }));

test("the template that comes with NOMOS is valid and gives a workflow that can be activated without a warning", () => {
  assert.deepEqual(ProjectTemplate.parse(DEFAULT_TEMPLATE), DEFAULT_TEMPLATE);
  const directory = templateDirectory(DEFAULT_TEMPLATE, "someone");
  const document = templateWorkflow(DEFAULT_TEMPLATE, statuses);
  assert.deepEqual(validateWorkflow(document, { capabilities: ["work_item.read", "work_item.comment", "work_item.assign", "work_item.block"], statuses: statuses.map((s) => s.id), actors: directory.actors.map((a) => a.id) }), []);
  assert.ok(directory.actors.every((a) => a.account === "someone"));
  const ask = (stateId: string, toId: string, ownerId: string | null = "claude") => simulate(document, directory, { stateId, toId, ownerId, actorId: "claude", itemType: "task" }).decision;
  assert.deepEqual([ask("to-do", "in-progress"), ask("to-do", "in-progress", null), ask("to-do", "done"), ask("validation", "done"), ask("done", "to-do")], ["ALLOW", "DENY", "DENY", "ALLOW", "DENY"]);
});

test("a receiver becomes one assign-actor effect, and no receiver keeps the assignee", () => {
  const receivers = Object.fromEntries(templateWorkflow(DEFAULT_TEMPLATE, statuses).transitions.map((t) => [t.id, t.effects.map((e) => [e.id, e.pill, e.params.actor])]));
  assert.deepEqual(receivers["to-do--in-progress"], [["to-do--in-progress--receiver", "assign-actor", "default"]]);
  assert.deepEqual(receivers["to-do--human-decision"], [["to-do--human-decision--receiver", "assign-actor", "owner"]]);
  assert.deepEqual(receivers["validation--done"], []);
  assert.equal(ProjectTemplate.safeParse({ ...DEFAULT_TEMPLATE, transitions: DEFAULT_TEMPLATE.transitions.map((t) => ({ ...t, receiver: "nobody" })) }).success, false);
});

test("a template that contradicts itself is refused", () => {
  const refused = (patch: Partial<ProjectTemplate>) => assert.equal(ProjectTemplate.safeParse({ ...DEFAULT_TEMPLATE, ...patch }).success, false);
  const [first, ...rest] = DEFAULT_TEMPLATE.taskStatuses;
  refused({ taskStatuses: rest });
  refused({ taskStatuses: [first, { ...rest[0], name: " to do " }, ...rest.slice(1)] });
  refused({ priorities: [] });
  refused({ defaultActor: "nobody" });
  refused({ severities: [{ id: "x", name: "X", color: "red" }] });
});

test("only a project from the template goes without a Connector project, and every missing field is named at once", () => {
  assert.equal(NewProject.safeParse({ name: "A", start: "template" }).success, true);
  const paths = NewProject.safeParse({ name: "", start: "import", connectorProject: "" }).error!.issues.map((i) => i.path[0]);
  assert.deepEqual(paths.sort(), ["connectorProject", "name"]);
});

test("stored data with the old name of the administrator permission is read with the new one, and any other name is refused", () => {
  const actor = (permission: string) => Actor.safeParse({ id: "a", name: "A", kind: "agent", account: "a", permissions: ["read", permission] });
  for (const name of ["administer", "administrator"]) assert.deepEqual(actor(name).data!.permissions, ["read", "administrator"]);
  assert.equal(actor("admin").success, false);
});

test("Actor Required and Set Blocked: valid and invalid params, a reserved Transition, and workflows without them unchanged", () => {
  const document = templateWorkflow(DEFAULT_TEMPLATE, statuses);
  const directory = templateDirectory(DEFAULT_TEMPLATE, "someone");
  const context = { capabilities: ["work_item.read", "work_item.comment", "work_item.assign", "work_item.block"], statuses: statuses.map((s) => s.id), actors: directory.actors.map((a) => a.id) };
  assert.deepEqual(validateWorkflow(document, context), []);
  const exit = document.transitions.find((t) => t.id === "human-decision--validation")!;
  assert.deepEqual(exit.guards.map((g) => [g.pill, g.params]), [["owner-required", {}], ["actor-required", { actor: "owner" }], ["artifact-required", { artifact: "human-decision-resolution" }]]);
  assert.deepEqual(exit.effects.map((e) => [e.pill, e.params]), [["assign-actor", { actor: "default" }], ["set-blocked", { value: "false" }]]);
  const errors = (patch: (t: typeof exit) => typeof exit, ctx = context) => validateWorkflow({ ...document, transitions: document.transitions.map((t) => (t.id === exit.id ? patch(t) : t)) }, ctx).map((i) => i.code);
  assert.deepEqual(errors((t) => ({ ...t, effects: [{ ...t.effects[1], params: { value: "maybe" } }] })), ["pill-params"]);
  assert.deepEqual(errors((t) => ({ ...t, effects: [{ ...t.effects[1], params: {} }] })), ["pill-params"]);
  assert.deepEqual(errors((t) => ({ ...t, guards: [{ ...t.guards[1], params: { actor: "" } }, t.guards[2]] })), ["pill-params"]);
  assert.deepEqual(errors((t) => ({ ...t, guards: [{ ...t.guards[1], params: { actor: "nobody" } }, t.guards[2]] })), ["actor-unknown"]);
  assert.deepEqual(errors((t) => t, { ...context, capabilities: context.capabilities.filter((c) => c !== "work_item.block") }), ["capability-missing", "capability-missing", "capability-missing", "capability-missing"]);
  // Only the configured actor passes, even with permission to execute.
  const ask = (actorId: string, artifact?: Parameters<typeof simulate>[2]["artifact"]) => simulate(document, directory, { stateId: "human-decision", toId: "validation", ownerId: "owner", actorId, itemType: "task", artifact });
  assert.equal(ask("claude").decision, "DENY");
  assert.match(ask("claude").reason, /Only Product Owner/);
  assert.equal(ask("owner").decision, "ALLOW");
  assert.equal(ask("owner").steps.find((s) => s.name === "Set Blocked")?.outcome, "planned");
  // A Transition without the new pills is decided exactly as before.
  assert.deepEqual(document.transitions.find((t) => t.id === "validation--done")!.guards.map((g) => g.pill), ["owner-required", "artifact-required"]);
  assert.equal(simulate(document, directory, { stateId: "to-do", toId: "in-progress", ownerId: "claude", actorId: "claude", itemType: "task", artifact: undefined }).decision, "ALLOW");
  // A stored template without the fields still parses and gives the same workflow.
  const old = { ...DEFAULT_TEMPLATE, transitions: DEFAULT_TEMPLATE.transitions.map((t) => ({ ...t, actor: undefined, blocked: undefined })) };
  assert.equal(ProjectTemplate.safeParse(old).success, true);
  assert.equal(ProjectTemplate.safeParse({ ...DEFAULT_TEMPLATE, transitions: DEFAULT_TEMPLATE.transitions.map((t) => ({ ...t, actor: "nobody" })) }).success, false);
});

test("the default template governs Stories with the same document: Start, Readiness Promotion and Approval", () => {
  const storyStatuses = DEFAULT_TEMPLATE.storyStatuses.map((s, i) => ({ id: `s${i}`, name: s.name, closed: s.closed }));
  const directory = templateDirectory(DEFAULT_TEMPLATE, "someone");
  const document = templateWorkflow(DEFAULT_TEMPLATE, statuses, storyStatuses);
  const context = { capabilities: ["work_item.read", "work_item.comment", "work_item.assign", "work_item.block"], statuses: statuses.map((s) => s.id), storyStatuses: storyStatuses.map((s) => s.id), actors: directory.actors.map((a) => a.id) };
  assert.deepEqual(validateWorkflow(document, context), []);
  assert.deepEqual(document.states.filter((s) => s.itemType === "story").map((s) => [s.id, s.active]), [["story-ready", false], ["story-in-progress", true], ["story-validation", false], ["story-human-decision", false], ["story-done", false], ["story-cancelled", false]]);
  const guards = (id: string) => document.transitions.find((t) => t.id === id)!.guards.map((g) => g.pill);
  assert.deepEqual(guards("story-ready--story-in-progress"), []);
  assert.deepEqual(guards("story-in-progress--story-validation"), ["tasks-closed", "artifact-required"]);
  assert.deepEqual(guards("story-validation--story-done"), ["tasks-closed", "artifact-required"]);
  const ask = (stateId: string, toId: string, openTasks: number[]) => simulate(document, directory, { stateId, toId, actorId: "claude", itemType: "story", ownerId: null, openTasks }).decision;
  assert.deepEqual([ask("story-validation", "story-done", []), ask("story-validation", "story-done", [3]), ask("story-in-progress", "story-done", [])], ["ALLOW", "DENY", "DENY"]);
  // A template saved before Stories were governed has no Story transitions and still parses.
  const old = JSON.parse(JSON.stringify({ ...DEFAULT_TEMPLATE, storyTransitions: undefined, storyStatuses: DEFAULT_TEMPLATE.storyStatuses.map((s) => ({ ...s, x: undefined, y: undefined, active: undefined })) }));
  assert.deepEqual(ProjectTemplate.parse(old).storyTransitions, []);
  assert.equal(ProjectTemplate.safeParse({ ...DEFAULT_TEMPLATE, storyTransitions: [{ ...DEFAULT_TEMPLATE.storyTransitions[0], to: "nowhere" }] }).success, false);
});
