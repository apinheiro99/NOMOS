import { useSyncExternalStore } from "react";

export type Route = { page: string; projectId: string | null; version: number | null };

/** `#/workflow/gpt-only/3` → page, project and, in the editor, the version. The project stays in the address, so reloading and sharing keep it. */
export function parseRoute(hash: string): Route {
  const [page = "", projectId = "", version = ""] = hash.replace(/^#\/?/, "").split("/");
  return { page, projectId: projectId ? decodeURIComponent(projectId) : null, version: /^[1-9]\d{0,8}$/.test(version) ? Number(version) : null };
}

export const hrefTo = (page: string, projectId?: string | null, version?: number): string => `#/${page}${projectId ? `/${encodeURIComponent(projectId)}${version ? `/${version}` : ""}` : ""}`;
export const navigate = (...to: Parameters<typeof hrefTo>): void => { location.hash = hrefTo(...to); };

const subscribe = (notify: () => void) => {
  addEventListener("hashchange", notify);
  return () => removeEventListener("hashchange", notify);
};
export const useRoute = (): Route => parseRoute(useSyncExternalStore(subscribe, () => location.hash));
