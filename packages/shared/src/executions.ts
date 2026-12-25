import { z } from "zod";
import { ArtifactModel } from "./artifacts.ts";

/** Where an item can go for one actor, and the artifact each destination asks for. */
export const ItemTransitions = z.object({
  item: z.number(), subject: z.string(), state: z.string(), owner: z.string().nullable(), workflowVersion: z.number(),
  transitions: z.array(z.object({
    to: z.string(), decision: z.enum(["ALLOW", "DENY"]), reason: z.string(),
    artifact: ArtifactModel.pick({ name: true, version: true, sections: true, fieldRules: true, agentInstructions: true }).optional(),
  })),
});
export type ItemTransitions = z.infer<typeof ItemTransitions>;

/** What a governed move answered. UNCERTAIN: nobody knows whether the Connector wrote; it must not be repeated. */
export const Execution = z.object({
  decision: z.enum(["ALLOW", "DENY", "UNCERTAIN"]), reason: z.string(), item: z.number(), from: z.string(), to: z.string(), destinations: z.array(z.string()),
});
export type Execution = z.infer<typeof Execution>;
