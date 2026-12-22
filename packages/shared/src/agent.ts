import { z } from "zod";
import { Actor } from "./project.ts";
import { ConnectorLogin } from "./system.ts";

/** An agent that may call MCP: one thing with its token. `name` is its Connector account, and in each project it is the actor of that account. `account`: the same name when it has its own login, null when it uses the one of the Connector. Never the password. */
export const WakeKind = z.enum(["claude", "gpt"]);
export type WakeKind = z.infer<typeof WakeKind>;

export const AgentToken = z.object({ id: z.string().min(1), name: Actor.shape.name, createdAt: z.iso.datetime(), account: z.string().nullable(),
  /** Which wake text it reads: the one for Claude or the one for GPT. Optional so older clients still parse. */
  wakeKind: WakeKind.optional(),
  /** When its notifier token was made, and when a client last reported a wake for it. Null: none. */
  notifierCreatedAt: z.iso.datetime().nullable().optional(), lastWake: z.iso.datetime().nullable().optional() });
export type AgentToken = z.infer<typeof AgentToken>;

/** The login of an agent in the Connector: it only goes in, no answer carries the password. */
export const AgentLogin = ConnectorLogin.pick({ username: true, password: true });
export type AgentLogin = z.infer<typeof AgentLogin>;

/** `name` is the Connector account of the agent. With `password` the login is checked and saved together with the token. */
export const NewAgentToken = AgentToken.pick({ name: true }).extend({ password: z.string().min(1).optional(), wakeKind: WakeKind.optional(),
  /** The project to join in the same step: the agent, its token and its place in the project are saved together or not at all. `revision` is the one of the actors the person read. */
  join: z.object({ projectId: z.string().min(1), revision: z.number().int().min(1) }).optional() });

/** An agent leaves a project: the actor goes and the token is revoked in one step. All three fields are required: nothing is deduced. */
export const AgentLeave = z.object({ projectId: z.string().uuid(), actorId: z.string().uuid(), revision: z.number().int().min(1) });

export const AgentWakeKind = z.object({ wakeKind: WakeKind });

/** The answer of the creation, the only one that carries the token. */
export const CreatedAgentToken = AgentToken.extend({ token: z.string().min(1) });
export type CreatedAgentToken = z.infer<typeof CreatedAgentToken>;
