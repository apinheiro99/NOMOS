import { simulate, type ItemType, type Simulation } from "@nomos/shared";
import type { createActors } from "../actors/actors.js";
import { pick } from "../problem.js";
import type { Workflows } from "./workflows.js";

export type SimulationRequest = { from: string; to: string; actor: string; owner?: string; itemType: ItemType; version?: number };
/** `destinations`: where the workflow lets an item go from that State, so that a refusal also says what is possible. */
export type SimulationAnswer = Simulation & { version: number; destinations: string[] };

/** Answers with the same rules the editor uses: both call `simulate` of shared. It writes nothing. */
export const createSimulation = (workflows: Workflows, actors: ReturnType<typeof createActors>) =>
  async (projectId: string, { from, to, actor, owner, itemType, version: number }: SimulationRequest): Promise<SimulationAnswer> => {
    const version = number === undefined ? ((await workflows.versions(projectId)).find((v) => v.status === "active") ?? (await workflows.get(projectId))) : await workflows.get(projectId, number);
    const directory = await actors.get(projectId);
    const { transitions } = version.document;
    // Tasks and Stories have States of their own, and a name may be in both lists.
    const states = version.document.states.filter((s) => s.itemType === (itemType === "story" ? "story" : "task"));
    const state = pick(states, from, "state");
    const answer = simulate(version.document, directory, {
      stateId: state.id, toId: pick(states, to, "state").id, actorId: pick(directory.actors, actor, "actor").id,
      ownerId: owner === undefined ? null : pick(directory.actors, owner, "actor").id, itemType,
    });
    return { ...answer, version: version.number, destinations: transitions.filter((t) => t.from === state.id).flatMap((t) => states.filter((s) => s.id === t.to).map((s) => s.name)) };
  };
