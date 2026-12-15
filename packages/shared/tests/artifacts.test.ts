import assert from "node:assert/strict";
import test from "node:test";
import { ArtifactInput, DEFAULT_TEMPLATE, DEFAULT_WORKFLOW, artifactProblem, simulate, templateDirectory, validateWorkflow, writeArtifact, type ArtifactModel, type WrittenArtifact } from "../src/index.ts";

const model = (id: string, patch: Partial<ArtifactModel> = {}): ArtifactModel => ({ id, name: id.toUpperCase(), version: "1.0.0", startsRound: false, answers: [], sections: ["One", "Two"], ...patch });
const input = (sections: Record<string, string>) => ({ model: "m", effort: "High", sections });
const move = (written: WrittenArtifact[] = [], id = "id1") => ({ id, from: "To Do", to: "Done", author: "Claude", written });

test("an artifact misses a section only when it is absent or blank; one more section is accepted and written last", () => {
  const m = model("a");
  assert.match(artifactProblem(m, null)!, /needs the artifact A 1.0.0.*One, Two/);
  assert.match(artifactProblem(m, input({ One: "x", Two: "  " }))!, /misses: Two/);
  assert.equal(artifactProblem(m, input({ One: "x", Two: "y", Extra: "z" })), null);
  const { text } = writeArtifact(m, input({ Extra: "z", Two: "y", One: "x", Blank: " " }), move());
  assert.deepEqual(text.split("\n\n").slice(1), ["**One**\nx", "**Two**\ny", "**Extra**\nz"]);
  assert.equal(ArtifactInput.safeParse(input({ "bad*": "x" })).success, false);
});

test("the text carries the move, the author and the round; the next ones answer the last of the open round", () => {
  const plan = model("plan", { startsRound: true }), done = model("done", { answers: ["plan"] });
  const first = writeArtifact(plan, input({ One: "a", Two: "b" }), move());
  assert.match(first.text, /^To Do → Done\nSchema: PLAN 1.0.0\nArtifact: id1\nAuthor: Claude\nModel: m\nEffort: High\nRound: 1\n\n\*\*One\*\*\na/);
  assert.deepEqual(first.artifact, { id: "id1", modelId: "plan", name: "PLAN", round: 1 });
  const second = writeArtifact(done, input({ One: "a", Two: "b" }), move([first.artifact], "id2"));
  assert.match(second.text, /Round: 1\nPLAN: id1\n/);
  assert.equal(writeArtifact(plan, input({ One: "a", Two: "b" }), move([first.artifact, second.artifact], "id3")).artifact.round, 2);
});

test("the pill Artifact Required asks for its model, and points only to one that exists", () => {
  const document = DEFAULT_WORKFLOW;
  const directory = templateDirectory(DEFAULT_TEMPLATE, DEFAULT_WORKFLOW, "someone");
  const ask = (artifact?: ArtifactInput | null) => simulate(document, directory, { stateId: "to-do", toId: "in-progress", ownerId: "claude", actorId: "claude", itemType: "task", artifact });
  assert.equal(ask(null).decision, "DENY");
  assert.equal(ask().decision, "ALLOW");
  const blueprint = DEFAULT_WORKFLOW.artifacts[0];
  assert.equal(ask(input(Object.fromEntries(blueprint.sections.map((s) => [s, "x"])))).decision, "ALLOW");
  assert.match(ask(input({ Objective: "x" })).reason, /misses: Verified baseline/);
  assert.equal(simulate(document, directory, { stateId: "to-do", toId: "cancelled", ownerId: null, actorId: "claude", itemType: "task", artifact: input({}) }).decision, "DENY");
  const broken = { ...document, artifacts: [] };
  const context = { capabilities: ["work_item.read", "work_item.comment"], statuses: [], storyStatuses: [], actors: directory.actors.map((a) => a.id) };
  assert.ok(validateWorkflow(broken, context).some((i) => i.code === "artifact-unknown"));
});

test("card descriptions render canonical section headings instead of trusting agent markdown", async () => {
  const { formatCardDescription } = await import("../src/index.ts");
  assert.equal(
    formatCardDescription("Purpose\nOne\n\n**Context**\nTwo\n\nWhat to do\nThree"),
    "**Purpose**\nOne\n\n**Context**\nTwo\n\n**What to do**\nThree",
  );
  assert.equal(formatCardDescription("Plain free text\nPurpose in a sentence"), "Plain free text\nPurpose in a sentence");
});
