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
