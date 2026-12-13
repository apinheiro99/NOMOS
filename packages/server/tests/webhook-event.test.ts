import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { readTaigaEvent } from "../dist/webhook-event.js";

const dir = path.resolve(import.meta.dirname, "fixtures/taiga-webhook");
const sample = (name: string) => readFileSync(path.join(dir, `${name}.json`), "utf8");

test("every captured Taiga payload becomes its entity and meanings", () => {
  const got = Object.fromEntries(readdirSync(dir).map((file) => {
    const event = readTaigaEvent(sample(file.replace(".json", "")))!;
    return [file.replace(".json", ""), [event.entity, event.action, event.project, ...event.meanings]];
  }));
  assert.deepEqual(got, {
    "story-create": ["userstory", "create", 67, { kind: "created" }],
    "story-status": ["userstory", "change", 67, { kind: "status-moved", from: "New", to: "In progress" }],
    "story-comment": ["userstory", "change", 67, { kind: "commented" }],
    "story-delete": ["userstory", "delete", 67, { kind: "deleted" }],
    "task-create": ["task", "create", 67, { kind: "created" }],
    "task-status": ["task", "change", 67, { kind: "status-moved", from: "New", to: "In progress" }],
    "task-assign": ["task", "change", 67, { kind: "assigned", from: null, to: "NOMOS" }],
    "task-comment": ["task", "change", 67, { kind: "commented" }],
    "task-delete": ["task", "delete", 67, { kind: "deleted" }],
  });
  assert.deepEqual(readTaigaEvent(sample("task-status")), readTaigaEvent(sample("task-status")));
});

test("a shape that was never seen is unknown, not guessed", () => {
  const known = JSON.parse(sample("task-status"));
  for (const other of [
    { ...known, type: "issue" },
    { ...known, action: "move" },
    { ...known, change: undefined },
    { ...known, change: { ...known.change, diff: { status: 3 } } },
    { ...known, data: { ...known.data, project: undefined } },
  ]) assert.equal(readTaigaEvent(JSON.stringify(other)), null);
  assert.equal(readTaigaEvent("not json"), null);
});
