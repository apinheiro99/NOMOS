import { createRouteTable } from "../routes.ts";

/** Where a project is served: one ChatGPT conversation in one tab. Local to this browser; NOMOS never sees it. */
export type TabRoute = { tabId: number; windowId: number; conversationPath: string; enabled: boolean };

export const pathOf = (url: string | undefined): string => (url ? new URL(url).pathname : "");

/** project_id -> tab. At most one tab per project; registering another replaces it. */
export function createTabRoutes() {
  const table = createRouteTable<TabRoute>();
  return {
    register: (projectId: string, tab: { id?: number; windowId: number; url?: string }): TabRoute | undefined => {
      if (tab.id === undefined) throw new Error("this tab has no id");
      return table.register(projectId, { tabId: tab.id, windowId: tab.windowId, conversationPath: pathOf(tab.url), enabled: true });
    },
    get: (projectId: string) => { const r = table.get(projectId); return r?.enabled ? r : undefined; },
    /** The tab closed: only its routes go. */
    closed: (tabId: number) => table.invalidate((r) => r.tabId === tabId),
    /** The tab went to another conversation: only that route goes. */
    navigated: (tabId: number, url: string | undefined) => table.invalidate((r) => r.tabId === tabId && r.conversationPath !== pathOf(url)),
    projects: () => table.keys(),
    all: () => table.keys().map((k) => [k, table.get(k)!] as const),
  };
}
