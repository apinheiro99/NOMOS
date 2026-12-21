import type { Notification } from "@nomos/shared";
import type { Inbox } from "./inbox.ts";

/** The only text of a wake-up. It names no pointer: the agent reads all of its pending work in NOMOS. */
export const wakeText = (n: Pick<Notification, "projectId">): string =>
  `NOMOS: work of project ${n.projectId} is waiting for you. Read your notifications in NOMOS before acting, and mark them read.`;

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
  /** While nothing new arrives, do not wake the route again before this many ms, doubling up to 8 times it. A wake-up is not a read. */
  renotifyMs?: number;
  /** When each route (project/actor) was last woken. A client that can be restarted keeps it and passes it back. */
  lastWake?: Map<string, number>;
  now?: () => number;
  log?: (line: string) => void;
};

/** One polling round. Delivery is at-least-once; a repeated or late wake-up is harmless because the agent reads the current state in NOMOS. A failure never reaches NOMOS. Logs carry ids only.
 * A pointer of the inbox re-wakes until it is read. Assigned work found live cannot be marked read, so it wakes only when this client first sees it (as after a restart). */
export function createDispatcher<Endpoint>({ inbox, projects, route, send, failed, renotifyMs = 5 * 60_000, lastWake = new Map<string, number>(), now = Date.now, log = () => {} }: Dispatch<Endpoint>) {
  type Woken = { at: number; times: number; endpoint: Endpoint; ids: Set<string>; items: Set<string> };
  // Local and lost on restart: what is still owed wakes again.
  const routes = new Map<string, Woken>();
  const failedLogged = new Set<string>();
  const itemOf = (n: Notification) => `${n.itemKind}/${n.itemRef}`;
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
      // A route with nothing left was drained: whatever comes next is new.
      for (const key of routes.keys()) if (key.startsWith(`${projectId}/`) && !batches.has(key.slice(projectId.length + 1))) routes.delete(key);
      for (const [actor, batch] of batches) {
        const key = `${projectId}/${actor}`, first = batch[0];
        const endpoint = route(first);
        if (endpoint === undefined) { result.unrouted++; continue; }
        const last = routes.get(key);
        const stored = batch.filter((n) => n.eventType !== "assigned");
        const fresh = !last || last.endpoint !== endpoint || batch.some((n) => n.eventType === "assigned" ? !last.items.has(itemOf(n)) : !last.ids.has(n.id));
        const due = !!last && stored.length > 0 && now() - last.at >= Math.min(renotifyMs * 2 ** (last.times - 1), renotifyMs * 8);
        // Right after a restart, a route woken a moment ago stays quiet.
        if (!fresh && !due) continue;
        if (!last && now() - (lastWake.get(key) ?? -Infinity) < renotifyMs) continue;
        try {
          // The text is the server's, sent unchanged. The fixed sentence is only for a NOMOS that does not render yet.
          await send(endpoint, first.renderedText ?? wakeText(first), first);
          await inbox.wake?.(first.id, "sent");
          routes.set(key, { at: now(), times: fresh ? 1 : last!.times + 1, endpoint, ids: new Set(stored.map((n) => n.id)), items: new Set(batch.map(itemOf)) });
          lastWake.set(key, now());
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
