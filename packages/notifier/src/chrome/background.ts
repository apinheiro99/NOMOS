import { createInbox } from "../inbox.ts";
import { poll, type State } from "./delivery.ts";
import { sendTrigger } from "./inject.ts";
import { iconImages } from "./icon.ts";
import { pageMark } from "./mark.ts";
import { createTabRoutes } from "./routes.ts";
import { savedFolder, updateFrom } from "./selfupdate.ts";

// The token stays in the storage that only extension pages can read; nothing of it is ever passed to a page.
void chrome.storage["local"].setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });

const load = async () => (await chrome.storage["local"].get(["enabled", "routes", "woken", "lastSendAt", "lastFailAt"])) as State;
const save = (changes: State) => chrome.storage["local"].set(changes);
const mark = async (tabId: number, on: boolean) => { await chrome.scripting.executeScript({ target: { tabId }, func: pageMark, args: [on] }).catch(() => {}); };

/** A tab being served is not discarded by Chrome's memory saver; released, it is like any other again. */
const keep = async (tabId: number, on: boolean) => { await chrome.tabs.update(tabId, { autoDiscardable: !on }).catch(() => {}); };

// One change of the stored state at a time, so a poll and a tab event never overwrite each other.
let queue: Promise<unknown> = Promise.resolve();
const serial = <T>(job: () => Promise<T>): Promise<T> => {
  const next = queue.then(job, job);
  queue = next.catch(() => {});
  return next;
};

const tick = () => serial(async () => {
  const { enabled, routes } = await load();
  for (const [, route] of routes ?? []) {
    await keep(route.tabId, enabled === true);
    await mark(route.tabId, enabled === true); // again after a page reload
  }
  const { baseUrl, token } = (await chrome.storage["local"].get(["baseUrl", "token"])) as { baseUrl?: string; token?: string };
  const inbox = baseUrl && token ? createInbox({ baseUrl, token }) : undefined;
  const on = enabled === true && !!inbox;
  // Heartbeat: the same token read the delivery uses, so green means a wake can reach the tab.
  const up = on && (await inbox!.projects().then(() => true, () => false));
  await save({ up });
  void chrome.action.setIcon({ imageData: iconImages(on, up) }).catch(() => {});
  if (!inbox) return save({ status: "not configured" });
  await poll({
    load, save,
    inbox,
    tab: (tabId) => chrome.tabs.get(tabId),
    tabs: () => chrome.tabs.query({ url: "https://chatgpt.com/*" }),
    reload: (tabId) => chrome.tabs.reload(tabId),
    run: async (tabId, text) => {
      const [injected] = await chrome.scripting.executeScript({ target: { tabId }, func: sendTrigger, args: [text] });
      return injected?.result ?? { success: false, reason: "no_result" };
    },
  });
});

// In the same queue as a round, so a reload never cuts a delivery.
const selfUpdate = () => serial(async () => {
  const { baseUrl } = (await chrome.storage["local"].get(["baseUrl"])) as { baseUrl?: string };
  const root = await savedFolder();
  if (!baseUrl || !root || (await root.queryPermission({ mode: "readwrite" })) !== "granted") return;
  if (await updateFrom(baseUrl, root).catch(() => false)) chrome.runtime.reload();
});

// Asked by the popup, or by Chrome's permission when its prompt closed the popup. What went wrong waits there for it.
const connect = () => serial(async () => {
  const { baseUrl, token } = (await chrome.storage["local"].get(["baseUrl", "token"])) as { baseUrl?: string; token?: string };
  let connectError = "";
  try {
    const projects = await createInbox({ baseUrl: baseUrl!, token: token! }).projects();
    if (projects.length === 0) connectError = "This agent is not an actor in any project.";
    else await chrome.storage["local"].set({ projects, enabled: true });
  } catch (error) {
    connectError = /401/.test((error as Error).message) ? "NOMOS does not recognise this token. Generate one in Notifications." : `NOMOS did not answer: ${(error as Error).message}`;
  }
  await chrome.storage["local"].set({ pending: false, connectError });
  return connectError;
});

chrome.permissions.onAdded.addListener(() => void chrome.storage["local"].get(["pending"]).then(async ({ pending }) => { if (pending) { await connect(); await tick(); } }));

const changeRoutes = (change: (routes: ReturnType<typeof createTabRoutes>) => unknown) => serial(async () => {
  const before = (await load()).routes ?? [];
  // A copy: the change edits routes in place, and the old tab ids are still needed below.
  const routes = createTabRoutes(structuredClone(before));
  await change(routes);
  const after = routes.all();
  await save({ routes: after });
  for (const [, old] of before) if (!after.some(([, r]) => r.tabId === old.tabId)) {
    await keep(old.tabId, false);
    await mark(old.tabId, false);
  }
});

chrome.tabs.onRemoved.addListener((tabId) => void changeRoutes((routes) => routes.closed(tabId)));
chrome.tabs.onReplaced.addListener((added, removed) => void changeRoutes(async (routes) => { routes.replaced(removed, await chrome.tabs.get(added).catch(() => undefined)); }));
chrome.tabs.onUpdated.addListener((tabId, change) => { if (change.url) void changeRoutes((routes) => routes.navigated(tabId, change.url)); });
// Creating an alarm again restarts its period, so only create the missing one.
void chrome.alarms.get("nomos-poll").then((alarm) => { if (!alarm) chrome.alarms.create("nomos-poll", { periodInMinutes: 0.5 }); });
void chrome.alarms.get("nomos-update").then((alarm) => { if (!alarm) chrome.alarms.create("nomos-update", { periodInMinutes: 10 }); });
chrome.alarms.onAlarm.addListener((alarm) => void (alarm.name === "nomos-update" ? selfUpdate() : tick()));

// The popup registers the tab it is open on, or asks for a round after a change.
chrome.runtime.onMessage.addListener((message, _sender, reply) => {
  const { type, projectId } = message as { type?: string; projectId?: string };
  if (type === "register" && projectId) {
    void chrome.tabs.query({ active: true, currentWindow: true })
      .then(async ([tab]) => { await changeRoutes((routes) => { if (tab) routes.register(projectId, tab); }); await tick(); })
      .then(() => reply("registered"), (e: Error) => reply(e.message));
    return true;
  }
  if (type === "unregister" && projectId) {
    void changeRoutes((routes) => { routes.stopped(projectId); })
      .then(() => reply("stopped"), (e: Error) => reply(e.message));
    return true;
  }
  if (type === "connect") {
    void connect().then(async (failed) => { await tick(); reply(failed); }).catch((e: Error) => reply(e.message));
    return true;
  }
  if (type === "apply") {
    void tick().then(() => reply("saved"), (e: Error) => reply(e.message));
    return true;
  }
});
