import { z } from "zod";

// The official catalog. A pill is a capability shipped with NOMOS; configuration composes pills, it never defines new ones.

/** Parameter kinds the UI knows how to edit. `actor` accepts an actor id or DEFAULT_ACTOR. */
export type PillParam = { name: string; label: string; kind: "actor" };

export type Pill = {
  id: string;
  version: number;
  kind: "guard" | "effect";
  name: string;
  description: string;
  params: readonly PillParam[];
  /** Connector capability the pill needs. */
  requires: string;
};

/** The project's default actor for the type of the work item. */
export const DEFAULT_ACTOR = "default";

export const PILLS: readonly Pill[] = [
  {
    id: "owner-required",
    version: 1,
    kind: "guard",
    name: "Owner Required",
    description: "The work item must have an owner before it can move.",
    params: [],
    requires: "work_item.read",
  },
  {
    id: "assign-actor",
    version: 1,
    kind: "effect",
    name: "Assign Actor",
    description: "Assigns the work item to an actor after the transition.",
    params: [{ name: "actor", label: "Actor", kind: "actor" }],
    requires: "work_item.assign",
  },
];

export const findPill = (id: string, version: number): Pill | undefined => PILLS.find((p) => p.id === id && p.version === version);

/** Parameters must be exactly the declared ones, all filled in. */
export function pillParams(pill: Pill) {
  return z.strictObject(Object.fromEntries(pill.params.map((p) => [p.name, z.string().min(1)])));
}
