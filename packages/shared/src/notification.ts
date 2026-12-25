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
  /** What the move was, kept when the pointer was written. Null on pointers older than that, and on assigned work found live. */
  projectName: z.string().nullable().optional(),
  itemTitle: z.string().nullable().optional(),
  fromState: z.string().nullable().optional(),
  toState: z.string().nullable().optional(),
  movedBy: z.string().nullable().optional(),
  /** The wake text for this reader, filled in by the server from the settings. Clients send it unchanged. */
  renderedText: z.string().optional(),
  /** The time of the message this pointer wakes with, filled in by the server: between messages for a move, between reminders for a waiting card. */
  waitMinutes: z.number().int().min(0).optional(),
});
export type Notification = z.infer<typeof Notification>;

/** The answer that creates the notification credential of an agent, the only one that carries the token. */
export const CreatedNotifierToken = z.object({ agentId: z.string().min(1), token: z.string().min(1) });
export type CreatedNotifierToken = z.infer<typeof CreatedNotifierToken>;

/** The variables a wake text may use, and what each stands for. The server fills them in; an unknown one is refused on save. */
export const WAKE_VARIABLES = { "{project}": "Project name", "{card}": "Card number", "{title}": "Card title", "{from}": "State it left", "{to}": "State it went to", "{by}": "Who moved it" } as const;

/** What a waiting card can say: it was found assigned, so no move is known. */
export const ASSIGNED_VARIABLES: readonly string[] = ["{project}", "{card}"];

/** The wake texts, the same for every agent and every project: `text` for a card that moved, `assignedText` for one that is waiting on the agent. */
export const NotificationSettings = z.object({
  text: z.string().trim().min(1).max(500), assignedText: z.string().trim().min(1).max(500),
  /** Minutes: the shortest time between two messages about moves (0: at once), and how often a waiting card is said again. */
  textWait: z.number().int().min(0).max(1440), assignedEvery: z.number().int().min(1).max(1440),
});
export type NotificationSettings = z.infer<typeof NotificationSettings>;

/** One wake a client reported. No text of the wake is kept. */
export const Wake = z.object({ id: z.string(), at: z.iso.datetime(), projectName: z.string().nullable(), agent: z.string(), itemRef: z.number().int(), fromState: z.string().nullable(), toState: z.string().nullable(), result: z.enum(["sent", "failed"]) });
export type Wake = z.infer<typeof Wake>;
