import { createDispatcher } from "../dispatch.ts";
import { createInbox } from "../inbox.ts";
import { createTabRoutes } from "./routes.ts";

const routes = createTabRoutes();
const settings = async () => (await chrome.storage["local"].get(["baseUrl", "token"])) as { baseUrl?: string; token?: string };

const dispatcher = createDispatcher<number>({
  inbox: { pending: async (projectId) => { const { baseUrl, token } = await settings(); if (!baseUrl || !token) throw new Error("not configured"); return createInbox({ baseUrl, token }).pending(projectId); } },
  projects: () => routes.projects(),
  route: (n) => routes.get(n.projectId)?.tabId,
  send: async (tabId, text) => {
    const result = await chrome.tabs.sendMessage(tabId, { type: "nomos-wake", text });
    if (result !== "sent") throw new Error(`tab did not take the wake-up: ${String(result)}`);
  },
});

chrome.tabs.onRemoved.addListener((tabId) => void routes.closed(tabId));
chrome.tabs.onUpdated.addListener((tabId, change) => { if (change.url) routes.navigated(tabId, change.url); });
chrome.alarms.create("nomos-poll", { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(() => void dispatcher.tick());

// The popup asks to register the tab it is open on for a project, or to list the routes.
chrome.runtime.onMessage.addListener((message, _sender, reply) => {
  const { type, projectId } = message as { type?: string; projectId?: string };
  if (type === "register" && projectId) {
    void chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => reply(routes.register(projectId, tab) ?? "registered"), (e: Error) => reply(e.message));
    return true;
  }
  if (type === "routes") { reply(routes.all()); return; }
});
