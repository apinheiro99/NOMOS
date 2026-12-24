import { test } from "node:test";
import assert from "node:assert/strict";
import type { WorkflowDocument } from "@nomos/shared";
import { dehydrate, fromLibrary } from "../dist/templates/references.js";

const artifact = { id: "a", name: "Blueprint", templateId: "gone", version: "1.0.0", startsRound: false, sections: ["Scope"], fieldRules: {} };
const document = (a: object) => ({ artifacts: [a] }) as unknown as WorkflowDocument;

test("a reference to a template the library does not hold is refused, never dropped", () => {
  assert.throws(() => dehydrate(document(artifact), []), { message: /library does not hold/ });
  const own: Record<string, unknown> = { ...artifact };
  delete own.templateId;
  assert.deepEqual(dehydrate(document(own), []).artifacts, [own]);
});

test("the shipped workflow keeps the text of a deleted template as its own", () => {
  const shipped = fromLibrary(document(artifact), []);
  assert.equal("templateId" in shipped.artifacts[0], false);
  assert.doesNotThrow(() => dehydrate(shipped, []));
});

test("#200: a referenced template owns its instructions; an inline artifact keeps its own", () => {
  const row = { id: "t", version: "1.0.0", type: "artifact", name: "Blueprint", body: "**Scope**\nx", field_rules: { Scope: { requirement: "required" as const, instructions: "x" } }, agent_instructions: "AUTHOR_ONLY_200", starts_round: false };
  const rows = [row, { ...row, version: "2.0.0", agent_instructions: "OTHER_200" }];
  const referenced = { id: "a", name: "Blueprint", templateId: "t", version: "1.0.0", startsRound: false, answers: [], sections: ["Scope"], fieldRules: row.field_rules };
  const whole = (a: object) => ({ name: "w", artifacts: [a], states: [], transitions: [] }) as unknown as WorkflowDocument;
  // What the database keeps names the template and carries none of its content; an old document that sends none is accepted.
  for (const sent of [referenced, { ...referenced, agentInstructions: "AUTHOR_ONLY_200" }]) assert.deepEqual(dehydrate(whole(sent), rows).artifacts, [{ id: "a", templateId: "t", version: "1.0.0", answers: [] }]);
  assert.throws(() => dehydrate(whole({ ...referenced, agentInstructions: "OTHER_200" }), rows), { message: /belongs to the template library/ });
  const own: Record<string, unknown> = { ...referenced, agentInstructions: "MINE" };
  delete own.templateId;
  assert.equal((dehydrate(whole(own), rows).artifacts![0] as Record<string, unknown>).agentInstructions, "MINE");
  assert.equal(fromLibrary(whole(referenced), rows).artifacts[0].agentInstructions, "AUTHOR_ONLY_200");
});
