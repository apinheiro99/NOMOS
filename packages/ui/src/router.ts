import { useEffect, useRef, useSyncExternalStore } from "react";

export type Route = { page: string; projectId: string | null; version: number | null };

/** `#/workflow/gpt-only/3` → page, project and, in the editor, the version. The project stays in the address, so reloading and sharing keep it. */
export function parseRoute(hash: string): Route {
  const [page = "", projectId = "", version = ""] = hash.replace(/^#\/?/, "").split("/");
  return { page, projectId: projectId ? decodeURIComponent(projectId) : null, version: /^[1-9]\d{0,8}$/.test(version) ? Number(version) : null };
}

export const hrefTo = (page: string, projectId?: string | null, version?: number): string => `#/${page}${projectId ? `/${encodeURIComponent(projectId)}${version ? `/${version}` : ""}` : ""}`;
export const navigate = (...to: Parameters<typeof hrefTo>): void => { location.hash = hrefTo(...to); };

let shown = typeof window === "undefined" ? "" : location.hash;
let guard: ((leave: () => void) => void) | null = null;
// Registered when the module loads, so it runs before the pages hear of the change and can put the address back.
if (typeof window !== "undefined") addEventListener("hashchange", () => {
  const to = location.hash;
  if (!guard || parseRoute(to).page === parseRoute(shown).page) { shown = to; return; }
  history.pushState(null, "", shown || "#/");
  guard(() => { guard = null; location.hash = to; });
});

/** While `active`, leaving the page asks first: `onBlocked` gets the way on; closing and reloading get the browser's own warning. */
export function useLeaveGuard(active: boolean, onBlocked: (leave: () => void) => void): void {
  const blocked = useRef(onBlocked);
  blocked.current = onBlocked;
  useEffect(() => {
    if (!active) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    guard = (leave) => blocked.current(leave);
    addEventListener("beforeunload", warn);
    return () => { guard = null; removeEventListener("beforeunload", warn); };
  }, [active]);
}

const subscribe = (notify: () => void) => {
  addEventListener("hashchange", notify);
  return () => removeEventListener("hashchange", notify);
};
export const useRoute = (): Route => parseRoute(useSyncExternalStore(subscribe, () => location.hash));
