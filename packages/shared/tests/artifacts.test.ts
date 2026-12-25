import assert from "node:assert/strict";
import test from "node:test";
import { ArtifactInput, ArtifactModel, ArtifactModels, DEFAULT_TEMPLATE, DEFAULT_WORKFLOW, artifactProblem, simulate, templateDirectory, validateWorkflow, writeArtifact, type WrittenArtifact } from "../src/index.ts";

const model = (id: string, patch: Partial<ArtifactModel> = {}): ArtifactModel => ({ id, name: id.toUpperCase(), version: "1.0.0", startsRound: false, answers: [], sections: ["One", "Two"], ...patch });
const input = (sections: Record<string, string>) => ({ model: "m", effort: "High", sections });
const move = (written: WrittenArtifact[] = [], id = "id1") => ({ id, from: "To Do", to: "Done", author: "Claude", workflowVersion: 3, written });

test("an artifact misses a section only when it is absent or blank", () => {
  const m = model("a");
  assert.match(artifactProblem(m, null)!, /needs the artifact A 1.0.0.*One, Two/);
  assert.match(artifactProblem(m, input({ One: "x" }))!, /misses: Two/);
  assert.match(artifactProblem(m, input({ One: "x", Two: "  " }))!, /misses: Two/);
  assert.equal(artifactProblem(m, input({ One: "x", Two: "y" })), null);
  assert.equal(ArtifactInput.safeParse(input({ "bad*": "x" })).success, false);
});

test("rejects extra handcrafted section, blank or not, in any artifact model", () => {
  const m = model("a");
  assert.match(artifactProblem(m, input({ One: "x", Two: "y", Extra: "z" }))!, /does not have: Extra\./);
  assert.match(artifactProblem(m, input({ One: "x", Two: "y", Extra: " " }))!, /does not have: Extra\./);
  const other = model("b", { sections: ["Branch", "Commits"] });
  assert.match(artifactProblem(other, input({ Branch: "x", Commits: "y", One: "z" }))!, /does not have: One\./);
});

test("the writer keeps the order of the model and writes only its sections", () => {
  const { text } = writeArtifact(model("a"), input({ Extra: "z", Two: "y", One: "x" }), move());
  assert.deepEqual(text.split("\n\n").slice(1), ["**One**\nx", "**Two**\ny"]);
});

const rule = (requirement: "required" | "required_allow_none" | "optional") => ({ requirement, instructions: `${requirement} text` });
const ruled = model("r", { sections: ["A", "B", "C"], fieldRules: { A: rule("required"), B: rule("required_allow_none"), C: rule("optional") } });

test("a model with field rules refuses None where required, lets it where allowed, and lets an optional section be absent", () => {
  assert.equal(artifactProblem(ruled, input({ A: "x", B: "None" })), null);
  assert.equal(artifactProblem(ruled, input({ A: "x", B: "y", C: "None" })), null);
  for (const none of ["None", " none "]) assert.match(artifactProblem(ruled, input({ A: none, B: "y" }))!, /cannot be None: A\./);
  for (const B of [undefined, " "]) assert.match(artifactProblem(ruled, input({ A: "x", ...(B !== undefined && { B }) }))!, /misses: B\./);
  assert.match(artifactProblem(ruled, input({ A: "x", B: "y", C: " " }))!, /blank optional section.*: C\./);
  assert.match(artifactProblem(ruled, input({ A: "x", B: "y", X: "z" }))!, /does not have: X\./);
  assert.match(artifactProblem(ruled, null)!, /sections: A, B, C \(optional\)\./);
});

test("an absent optional section is not written, and the order of the model stays", () => {
  const { text } = writeArtifact(ruled, input({ B: "None", A: "x" }), move());
  assert.deepEqual(text.split("\n\n").slice(1), ["**A**\nx", "**B**\nNone"]);
});

test("a model without field rules, as the versions saved before them, keeps accepting None", () => {
  assert.equal(artifactProblem(model("a"), input({ One: "None", Two: "none" })), null);
});

test("activation refuses field rules that do not name exactly the sections, and the schema refuses a bad rule", () => {
  const directory = templateDirectory(DEFAULT_TEMPLATE, DEFAULT_WORKFLOW, "someone");
  const context = { capabilities: ["work_item.read", "work_item.comment"], statuses: [], storyStatuses: [], actors: directory.actors.map((a) => a.id) };
  const check = (fieldRules: ArtifactModel["fieldRules"]) => validateWorkflow({ ...DEFAULT_WORKFLOW, artifacts: [...DEFAULT_WORKFLOW.artifacts, model("z", { fieldRules })] }, context).filter((i) => i.code === "artifact-rules");
  assert.equal(check({ One: rule("required"), Two: rule("optional") }).length, 0);
  assert.equal(check(undefined).length, 0);
  assert.match(check({ One: rule("required") })[0].message, /Z 1\.0\.0.*Two/);
  assert.match(check({ One: rule("required"), Two: rule("required"), Three: rule("required") })[0].message, /Three/);
  for (const bad of [{ requirement: "maybe", instructions: "x" }, { requirement: "required", instructions: " " }]) assert.equal(ArtifactModel.safeParse({ ...model("a"), fieldRules: { One: bad, Two: bad } }).success, false);
});

test("the text carries the move, the author and the round; the next ones answer the last of the open round", () => {
  const plan = model("plan", { startsRound: true }), done = model("done", { answers: ["plan"] });
  const first = writeArtifact(plan, input({ One: "a", Two: "b" }), move());
  assert.match(first.text, /^To Do → Done\nSchema: PLAN 1.0.0\nWorkflow version: 3\nArtifact: id1\nAuthor: Claude\nModel: m\nEffort: High\nRound: 1\n\n\*\*One\*\*\na/);
  assert.deepEqual(first.artifact, { id: "id1", modelId: "plan", name: "PLAN", round: 1 });
  const second = writeArtifact(done, input({ One: "a", Two: "b" }), move([first.artifact], "id2"));
  assert.match(second.text, /Round: 1\nPLAN: id1\n/);
  assert.equal(writeArtifact(plan, input({ One: "a", Two: "b" }), move([first.artifact, second.artifact], "id3")).artifact.round, 2);
});

test("the same template may be held at two versions, never twice at one", () => {
  const list = (...versions: string[]) => versions.map((version, i) => model(`m${i}`, { name: "Blueprint", version }));
  assert.equal(ArtifactModels.safeParse(list("1.0.0", "1.1.0")).success, true);
  assert.equal(ArtifactModels.safeParse(list("1.0.0", "1.0.0")).success, false);
});

test("the pill Template asks for its model, and points only to one that exists", () => {
  const document = DEFAULT_WORKFLOW;
  const directory = templateDirectory(DEFAULT_TEMPLATE, DEFAULT_WORKFLOW, "someone");
  const ask = (artifact?: ArtifactInput | null) => simulate(document, directory, { stateId: "to-do", toId: "in-progress", ownerId: "claude", actorId: "claude", itemType: "task", artifact });
  assert.equal(ask(null).decision, "DENY");
  assert.equal(ask().decision, "ALLOW");
  const blueprint = DEFAULT_WORKFLOW.artifacts[0];
  assert.equal(ask(input(Object.fromEntries(blueprint.sections.map((s) => [s, "x"])))).decision, "ALLOW");
  assert.match(ask(input({ ...Object.fromEntries(blueprint.sections.map((s) => [s, "x"])), Extra: "z" })).reason, /does not have: Extra/);
  assert.match(ask(input({ Objective: "x" })).reason, /misses: Execution Type, Verified baseline/);
  assert.equal(simulate(document, directory, { stateId: "to-do", toId: "cancelled", ownerId: null, actorId: "claude", itemType: "task", artifact: input({}) }).decision, "DENY");
  const broken = { ...document, artifacts: [] };
  const context = { capabilities: ["work_item.read", "work_item.comment"], statuses: [], storyStatuses: [], actors: directory.actors.map((a) => a.id) };
  assert.ok(validateWorkflow(broken, context).some((i) => i.code === "artifact-unknown"));
});

test("the artifact a Transition asks for is the one it points to, whatever the States are called", () => {
  const other = model("other", { sections: ["Goal"] });
  const transitions = DEFAULT_WORKFLOW.transitions.map((t) => (t.id === "to-do--in-progress" ? { ...t, guards: t.guards.map((g) => (g.pill === "artifact-required" ? { ...g, params: { artifact: "other" } } : g)) } : t));
  const changed = { ...DEFAULT_WORKFLOW, artifacts: [...DEFAULT_WORKFLOW.artifacts, other], transitions };
  const directory = templateDirectory(DEFAULT_TEMPLATE, DEFAULT_WORKFLOW, "someone");
  const ask = (sections: Record<string, string>) => simulate(changed, directory, { stateId: "to-do", toId: "in-progress", ownerId: "claude", actorId: "claude", itemType: "task", artifact: input(sections) });
  assert.equal(ask(Object.fromEntries(DEFAULT_WORKFLOW.artifacts[0].sections.map((s) => [s, "x"]))).decision, "DENY");
  assert.equal(ask({ Goal: "x" }).decision, "ALLOW");
});

test("#200: agent instructions and section instructions are never written into an artifact", () => {
  const model = ArtifactModel.parse({ id: "m", name: "M", version: "1.0.0", startsRound: false, answers: [], sections: ["Goal", "Proof"], agentInstructions: "AUTHOR_ONLY_200", fieldRules: { Goal: { requirement: "required", instructions: "SECTION_ONLY_200" }, Proof: { requirement: "optional", instructions: "p" } } });
  assert.equal(model.agentInstructions, "AUTHOR_ONLY_200");
  const { text } = writeArtifact(model, { model: "x", effort: "low", sections: { Goal: "g", Proof: "p" } }, { id: "a", from: "A", to: "B", author: "C", workflowVersion: 1, written: [] });
  assert.doesNotMatch(text, /AUTHOR_ONLY_200|SECTION_ONLY_200/);
  assert.match(text, /\*\*Goal\*\*\ng\n\n\*\*Proof\*\*\np$/);
});

test("#200: a section named like an inherited property is supplied only by its own key", () => {
  for (const name of ["constructor", "toString"]) {
    const ruled = (requirement: "required" | "required_allow_none" | "optional") => model("a", { sections: [name], fieldRules: { [name]: { requirement, instructions: "Say it." } } });
    const given = (value: string) => input(JSON.parse(`{"${name}":"${value}"}`));
    assert.match(artifactProblem(ruled("required"), input({}))!, new RegExp(`misses: ${name}\\.`));
    assert.equal(artifactProblem(ruled("optional"), input({})), null);
    assert.match(artifactProblem(ruled("required"), given("None"))!, /cannot be None/);
    assert.equal(artifactProblem(ruled("required"), given("present")), null);
    assert.doesNotMatch(writeArtifact(ruled("optional"), input({}), move()).text, /\*\*/);
    assert.equal(writeArtifact(ruled("required"), given("present"), move()).text.split(`**${name}**\npresent`).length, 2);
  }
});
