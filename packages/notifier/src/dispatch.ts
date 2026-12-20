import type { Notification } from "@nomos/shared";
import type { Inbox } from "./inbox.ts";

/** The only text of a wake-up. It is made from the pointer, never written by anyone. */
export const wakeText = (n: Pick<Notification, "projectId" | "itemKind" | "itemRef">): string =>
  `NOMOS: ${n.itemKind} #${n.itemRef} of project ${n.projectId} needs you. Read it in NOMOS before acting.`;

export type Dispatch<Endpoint> = {
  inbox: Pick<Inbox, "pending">;
  /** The projects this client serves. Each is polled by itself, so a pointer can only come back through its own project. */
  projects: () => string[];
  /** Where to wake this pointer, or undefined when nothing is registered for it. */
  route: (notification: Notification) => Endpoint | undefined;
  /** Mechanical wake-up with the fixed text. It may fail: the pointer stays in NOMOS and is tried again. */
  send: (endpoint: Endpoint, text: string, notification: Notification) => Promise<void>;
  /** An endpoint that failed. The client may drop that one route. */
  failed?: (endpoint: Endpoint, error: Error) => void;
  /** Do not wake the same pointer again before this many ms. A wake-up is not a read: the pointer lasts until the agent reads it in NOMOS. */
  renotifyMs?: number;
  /** When each item was last woken. A client that can be restarted keeps it and passes it back. */
  lastWake?: Map<string, number>;
  now?: () => number;
  log?: (line: string) => void;
};

/** One polling round. Delivery is at-least-once; a repeated or late wake-up is harmless because the agent reads the current state in NOMOS. A failure never reaches NOMOS. Logs carry ids only. */
export function createDispatcher<Endpoint>({ inbox, projects, route, send, failed, renotifyMs = 5 * 60_000, lastWake = new Map<string, number>(), now = Date.now, log = () => {} }: Dispatch<Endpoint>) {
  // One wake per item and actor: two pointers to the same item (a move and the live assignment) are one reason to wake.
  const keyOf = (n: Notification) => `${n.projectId}/${n.toActor}/${n.itemKind}/${n.itemRef}`;
  return {
    async tick(): Promise<{ woken: number; unrouted: number; errors: number }> {
      const result = { woken: 0, unrouted: 0, errors: 0 };
      for (const projectId of projects()) {
        let pending: Notification[];
        try {
          pending = await inbox.pending(projectId);
        } catch (error) {
          result.errors++;
          log(`inbox ${projectId}: ${(error as Error).message}`);
          continue;
        }
        for (const notification of pending) {
          // A pointer for another project than the one asked is refused, never routed.
          if (notification.projectId !== projectId) continue;
          const endpoint = route(notification);
          if (endpoint === undefined) { result.unrouted++; continue; }
          if (now() - (lastWake.get(keyOf(notification)) ?? -Infinity) < renotifyMs) continue;
          try {
            await send(endpoint, wakeText(notification), notification);
            lastWake.set(keyOf(notification), now());
            result.woken++;
          } catch (error) {
            result.errors++;
            log(`wake ${notification.id}: ${(error as Error).message}`);
            failed?.(endpoint, error as Error);
          }
        }
      }
      return result;
    },
  };
}
