import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_WORKFLOW, emptyDirectory, simulate, type ActorDirectory, type GovernedItem } from "../src/index.ts";

/** Every move the shipped workflow draws. Written by hand: a changed graph must be changed here too. */
const DRAWN: Record<GovernedItem, Record<string, string[]>> = {
  task: {
    "To Do": ["In Progress", "Human Decision", "Cancelled"],
    "In Progress": ["Validation", "Request", "Human Decision", "To Do", "Cancelled"],
    "Request": ["In Progress", "Human Decision", "Cancelled"],
    "Validation": ["Done", "In Progress", "Human Decision", "To Do", "Cancelled"],
    "Human Decision": ["Validation", "Cancelled"],
  },
  story: {
    "Ready": ["In Progress", "Human Decision", "Cancelled"],
    "In Progress": ["Validation", "Human Decision", "Cancelled"],
    "Validation": ["Done", "In Progress", "Human Decision", "Cancelled"],
    "Human Decision": ["Validation", "Cancelled"],
  },
};
/** Only the Product Owner takes these. */
const OWNER_ONLY = "Human Decision";

const owner = emptyDirectory().actors[0];
const directory: ActorDirectory = { ...emptyDirectory(), defaults: { story: "agent", task: "agent", issue: null }, actors: [owner, { ...owner, id: "agent", name: "Agent", account: "agent" }, { ...owner, id: "reader", name: "Reader", account: "reader", permissions: ["read"] }] };
const statesOf = (type: GovernedItem) => DEFAULT_WORKFLOW.states.filter((s) => s.itemType === type);

test("transition matrix: drawn moves are allowed, every other pair of States is denied, for each kind of actor and assignee", () => {
  for (const type of ["task", "story"] as const) {
    for (const from of statesOf(type)) for (const to of statesOf(type)) {
      const drawn = DRAWN[type][from.name]?.includes(to.name) ?? false;
      const ownerOnly = drawn && from.name.endsWith(OWNER_ONLY);
      for (const [actorId, allowed] of [["owner", drawn], ["agent", drawn && !ownerOnly], ["reader", false], ["stranger", false]] as const) {
        // Asked by the assignee, then about a card of somebody else and of nobody: those are never allowed.
        for (const ownerId of [actorId, actorId === "owner" ? "agent" : "owner", null]) {
          const { decision, reason } = simulate(DEFAULT_WORKFLOW, directory, { stateId: from.id, toId: to.id, actorId, itemType: type, ownerId, openTasks: [] });
          assert.equal(decision, allowed && ownerId === actorId ? "ALLOW" : "DENY", `${type}: ${from.name} → ${to.name} by ${actorId}, assignee ${ownerId}: ${reason}`);
        }
      }
    }
  }
});

test("transition matrix: a Task State and a Story State are never joined", () => {
  for (const task of statesOf("task")) for (const story of statesOf("story")) {
    for (const [stateId, toId] of [[task.id, story.id], [story.id, task.id]]) assert.equal(simulate(DEFAULT_WORKFLOW, directory, { stateId, toId, actorId: "owner", itemType: "task", ownerId: "owner" }).decision, "DENY");
  }
});
