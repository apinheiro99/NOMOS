import { createDispatcher, type Woken } from "../dispatch.ts";
import type { Inbox } from "../inbox.ts";
import type { SendResult } from "./inject.ts";
import { createTabRoutes, sameConversation, type Tab, type TabRoute } from "./routes.ts";

const COOLDOWN_MS = 60_000;
/** After a failed send, do not retype in the chat for this long. A busy GPT or a person typing is not a failure. */
const FAIL_BACKOFF_MS = 90_000;
const TRANSIENT = ["gpt_busy", "composer_not_empty"];

/** Everything that must survive a restart of the service worker. No token here. */
export type State = {
  enabled?: boolean;
  routes?: (readonly [string, TabRoute])[];
  woken?: [string, Woken][];
  lastSendAt?: number;
  lastFailAt?: number;
  status?: string;
  /** Whether NOMOS answered the last heartbeat. */
  up?: boolean;
};

export type Delivery = {
  load: () => Promise<State>;
  save: (changes: State) => Promise<void>;
  inbox: Pick<Inbox, "pending"> & Partial<Pick<Inbox, "wake">>;
  tab: (tabId: number) => Promise<Tab>;
  /** The open ChatGPT tabs, asked only when a route's tab no longer serves. */
  tabs: () => Promise<Tab[]>;
  /** Loads a discarded tab again: nothing can be run in it before. */
  reload: (tabId: number) => Promise<void>;
  /** Runs sendTrigger inside the tab. */
  run: (tabId: number, text: string) => Promise<SendResult>;
  now?: () => number;
};

/** One polling round of the extension. Off unless switched on; a wrong tab or conversation gets nothing. */
export async function poll({ load, save, inbox, tab, tabs, reload, run, now = Date.now }: Delivery) {
  const state = await load();
  if (!state.enabled) return;
  const routes = createTabRoutes(state.routes);
  const memory = new Map(state.woken);
  let { lastSendAt = 0, lastFailAt = 0 } = state;
  let status = "ON: nothing to send";
  await createDispatcher<TabRoute & { projectId: string }>({
    // One wake per project and round: the woken GPT drains the whole inbox.
    inbox: { pending: async (projectId) => (await inbox.pending(projectId)).slice(0, 1), wake: inbox.wake },
    projects: routes.projects,
    route: (n) => { const route = routes.get(n.projectId); return route && { ...route, projectId: n.projectId }; },
    memory,
    now,
    log: (line) => { status = line; },
    send: async (route, text) => {
      if (now() - lastSendAt < COOLDOWN_MS) throw new Error("waiting: cooldown");
      if (now() - lastFailAt < FAIL_BACKOFF_MS) throw new Error("waiting: the last send failed");
      let { tabId } = route;
      let current = await tab(tabId).catch(() => undefined);
      if (!current || !sameConversation(route.conversationPath, current.url)) {
        const found = routes.rebind(route.projectId, await tabs());
        if (!found) throw new Error(`${current ? "the tab left the conversation" : "the tab is gone"}: register it again`);
        tabId = found.tabId;
        await save({ routes: routes.all() });
        current = await tab(tabId);
      }
      if (current.discarded) {
        await reload(tabId);
        throw new Error("waiting: the tab is loading again");
      }
      const result = await run(tabId, text);
      if (!result.success) {
        if (!TRANSIENT.includes(result.reason ?? "")) lastFailAt = now();
        throw new Error(`not sent: ${result.reason}`);
      }
      lastSendAt = now();
      lastFailAt = 0;
      status = "ON: wake-up sent";
    },
  }).tick();
  // An entry older than the longest wait changes nothing any more.
  await save({ woken: [...memory].filter(([, w]) => now() - w.at < 24 * 60 * 60_000), lastSendAt, lastFailAt, status });
}
