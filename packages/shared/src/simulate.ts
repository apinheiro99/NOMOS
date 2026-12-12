import { DEFAULT_ACTOR, findPill } from "./pills.ts";
import type { ActorDirectory, ItemType } from "./project.ts";
import type { WorkflowDocument } from "./workflow.ts";

export type SimulationInput = {
  /** State the work item is in. */
  stateId: string;
  /** Destination asked for. */
  toId: string;
  /** Who asks. */
  actorId: string;
  itemType: ItemType;
  ownerId: string | null;
};

export type SimulationStep = { name: string; outcome: "pass" | "fail" | "planned"; detail: string };
export type Simulation = { decision: "ALLOW" | "DENY"; reason: string; steps: SimulationStep[] };

/** Decides a transition without writing anything. Deny by default: no Transition, no move. */
export function simulate(doc: WorkflowDocument, directory: ActorDirectory, input: SimulationInput): Simulation {
  const steps: SimulationStep[] = [];
  const deny = (name: string, detail: string): Simulation => ({ decision: "DENY", reason: detail, steps: [...steps, { name, outcome: "fail", detail }] });
  const state = (id: string) => doc.states.find((s) => s.id === id)?.name ?? "unknown State";
  const actorName = (id: string) => directory.actors.find((a) => a.id === id)?.name;
  const label = `${state(input.stateId)} → ${state(input.toId)}`;

  const transition = doc.transitions.find((t) => t.from === input.stateId && t.to === input.toId);
  if (!transition) return deny("Transition", `There is no Transition ${label}.`);
  steps.push({ name: "Transition", outcome: "pass", detail: `${label} exists.` });

  const actor = directory.actors.find((a) => a.id === input.actorId);
  if (!actor) return deny("Permission", "The actor does not belong to this project.");
  if (!actor.permissions.includes("execute")) return deny("Permission", `${actor.name} is not allowed to execute transitions.`);
  steps.push({ name: "Permission", outcome: "pass", detail: `${actor.name} can execute transitions.` });

  for (const use of transition.guards) {
    const pill = findPill(use.pill, use.version);
    if (pill?.id !== "owner-required") return deny(pill?.name ?? use.pill, `Unknown Guard ${use.pill} v${use.version}.`);
    if (input.ownerId === null) return deny(pill.name, "The work item has no owner. Assign one and try again.");
    steps.push({ name: pill.name, outcome: "pass", detail: `Owner: ${actorName(input.ownerId) ?? input.ownerId}.` });
  }

  for (const use of transition.effects) {
    const pill = findPill(use.pill, use.version);
    if (pill?.id !== "assign-actor") return deny(pill?.name ?? use.pill, `Unknown Effect ${use.pill} v${use.version}.`);
    const id = use.params.actor === DEFAULT_ACTOR ? directory.defaults[input.itemType] : use.params.actor;
    const assignee = id ? actorName(id) : undefined;
    if (!assignee) return deny(pill.name, use.params.actor === DEFAULT_ACTOR ? `The project has no default actor for a ${input.itemType}.` : "The actor to assign does not belong to this project.");
    steps.push({ name: pill.name, outcome: "planned", detail: `Would assign to ${assignee}.` });
  }
  return { decision: "ALLOW", reason: `${label} is allowed.`, steps };
}
