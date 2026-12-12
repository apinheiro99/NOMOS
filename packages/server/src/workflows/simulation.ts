import { simulate, type ItemType, type Simulation } from "@nomos/shared";
import type { createActors } from "../actors/actors.js";
import { Problem } from "../problem.js";
import type { Workflows } from "./workflows.js";

export type SimulationRequest = { from: string; to: string; actor: string; owner?: string; itemType: ItemType; version?: number };
/** `destinations`: where the workflow lets an item go from that State, so that a refusal also says what is possible. */
export type SimulationAnswer = Simulation & { version: number; destinations: string[] };

/** Finds by id or by name, ignoring case. A name that fits nothing, or two things, is refused with the names that exist. */
export function pick<T extends { id: string; name: string }>(items: readonly T[], wanted: string, what: "state" | "actor"): T {
  const same = (name: string) => name.trim().toLowerCase() === wanted.trim().toLowerCase();
  const found = items.filter((x) => x.id === wanted);
  const matches = found.length > 0 ? found : items.filter((x) => same(x.name));
  if (matches.length === 1) return matches[0];
  const names = items.map((x) => x.name).join(", ");
  throw new Problem(422, `unknown-${what}`, `Unknown ${what}`, matches.length > 1 ? `More than one ${what} is called "${wanted}". Use its id.` : `There is no ${what} "${wanted}". Choose one of: ${names}.`);
}

/** Answers with the same rules the editor uses: both call `simulate` of shared. It writes nothing. */
export const createSimulation = (workflows: Workflows, actors: ReturnType<typeof createActors>) =>
  async (projectId: string, { from, to, actor, owner, itemType, version: number }: SimulationRequest): Promise<SimulationAnswer> => {
    const version = number === undefined ? ((await workflows.versions(projectId)).find((v) => v.status === "active") ?? (await workflows.get(projectId))) : await workflows.get(projectId, number);
    const directory = await actors.get(projectId);
    const { states, transitions } = version.document;
    const state = pick(states, from, "state");
    const answer = simulate(version.document, directory, {
      stateId: state.id, toId: pick(states, to, "state").id, actorId: pick(directory.actors, actor, "actor").id,
      ownerId: owner === undefined ? null : pick(directory.actors, owner, "actor").id, itemType,
    });
    return { ...answer, version: version.number, destinations: transitions.filter((t) => t.from === state.id).flatMap((t) => states.filter((s) => s.id === t.to).map((s) => s.name)) };
  };
