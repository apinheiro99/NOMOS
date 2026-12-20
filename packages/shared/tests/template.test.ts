import assert from "node:assert/strict";
import test from "node:test";
import { Actor, DEFAULT_TEMPLATE, DEFAULT_WORKFLOW, NewProject, ProjectTemplate, bindStates, simulate, templateDirectory, validateWorkflow } from "../src/index.ts";

const columns = (kind: "task" | "story") => DEFAULT_WORKFLOW.states.filter((s) => s.itemType === kind).map((s, i) => ({ id: `${kind}${i}`, name: s.name, closed: s.terminal }));
const statuses = columns("task"), storyStatuses = columns("story");
const bound = () => bindStates(DEFAULT_WORKFLOW, statuses, storyStatuses);
const context = (actors: { id: string }[]) => ({ capabilities: ["work_item.read", "work_item.comment", "work_item.assign", "work_item.block"], statuses: statuses.map((s) => s.id), storyStatuses: storyStatuses.map((s) => s.id), actors: actors.map((a) => a.id) });

test("the template and the workflow that come with NOMOS give a project that can be activated without a warning", () => {
  assert.deepEqual(ProjectTemplate.parse(DEFAULT_TEMPLATE), DEFAULT_TEMPLATE);
  const directory = templateDirectory(DEFAULT_TEMPLATE, "someone");
  assert.deepEqual(validateWorkflow(bound(), context(directory.actors)), []);
  assert.ok(directory.actors.every((a) => a.account === "someone"));
  const ask = (stateId: string, toId: string, ownerId: string | null = "claude") => simulate(bound(), directory, { stateId, toId, ownerId, actorId: "claude", itemType: "task" }).decision;
  assert.deepEqual([ask("to-do", "in-progress"), ask("to-do", "in-progress", null), ask("to-do", "done"), ask("validation", "done"), ask("done", "to-do")], ["ALLOW", "DENY", "DENY", "ALLOW", "DENY"]);
});

test("a receiver is one assign-actor effect, and no receiver keeps the assignee", () => {
  const receivers = Object.fromEntries(DEFAULT_WORKFLOW.transitions.map((t) => [t.id, t.effects.map((e) => [e.id, e.pill, e.params.actor])]));
  assert.deepEqual(receivers["to-do--in-progress"], [["to-do--in-progress--receiver", "assign-actor", "default"]]);
  assert.deepEqual(receivers["to-do--human-decision"], [["to-do--human-decision--receiver", "assign-actor", "owner"]]);
  assert.deepEqual(receivers["validation--done"], []);
});

test("the template holds no workflow: old fields of it are dropped, and what contradicts itself is refused", () => {
  assert.deepEqual(ProjectTemplate.parse({ ...DEFAULT_TEMPLATE, taskStatuses: [], transitions: [], artifacts: [], cardSections: [] }), DEFAULT_TEMPLATE);
  const refused = (patch: Partial<ProjectTemplate>) => assert.equal(ProjectTemplate.safeParse({ ...DEFAULT_TEMPLATE, ...patch }).success, false);
  refused({ priorities: [] });
  refused({ defaultActor: "nobody" });
  refused({ severities: [{ id: "x", name: "X", color: "red" }] });
});

test("a State keeps its color, and binding a copy leaves the original untied", () => {
  assert.equal(bound().states.find((s) => s.id === "to-do")?.color, "#8B9DC3");
  assert.equal(bound().states.find((s) => s.id === "story-ready")?.connectorStatus, "story0");
  assert.ok(DEFAULT_WORKFLOW.states.every((s) => s.connectorStatus === null));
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

test("Only This Actor Moves and Set Blocked: valid and invalid params, a reserved Transition, and workflows without them unchanged", () => {
  const document = bound();
  const directory = templateDirectory(DEFAULT_TEMPLATE, "someone");
  const known = context(directory.actors);
  assert.deepEqual(validateWorkflow(document, known), []);
  const exit = document.transitions.find((t) => t.id === "human-decision--validation")!;
  assert.deepEqual(exit.guards.map((g) => [g.pill, g.params]), [["owner-required", {}], ["actor-required", { actor: "owner" }], ["artifact-required", { artifact: "human-decision-resolution" }]]);
  assert.deepEqual(exit.effects.map((e) => [e.pill, e.params]), [["assign-actor", { actor: "default" }], ["set-blocked", { value: "false" }]]);
  const errors = (patch: (t: typeof exit) => typeof exit, ctx = known) => validateWorkflow({ ...document, transitions: document.transitions.map((t) => (t.id === exit.id ? patch(t) : t)) }, ctx).map((i) => i.code);
  assert.deepEqual(errors((t) => ({ ...t, effects: [{ ...t.effects[1], params: { value: "maybe" } }] })), ["pill-params"]);
  assert.deepEqual(errors((t) => ({ ...t, effects: [{ ...t.effects[1], params: {} }] })), ["pill-params"]);
  assert.deepEqual(errors((t) => ({ ...t, guards: [{ ...t.guards[1], params: { actor: "" } }, t.guards[2]] })), ["pill-params"]);
  assert.deepEqual(errors((t) => ({ ...t, guards: [{ ...t.guards[1], params: { actor: "nobody" } }, t.guards[2]] })), ["actor-unknown"]);
  assert.deepEqual(errors((t) => t, { ...known, capabilities: known.capabilities.filter((c) => c !== "work_item.block") }), ["capability-missing", "capability-missing", "capability-missing", "capability-missing"]);
  // Only the configured actor passes, even with permission to execute.
  const ask = (actorId: string, artifact?: Parameters<typeof simulate>[2]["artifact"]) => simulate(document, directory, { stateId: "human-decision", toId: "validation", ownerId: "owner", actorId, itemType: "task", artifact });
  assert.equal(ask("claude").decision, "DENY");
  assert.match(ask("claude").reason, /Only Product Owner/);
  assert.equal(ask("owner").decision, "ALLOW");
  assert.equal(ask("owner").steps.find((s) => s.name === "Set Blocked")?.outcome, "planned");
  // A Transition without the new pills is decided exactly as before.
  assert.deepEqual(document.transitions.find((t) => t.id === "validation--done")!.guards.map((g) => g.pill), ["owner-required", "artifact-required"]);
  assert.equal(simulate(document, directory, { stateId: "to-do", toId: "in-progress", ownerId: "claude", actorId: "claude", itemType: "task", artifact: undefined }).decision, "ALLOW");
});

test("the default template governs Stories with the same document: Start, Readiness Promotion and Approval", () => {
  const directory = templateDirectory(DEFAULT_TEMPLATE, "someone");
  const document = bound();
  assert.deepEqual(validateWorkflow(document, context(directory.actors)), []);
  assert.deepEqual(document.states.filter((s) => s.itemType === "story").map((s) => [s.id, s.active]), [["story-ready", false], ["story-in-progress", true], ["story-validation", false], ["story-human-decision", false], ["story-done", false], ["story-cancelled", false]]);
  const guards = (id: string) => document.transitions.find((t) => t.id === id)!.guards.map((g) => g.pill);
  assert.deepEqual(guards("story-ready--story-in-progress"), []);
  assert.deepEqual(guards("story-in-progress--story-validation"), ["tasks-closed", "artifact-required"]);
  assert.deepEqual(guards("story-validation--story-done"), ["tasks-closed", "artifact-required"]);
  const ask = (stateId: string, toId: string, openTasks: number[]) => simulate(document, directory, { stateId, toId, actorId: "claude", itemType: "story", ownerId: "claude", openTasks }).decision;
  assert.deepEqual([ask("story-validation", "story-done", []), ask("story-validation", "story-done", [3]), ask("story-in-progress", "story-done", [])], ["ALLOW", "DENY", "DENY"]);
});

test("actor × transition: with Only This Actor Moves only the named actor takes each edge of the pilot", () => {
  const document = bound();
  const directory = templateDirectory(DEFAULT_TEMPLATE, "someone");
  const only: Record<string, string> = { "to-do--in-progress": "gpt", "in-progress--validation": "claude", "validation--done": "gpt", "validation--in-progress": "gpt" };
  for (const t of document.transitions) if (only[t.id]) t.guards.push({ id: `${t.id}--actor`, pill: "actor-required", version: 1, params: { actor: only[t.id] } });
  assert.deepEqual(validateWorkflow(document, context(directory.actors)), []);
  for (const id of [...Object.keys(only), "human-decision--validation"]) {
    const { from, to } = document.transitions.find((t) => t.id === id)!;
    const assignee = only[id] ?? "owner";
    const allowed = ["gpt", "claude", "owner"].filter((actorId) => simulate(document, directory, { stateId: from, toId: to, ownerId: assignee, actorId, itemType: "task" }).decision === "ALLOW");
    assert.deepEqual(allowed, [assignee], id);
  }
});

test("a new project starts with the Execution Type actors of the template, and a type left out starts with the default actor", () => {
  assert.deepEqual(templateDirectory(DEFAULT_TEMPLATE, "owner").executionDefaults, { Implementation: "claude", Investigation: "gpt", Documentation: "gpt", Operation: "gpt" });
  const older: Partial<ProjectTemplate> = { ...DEFAULT_TEMPLATE };
  delete older.executionDefaults;
  assert.deepEqual(Object.values(templateDirectory(ProjectTemplate.parse(older), "owner").executionDefaults), ["claude", "claude", "claude", "claude"]);
  assert.equal(ProjectTemplate.safeParse({ ...DEFAULT_TEMPLATE, executionDefaults: { Operation: "ghost" } }).success, false);
  assert.equal(ProjectTemplate.safeParse({ ...DEFAULT_TEMPLATE, executionDefaults: { Validation: "gpt" } }).success, false);
});

test("a Transition into a State only one actor can leave gives the card to that actor", () => {
  const only = (from: string) => DEFAULT_WORKFLOW.transitions.filter((t) => t.from === from).flatMap((t) => t.guards.filter((g) => g.pill === "actor-required").map((g) => g.params.actor));
  const entries = DEFAULT_WORKFLOW.transitions.filter((t) => only(t.to).length > 0);
  assert.equal(entries.length, 7);
  for (const t of entries) assert.deepEqual(t.effects.filter((e) => e.pill === "assign-actor").map((e) => e.params.actor), [only(t.to)[0]], t.id);
});
