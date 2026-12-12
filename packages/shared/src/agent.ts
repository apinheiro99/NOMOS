import { z } from "zod";
import { Actor } from "./project.ts";
import { ConnectorLogin } from "./system.ts";

/** An agent that may call MCP. In each project it is the actor with this same name. `account`: the Connector account it acts with, null when it uses the one of the Connector. Never the password. */
export const AgentToken = z.object({ id: z.string().min(1), name: Actor.shape.name, createdAt: z.iso.datetime(), account: z.string().nullable() });
export type AgentToken = z.infer<typeof AgentToken>;

/** The login of an agent in the Connector: it only goes in, no answer carries the password. */
export const AgentLogin = ConnectorLogin.pick({ username: true, password: true });
export type AgentLogin = z.infer<typeof AgentLogin>;

export const NewAgentToken = AgentToken.pick({ name: true });

/** The answer of the creation, the only one that carries the token. */
export const CreatedAgentToken = AgentToken.extend({ token: z.string().min(1) });
export type CreatedAgentToken = z.infer<typeof CreatedAgentToken>;
