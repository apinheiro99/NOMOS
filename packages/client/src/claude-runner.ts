// The local client of the Claude wake (#87): it connects exact sessions, reads the read-only NOMOS inbox and wakes through
// claude-wake.ts. Session-local and in memory: after a restart the sessions connect again and the pointers come from NOMOS.
import { createClaudeDelivery, createInbox } from "@nomos/notifier";
import { discoverSession, WakeError, wakeSession, type WakeOptions } from "./claude-wake.ts";

/** The only address a wake goes to. It is interpolated into the helper prompt, so nothing else is accepted. */
const SOCKET = /^\/tmp\/cc-socks\/\d+\.sock$/;

/** A session identifies itself from the environment Claude Code gives its own commands: no name, nothing typed. */
export function sessionFromEnv(env: NodeJS.ProcessEnv = process.env): { sessionId: string; socket: string } {
  const sessionId = env.CLAUDE_CODE_SESSION_ID ?? "";
  const socket = env.CLAUDE_CODE_MESSAGING_SOCKET ?? "";
  if (!sessionId || !SOCKET.test(socket)) throw new WakeError("target_not_found", "run this from inside a Claude Code session");
  return { sessionId, socket };
}

export function createClaudeRunner({ baseUrl, token, fetcher, wake = {}, intervalMs = 30_000, renotifyMs, now, log = () => {} }: {
  baseUrl: string;
  /** The notification credential of the agent: it lists pointers and nothing else. */
  token: string;
  fetcher?: typeof fetch;
  wake?: WakeOptions;
  intervalMs?: number;
  renotifyMs?: number;
  now?: () => number;
  log?: (line: string) => void;
}) {
  const discover = (sessionId: string) => discoverSession(sessionId, wake.claudeBin, wake.discoveryTimeoutMs, wake.killGraceMs);
  const connected = new Set<string>();
  const drop = (sessionId: string) => { connected.delete(sessionId); delivery.disconnect(sessionId); };
  const gone = (error: unknown) => error instanceof WakeError && error.code === "target_not_found";
  const delivery = createClaudeDelivery({
    inbox: createInbox({ baseUrl, token, fetcher }),
    // Liveness is checked by tick before the round, and wakeSession discovers again before it sends.
    alive: async () => true,
    sendMessage: async ({ sessionId, address }, text) => {
      try {
        await wakeSession({ sessionId, socket: address }, text, wake);
      } catch (error) {
        if (gone(error)) drop(sessionId);
        throw error;
      }
    },
    renotifyMs, now, log,
  });

  /** One round: drop the sessions that disappeared, then wake what is pending. A failed discovery keeps the route. */
  const tick = async () => {
    for (const sessionId of connected) {
      try {
        await discover(sessionId);
      } catch (error) {
        if (gone(error)) drop(sessionId);
        log(`session ${sessionId}: ${(error as Error).message}`);
      }
    }
    return delivery.tick();
  };

  return {
    /** Connect the exact live session for one (project, actor). It throws, and routes nothing, when the session is not live. */
    async connect(projectId: string, actorId: string, { sessionId, socket }: { sessionId: string; socket: string }): Promise<void> {
      if (!SOCKET.test(socket)) throw new WakeError("target_not_found", "not a Claude Code messaging socket");
      await discover(sessionId);
      connected.add(sessionId);
      delivery.connect(projectId, actorId, { sessionId, address: socket });
    },
    disconnect: drop,
    routes: delivery.routes,
    tick,
    /** Poll until no route is left or the signal aborts. */
    async run(signal?: AbortSignal): Promise<void> {
      while (!signal?.aborted && delivery.routes().length > 0) {
        await tick();
        if (signal?.aborted || delivery.routes().length === 0) return;
        await new Promise<void>((resolve) => {
          const done = () => { clearTimeout(timer); signal?.removeEventListener("abort", done); resolve(); };
          const timer = setTimeout(done, intervalMs);
          signal?.addEventListener("abort", done);
        });
      }
    },
  };
}
