import { createDispatcher } from "./dispatch.ts";
import type { Inbox } from "./inbox.ts";
import { createRouteTable } from "./routes.ts";

/** A live Claude Code session. `address` is its native address for SendMessage. It is local and ephemeral, never an identity of the actor. */
export type ClaudeSession = { sessionId: string; address: string; connectedAt: string };

const keyOf = (projectId: string, actorId: string) => `${projectId}/${actorId}`;

/** The Claude delivery client: (project, actor) -> session. A session connects itself for one project; NOMOS decides who is notified, this only decides which session wakes. */
export function createClaudeDelivery({ inbox, alive, sendMessage, renotifyMs, now, log }: {
  inbox: Pick<Inbox, "pending"> & Partial<Pick<Inbox, "wake">>;
  /** Is this session still running? A dead one loses its route only. */
  alive: (session: ClaudeSession) => Promise<boolean>;
  /** The native SendMessage to that session. It is the only thing this client can do to a session. */
  sendMessage: (session: ClaudeSession, text: string) => Promise<void>;
  renotifyMs?: number;
  now?: () => number;
  log?: (line: string) => void;
}) {
  const sessions = createRouteTable<ClaudeSession>();
  const served = new Map<string, string>(); // project -> actor, for polling only
  const dispatcher = createDispatcher<ClaudeSession>({
    inbox,
    projects: () => [...served.keys()],
    route: (n) => sessions.get(keyOf(n.projectId, n.toActor)),
    send: async (session, text) => {
      if (!(await alive(session))) {
        sessions.invalidate((s) => s === session);
        throw new Error(`session ${session.sessionId} is gone`);
      }
      await sendMessage(session, text);
    },
    renotifyMs, now, log,
  });
  return {
    /** The explicit connect of a session for one project. It replaces the session that served the same (project, actor). */
    connect(projectId: string, actorId: string, session: Omit<ClaudeSession, "connectedAt">): ClaudeSession | undefined {
      const entry = { ...session, connectedAt: new Date((now ?? Date.now)()).toISOString() };
      served.set(projectId, actorId);
      return sessions.register(keyOf(projectId, actorId), entry);
    },
    /** The session closed or restarted: only its routes go. */
    disconnect(sessionId: string): string[] {
      const gone = sessions.invalidate((s) => s.sessionId === sessionId);
      for (const key of gone) served.delete(key.split("/")[0]);
      return gone;
    },
    routes: () => sessions.keys(),
    tick: dispatcher.tick,
  };
}
