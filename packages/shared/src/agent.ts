import { z } from "zod";
import { Actor } from "./project.ts";

/** An agent that may call MCP. In each project it is the actor with this same name. */
export const AgentToken = z.object({ id: z.string().min(1), name: Actor.shape.name, createdAt: z.iso.datetime() });
export type AgentToken = z.infer<typeof AgentToken>;

export const NewAgentToken = AgentToken.pick({ name: true });

/** The answer of the creation, the only one that carries the token. */
export const CreatedAgentToken = AgentToken.extend({ token: z.string().min(1) });
export type CreatedAgentToken = z.infer<typeof CreatedAgentToken>;
