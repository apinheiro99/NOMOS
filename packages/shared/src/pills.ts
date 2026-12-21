import { z } from "zod";

// The official catalog. A pill is a capability shipped with NOMOS; configuration composes pills, it never defines new ones.

/** Parameter kinds the UI knows how to edit. `actor` accepts an actor id or DEFAULT_ACTOR; `artifact`, the id of an artifact of the workflow; `choice`, one of `options`. */
export type PillParam = { name: string; label: string; kind: "actor" | "artifact" | "choice"; options?: readonly string[] };

export type Pill = {
  id: string;
  version: number;
  kind: "guard" | "effect";
  /** It gives the item to someone; a Transition has one of these at most. */
  assigns?: true;
  name: string;
  description: string;
  params: readonly PillParam[];
  /** Connector capability the pill needs. */
  requires: string;
  /** Set when the pill only makes sense for the Transitions of one kind of item. */
  item?: "story";
};

/** The project's default actor for the type of the work item. */
export const DEFAULT_ACTOR = "default";

export const PILLS: readonly Pill[] = [
  {
    id: "owner-required",
    version: 1,
    kind: "guard",
    name: "Require Assignee",
    description: "The work item must have an owner before it can move.",
    params: [],
    requires: "work_item.read",
  },
  {
    id: "artifact-required",
    version: 1,
    kind: "guard",
    name: "Template",
    description: "Whoever moves the work item must write an artifact. It becomes a comment of the item.",
    params: [{ name: "artifact", label: "Artifact", kind: "artifact" }],
    requires: "work_item.comment",
  },
  {
    id: "actor-required",
    version: 1,
    kind: "guard",
    name: "Only This Actor Moves",
    description: "Only this actor can take the Transition, besides the permission to execute.",
    params: [{ name: "actor", label: "Actor", kind: "actor" }],
    requires: "work_item.read",
  },
  {
    id: "tasks-closed",
    version: 1,
    kind: "guard",
    name: "All Tasks closed",
    description: "Every Task of the Story must be in a final State. On a Transition that leaves the Story's active State, NOMOS also takes it by itself when the last Task closes.",
    params: [],
    requires: "work_item.read",
    item: "story",
  },
  {
    id: "assign-actor",
    assigns: true,
    version: 1,
    kind: "effect",
    name: "Assign To",
    description: "Assigns the work item to an actor after the transition.",
    params: [{ name: "actor", label: "Actor", kind: "actor" }],
    requires: "work_item.assign",
  },
  {
    id: "assign-recipient",
    assigns: true,
    version: 1,
    kind: "effect",
    name: "Assign To Requested",
    description: "Assigns the work item to the actor the requester named in the Recipient actor section of this Transition's artifact.",
    params: [{ name: "artifact", label: "Artifact", kind: "artifact" }],
    requires: "work_item.assign",
  },
  {
    id: "assign-author",
    assigns: true,
    version: 1,
    kind: "effect",
    name: "Return To Author",
    description: "Assigns the work item back to the author of the latest artifact of this model written on it.",
    params: [{ name: "artifact", label: "Artifact", kind: "artifact" }],
    requires: "work_item.assign",
  },
  {
    id: "set-blocked",
    version: 1,
    kind: "effect",
    name: "Set Blocked",
    description: "Blocks or unblocks the work item in the same write as the move.",
    params: [{ name: "value", label: "Blocked", kind: "choice", options: ["true", "false"] }],
    requires: "work_item.block",
  },
];

export const findPill = (id: string, version: number): Pill | undefined => PILLS.find((p) => p.id === id && p.version === version);

/** Parameters must be exactly the declared ones, all filled in. */
export function pillParams(pill: Pill) {
  return z.strictObject(Object.fromEntries(pill.params.map((p) => [p.name, p.options ? z.enum(p.options as [string, ...string[]]) : z.string().min(1)])));
}

export const isAssign = (pillId: string): boolean => PILLS.some((p) => p.id === pillId && p.assigns);
