import assert from "node:assert/strict";
import { test } from "node:test";
import { buildShards, childYaml } from "../scripts/ci-tests.ts";

const files = ["a", "b", "c", "d"];

test("without history every file runs once, on one shard", () => {
  assert.deepEqual(buildShards(files, []), [files]);
});

test("with history the measured work decides the shards, longest first", () => {
  const history = [{ path: "a", duration_ms: 100_000 }, { path: "b", duration_ms: 40_000 }, { path: "c", duration_ms: 40_000 }];
  assert.deepEqual(buildShards(files, history), [["a"], ["b", "d"], ["c"]]);
});

test("a reused validation runs no test and republishes the timings", () => {
  assert.match(childYaml(1, 1, false), /"Tests: Unit":[\s\S]*"Tests: UI":/);
  const reused = childYaml(1, 1, true);
  assert.doesNotMatch(reused, /Tests: /);
  assert.match(reused, /test-history/);
});
