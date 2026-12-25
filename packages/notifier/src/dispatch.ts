import type { Notification } from "@nomos/shared";
import type { Inbox } from "./inbox.ts";

/** The only text of a wake-up. It names no pointer: the agent reads all of its pending work in NOMOS. */
export const wakeText = (n: Pick<Notification, "projectId">): string =>
  `NOMOS: work of project ${n.projectId} is waiting for you. Read your notifications in NOMOS before acting, and mark them read.`;

export type Woken = { at: number; times: number; ids: string[]; items: string[] };

export type Dispatch<Endpoint> = {
  inbox: Pick<Inbox, "pending"> & Partial<Pick<Inbox, "wake">>;
  /** The projects this client serves. Each is polled by itself, so a pointer can only come back through its own project. */
  projects: () => string[];
  /** Where to wake this pointer, or undefined when nothing is registered for it. */
  route: (notification: Notification) => Endpoint | undefined;
  /** Mechanical wake-up with the fixed text, once per route however many pointers wait; `notification` is the oldest. It may fail: the pointers stay in NOMOS and are tried again. */
  send: (endpoint: Endpoint, text: string, notification: Notification) => Promise<void>;
  /** An endpoint that failed. The client may drop that one route. */
  failed?: (endpoint: Endpoint, error: Error) => void;
  /** The repeat of an unread pointer for a NOMOS that sends no time of its own. */
  renotifyMs?: number;
  /** What each route (project/actor) was last woken with. A client that can be restarted keeps it and passes it back. */
  memory?: Map<string, Woken>;
  now?: () => number;
  log?: (line: string) => void;
};

/** One polling round. Delivery is at-least-once; a repeated or late wake-up is harmless because the agent reads the current state in NOMOS. A failure never reaches NOMOS. Logs carry ids only.
 * The times are the server's, on each pointer. Something new waits `waitMinutes` since the last wake of its route (0: none). An unread pointer of the inbox is said again after that
 * (at least 1 min), doubling up to 8 times it; a waiting card, every `waitMinutes`. */
export function createDispatcher<Endpoint>({ inbox, projects, route, send, failed, renotifyMs = 60_000, memory = new Map<string, Woken>(), now = Date.now, log = () => {} }: Dispatch<Endpoint>) {
  // Local and lost on restart: what is still owed wakes again.
  const endpoints = new Map<string, Endpoint>();
  const failedLogged = new Set<string>();
  const itemOf = (n: Notification) => `${n.itemKind}/${n.itemRef}`;
  const msOf = (n: Notification) => (n.waitMinutes === undefined ? undefined : n.waitMinutes * 60_000);
  let running: Promise<{ woken: number; unrouted: number; errors: number }> | undefined;

  async function round() {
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
      const batches = new Map<string, Notification[]>();
      // A pointer for another project than the one asked is refused, never routed.
      for (const n of pending) if (n.projectId === projectId) batches.set(n.toActor, [...(batches.get(n.toActor) ?? []), n]);
      // A route with nothing left was drained: whatever comes next is new, but the time of the last wake still counts.
      for (const [key, last] of memory) if (key.startsWith(`${projectId}/`) && !batches.has(key.slice(projectId.length + 1))) memory.set(key, { ...last, ids: [], items: [] });
      for (const [actor, batch] of batches) {
        const key = `${projectId}/${actor}`;
        const endpoint = route(batch[0]);
        if (endpoint === undefined) { result.unrouted++; continue; }
        // Another session or tab for the route knows nothing: it starts over.
        const last = endpoints.has(key) && endpoints.get(key) !== endpoint ? undefined : memory.get(key);
        const since = last ? now() - last.at : Infinity;
        const fresh = batch.find((n) => !last || (n.eventType === "assigned" ? !last.items.includes(itemOf(n)) : !last.ids.includes(n.id)));
        const first = fresh
          ? (since >= (msOf(fresh) ?? 0) ? fresh : undefined)
          : batch.find((n) => {
            if (n.eventType === "assigned") return since >= (msOf(n) ?? Infinity);
            const base = Math.max(msOf(n) ?? renotifyMs, n.waitMinutes === undefined ? 0 : 60_000);
            return since >= Math.min(base * 2 ** (last!.times - 1), base * 8);
          });
        if (!first) continue;
        try {
          // The text is the server's, sent unchanged. The fixed sentence is only for a NOMOS that does not render yet.
          await send(endpoint, first.renderedText ?? wakeText(first), first);
          await inbox.wake?.(first.id, "sent");
          memory.set(key, { at: now(), times: fresh ? 1 : last!.times + 1, ids: batch.filter((n) => n.eventType !== "assigned").map((n) => n.id), items: batch.map(itemOf) });
          endpoints.set(key, endpoint);
          result.woken++;
        } catch (error) {
          result.errors++;
          log(`wake ${first.id}: ${(error as Error).message}`);
          // A failure is logged once per pointer, and a wait (cooldown, back-off) is not a failure.
          if (!/^waiting/.test((error as Error).message) && !failedLogged.has(first.id)) { failedLogged.add(first.id); await inbox.wake?.(first.id, "failed"); }
          failed?.(endpoint, error as Error);
        }
      }
    }
    return result;
  }

  return {
    /** A tick that comes while one runs joins it: a route is never woken twice at once. */
    tick: () => (running ??= round().finally(() => { running = undefined; })),
  };
}
