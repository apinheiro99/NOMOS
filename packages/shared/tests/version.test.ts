import assert from "node:assert/strict";
import test from "node:test";
import { Release, TemplateDraft, bump, compareReleases, readTemplates } from "../src/index.ts";

test("one version format, order and next number", () => {
  for (const bad of ["01.0.0", "1.0", "1.0.0000001"]) {
    assert.equal(Release.safeParse(bad).success, false, bad);
    assert.equal(TemplateDraft.shape.version.safeParse(bad).success, false, bad);
    assert.throws(() => readTemplates({ "a.md": `---\ntemplate_type: artifact\ntemplate_id: a\nversion: ${bad}\n---\n**A**\n` }), bad);
  }
  assert.ok(compareReleases("1.10.0", "1.9.9") > 0);
  assert.equal(compareReleases("2.0.0", "2.0.0"), 0);
  assert.deepEqual(["patch", "minor", "major"].map((l) => bump("1.2.3", l)), ["1.2.4", "1.3.0", "2.0.0"]);
});
