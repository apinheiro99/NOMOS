import type { Notification } from "@nomos/shared";

/** The read-only door of NOMOS for notifiers. The token can list pointers and nothing else. */
export function createInbox({ baseUrl, token, fetcher = fetch }: { baseUrl: string; token: string; fetcher?: typeof fetch }) {
  const get = async (path: string) => {
    const response = await fetcher(new URL(path, baseUrl), { headers: { authorization: `Bearer ${token}` } });
    if (!response.ok) throw new Error(`NOMOS answered ${response.status}`);
    return response.json();
  };
  return {
    health: async (): Promise<boolean> => (await get("/notifications/health")).status === "ok",
    pending: async (projectId: string): Promise<Notification[]> => get(`/notifications?project_id=${encodeURIComponent(projectId)}`),
  };
}
export type Inbox = ReturnType<typeof createInbox>;
