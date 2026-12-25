import { createRouteTable } from "../routes.ts";

/** Where a project is served: one ChatGPT conversation in one tab. Local to this browser; NOMOS never sees it. */
export type TabRoute = { tabId: number; windowId: number; conversationPath: string };
export type Tab = { id?: number; windowId: number; url?: string; discarded?: boolean };

/** The path of a ChatGPT conversation, or undefined for any other address. */
export function pathOf(url: string | undefined): string | undefined {
  if (!url) return undefined;
  const { origin, pathname } = new URL(url);
  return origin === "https://chatgpt.com" ? pathname : undefined;
}

/** Still the same conversation: the same path, or a new chat ("/") that got its /c/<id> with the first message. */
export const sameConversation = (saved: string, url: string | undefined): boolean => {
  const path = pathOf(url);
  return path === saved || (saved === "/" && /^\/c\/[^/]+/.test(path ?? ""));
};

/** project_id -> tab. At most one tab per project; registering another replaces it. */
export function createTabRoutes(saved: (readonly [string, TabRoute])[] = []) {
  const table = createRouteTable<TabRoute>();
  for (const [projectId, route] of saved) table.register(projectId, route);
  const all = () => table.keys().map((k) => [k, table.get(k)!] as const);
  return {
    register: (projectId: string, tab: Tab): TabRoute | undefined => {
      const conversationPath = pathOf(tab.url);
      if (tab.id === undefined || conversationPath === undefined) throw new Error("open a https://chatgpt.com conversation first");
      // One project per tab: the tab serves the project it was last registered for.
      table.invalidate((r) => r.tabId === tab.id);
      return table.register(projectId, { tabId: tab.id, windowId: tab.windowId, conversationPath });
    },
    get: table.get,
    /** Chrome put another tab in the place of this one (a discarded tab gets a new id): the route follows only the same conversation. */
    replaced: (removedTabId: number, tab: Tab | undefined) => {
      for (const [, r] of all()) if (r.tabId === removedTabId && tab?.id !== undefined && sameConversation(r.conversationPath, tab.url)) Object.assign(r, { tabId: tab.id, windowId: tab.windowId });
      return table.invalidate((r) => r.tabId === removedTabId);
    },
    /** The tab id no longer serves (Chrome restarted): take the one open tab on exactly this conversation. None, several, a new chat or a tab of another project change nothing. */
    rebind: (projectId: string, tabs: Tab[]): TabRoute | undefined => {
      const route = table.get(projectId);
      if (!route || route.conversationPath === "/") return;
      const [found, other] = tabs.filter((t) => t.id !== undefined && pathOf(t.url) === route.conversationPath);
      if (!found || other || all().some(([key, r]) => key !== projectId && r.tabId === found.id)) return;
      return Object.assign(route, { tabId: found.id!, windowId: found.windowId });
    },
    /** The tab closed: only its routes go. */
    stopped: (projectId: string) => table.invalidate((_r, key) => key === projectId),
    closed: (tabId: number) => table.invalidate((r) => r.tabId === tabId),
    /** The tab went to another conversation: only that route goes. A new chat that got its id is kept. */
    navigated: (tabId: number, url: string | undefined) => {
      for (const [, r] of all()) if (r.tabId === tabId && sameConversation(r.conversationPath, url)) r.conversationPath = pathOf(url)!;
      return table.invalidate((r) => r.tabId === tabId && r.conversationPath !== pathOf(url));
    },
    projects: () => table.keys(),
    all,
  };
}
