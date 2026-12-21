import { z } from "zod";
import type { ConnectorStatus } from "./project.ts";
import type { WorkflowDocument } from "./workflow.ts";

export const Change = z.object({ kind: z.enum(["added", "removed", "changed"]), subject: z.string(), detail: z.string(), /** The flow it belongs to. Absent: the workflow as a whole. */ itemType: z.string().optional() });
export type Change = z.infer<typeof Change>;

/** Everything an activation will do, shown before anyone confirms it. */
export const ActivationPlan = z.object({
  version: z.number().int().positive(),
  revision: z.number().int().positive(),
  replaces: z.number().int().positive().nullable(),
  changes: z.array(Change),
  /** Writes in the Connector, in order. */
  connectorWrites: z.array(z.string()),
});
export type ActivationPlan = z.infer<typeof ActivationPlan>;

/** The States whose linked column is not in the Connector any more. A column is linked by id: a different name breaks nothing. */
export const goneStates = ({ states }: WorkflowDocument, statuses: ConnectorStatus[], storyStatuses: ConnectorStatus[]) =>
  states.filter((s) => s.connectorStatus !== null && !(s.itemType === "story" ? storyStatuses : statuses).some((c) => c.id === s.connectorStatus));

/** The Connector no longer matches the active version. Governed changes stop; reads continue. */
export const Drift = z.object({ detectedAt: z.iso.datetime(), differences: z.array(z.string()).min(1) });
export type Drift = z.infer<typeof Drift>;
