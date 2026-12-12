import { useSyncExternalStore } from "react";

export type Route = { page: string; projectId: string | null };

/** `#/workflow/gpt-only` → page and project. The project stays in the address, so reloading and sharing keep it. */
export function parseRoute(hash: string): Route {
  const [page = "", projectId = ""] = hash.replace(/^#\/?/, "").split("/");
  return { page, projectId: projectId ? decodeURIComponent(projectId) : null };
}

export const hrefTo = (page: string, projectId?: string | null): string => `#/${page}${projectId ? `/${encodeURIComponent(projectId)}` : ""}`;
export const navigate = (page: string, projectId?: string | null): void => { location.hash = hrefTo(page, projectId); };

const subscribe = (notify: () => void) => {
  addEventListener("hashchange", notify);
  return () => removeEventListener("hashchange", notify);
};
export const useRoute = (): Route => parseRoute(useSyncExternalStore(subscribe, () => location.hash));
