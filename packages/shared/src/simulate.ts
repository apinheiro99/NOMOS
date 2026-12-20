import { artifactProblem, recipientOf, type ArtifactInput, type ArtifactModel } from "./artifacts.ts";
import { DEFAULT_ACTOR, findPill } from "./pills.ts";
import { defaultActorId, type ActorDirectory, type ExecutionType, type ItemType } from "./project.ts";
import type { Transition, WorkflowDocument } from "./workflow.ts";

export type SimulationInput = {
  /** State the work item is in. */
  stateId: string;
  /** Destination asked for. */
  toId: string;
  /** Who asks. */
  actorId: string;
  itemType: ItemType;
  /** The Execution Type of the Task, when it has one. Only the default actor depends on it. */
  executionType?: ExecutionType | null;
  ownerId: string | null;
  /** Numbers of the Tasks of a Story that are not in a final State. Left out when it is not known: the guard Tasks Closed then only says what it will need. */
  openTasks?: readonly number[];
  /** What came with the request. Left out when the question is only whether the move exists: the answer then says what it will need. */
  artifact?: ArtifactInput | null;
};

export type SimulationStep = { name: string; outcome: "pass" | "fail" | "planned"; detail: string };
export type Simulation = { decision: "ALLOW" | "DENY"; reason: string; steps: SimulationStep[] };

/** The artifact a Transition asks for. */
export function requiredArtifact(doc: WorkflowDocument, transition: Transition): ArtifactModel | undefined {
  const id = transition.guards.find((g) => g.pill === "artifact-required")?.params.artifact;
  return doc.artifacts.find((a) => a.id === id);
}

/** The actor that holds an item, from its account in the Connector: the one who asks when the account is theirs, else the first with it, else the account itself (nobody of the project). */
export function assigneeId({ actors }: ActorDirectory, account: string | null, askerId: string): string | null {
  if (account === null) return null;
  const holders = actors.filter((a) => a.account === account);
  return (holders.find((a) => a.id === askerId) ?? holders[0])?.id ?? account;
}

/** The assignee owns the card: only the assignee moves it and comments on it, and nobody does when it has none. Null when this actor may. */
export function assigneeRefusal({ actors }: ActorDirectory, ownerId: string | null, actorId: string, does: "moves" | "comments on" = "moves"): string | null {
  if (ownerId === null) return `The item has no assignee, so nobody ${does} it.`;
  return ownerId === actorId ? null : `Only ${actors.find((a) => a.id === ownerId)?.name ?? ownerId} ${does} it: the item is assigned to them.`;
}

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

  const notTheirs = assigneeRefusal(directory, input.ownerId, actor.id);
  if (notTheirs) return deny("Assignee", notTheirs);
  steps.push({ name: "Assignee", outcome: "pass", detail: `${actor.name} is the assignee.` });

  for (const use of transition.guards) {
    const pill = findPill(use.pill, use.version);
    if (pill?.id === "owner-required") {
      if (input.ownerId === null) return deny(pill.name, "The work item has no owner. Assign one and try again.");
      steps.push({ name: pill.name, outcome: "pass", detail: `Owner: ${actorName(input.ownerId) ?? input.ownerId}.` });
    } else if (pill?.id === "actor-required") {
      const id = use.params.actor === DEFAULT_ACTOR ? defaultActorId(directory, input.itemType, input.executionType) : use.params.actor;
      const required = id ? actorName(id) : undefined;
      if (!required) return deny(pill.name, "The actor this Transition asks for does not belong to this project.");
      if (id !== input.actorId) return deny(pill.name, `Only ${required} can take ${label}.`);
      steps.push({ name: pill.name, outcome: "pass", detail: `${required} takes this Transition.` });
    } else if (pill?.id === "tasks-closed") {
      if (input.itemType !== "story") return deny(pill.name, "Only a Story has Tasks to close.");
      if (input.openTasks === undefined) steps.push({ name: pill.name, outcome: "planned", detail: "Needs every Task of the Story closed." });
      else if (input.openTasks.length > 0) return deny(pill.name, `The Story still has open Tasks: ${input.openTasks.map((r) => `#${r}`).join(", ")}.`);
      else steps.push({ name: pill.name, outcome: "pass", detail: "Every Task of the Story is closed." });
    } else if (pill?.id === "artifact-required") {
      const model = requiredArtifact(doc, transition);
      if (!model) return deny(pill.name, "The artifact this Transition asks for does not exist in the workflow.");
      const problem = input.artifact === undefined ? null : artifactProblem(model, input.artifact);
      if (problem) return deny(pill.name, problem);
      const title = `${model.name} ${model.version}`;
      steps.push({ name: pill.name, outcome: input.artifact ? "pass" : "planned", detail: input.artifact ? `${title} is complete.` : `Needs the artifact ${title}.` });
    } else return deny(pill?.name ?? use.pill, `Unknown Guard ${use.pill} v${use.version}.`);
  }
  if (input.artifact && !requiredArtifact(doc, transition)) return deny("Artifact", `${label} takes no artifact, so it would be lost. Send the move without it.`);

  for (const use of transition.effects) {
    const pill = findPill(use.pill, use.version);
    if (pill?.id === "set-blocked") {
      steps.push({ name: pill.name, outcome: "planned", detail: use.params.value === "true" ? "Would block the item." : "Would unblock the item." });
      continue;
    }
    if (pill?.id === "assign-recipient") {
      if (requiredArtifact(doc, transition)?.id !== use.params.artifact) return deny(pill.name, "Assign Recipient reads the artifact this Transition asks for.");
      if (input.artifact === undefined) { steps.push({ name: pill.name, outcome: "planned", detail: "Would assign to the actor named in Recipient actor." }); continue; }
      const recipient = recipientOf(directory.actors, input.artifact);
      if (!recipient) return deny(pill.name, "Recipient actor does not name an actor of this project.");
      steps.push({ name: pill.name, outcome: "planned", detail: `Would assign to ${recipient.name}.` });
      continue;
    }
    if (pill?.id === "assign-author") {
      steps.push({ name: pill.name, outcome: "planned", detail: "Would assign to the author of the latest artifact of that model on the item." });
      continue;
    }
    if (pill?.id !== "assign-actor") return deny(pill?.name ?? use.pill, `Unknown Effect ${use.pill} v${use.version}.`);
    const id = use.params.actor === DEFAULT_ACTOR ? defaultActorId(directory, input.itemType, input.executionType) : use.params.actor;
    const assignee = id ? actorName(id) : undefined;
    if (!assignee) return deny(pill.name, use.params.actor === DEFAULT_ACTOR ? `The project has no default actor for a ${input.itemType}.` : "The actor to assign does not belong to this project.");
    steps.push({ name: pill.name, outcome: "planned", detail: `Would assign to ${assignee}.` });
  }
  return { decision: "ALLOW", reason: `${label} is allowed.`, steps };
}
