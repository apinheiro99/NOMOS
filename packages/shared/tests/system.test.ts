import assert from "node:assert/strict";
import test from "node:test";
import { BuildInfo } from "../src/index.ts";

test("BuildInfo requires both the build id and the commit", () => {
  assert.deepEqual(BuildInfo.parse({ build: "v1", commit: "abc" }), { build: "v1", commit: "abc" });
  assert.equal(BuildInfo.safeParse({ build: "v1" }).success, false);
});
