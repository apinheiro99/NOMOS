import { z } from "zod";

/** A pointer to a workflow event that already happened. It carries no instruction and no evidence: whoever receives it reads the current state in NOMOS before acting. */
export const Notification = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  /** transition: the inbox row written after a move. assigned: found live in the Connector, when no row waits for it. */
  eventType: z.enum(["transition", "assigned"]),
  itemKind: z.enum(["task", "story"]),
  itemRef: z.number().int().positive(),
  fromActor: z.string().min(1),
  toActor: z.string().min(1),
  createdAt: z.iso.datetime(),
});
export type Notification = z.infer<typeof Notification>;

/** The answer that creates the notification credential of an agent, the only one that carries the token. */
export const CreatedNotifierToken = z.object({ agentId: z.string().min(1), token: z.string().min(1) });
export type CreatedNotifierToken = z.infer<typeof CreatedNotifierToken>;
