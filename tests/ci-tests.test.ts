import assert from "node:assert/strict";
import { test } from "node:test";
import { buildShards, childYaml, shardCount } from "../scripts/ci-tests.ts";

const files = ["a", "b", "c", "d"];

test("without a measured time everything runs on one shard", () => {
  assert.equal(shardCount(undefined), 1);
  assert.deepEqual(buildShards(files, [], 1), [files]);
});

test("the wall time of the last run decides the shards, not the sum of the file times", () => {
  assert.equal(shardCount(50_000), 1);
  assert.equal(shardCount(200_000), 3);
  assert.equal(shardCount(10_000_000), 16);
});

test("the file times only balance the shards, longest first", () => {
  const history = [{ path: "a", duration_ms: 100_000 }, { path: "b", duration_ms: 40_000 }, { path: "c", duration_ms: 40_000 }];
  assert.deepEqual(buildShards(files, history, 3), [["a"], ["b", "d"], ["c"]]);
});

test("a reused validation runs no test and republishes the timings", () => {
  assert.match(childYaml(1, 1, false), /"Tests: Unit":[\s\S]*"Tests: UI":/);
  const reused = childYaml(1, 1, true);
  assert.doesNotMatch(reused, /Tests: /);
  assert.match(reused, /test-history/);
});
