import type { Notification } from "@nomos/shared";

/** The door of NOMOS for notifiers. The token lists pointers and may say that a wake was sent: nothing else, and it marks nothing as read. */
export function createInbox({ baseUrl, token, fetcher = fetch }: { baseUrl: string; token: string; fetcher?: typeof fetch }) {
  const get = async (path: string) => {
    const response = await fetcher(new URL(path, baseUrl), { headers: { authorization: `Bearer ${token}` } });
    if (!response.ok) throw new Error(`NOMOS answered ${response.status}`);
    return response.json();
  };
  return {
    health: async (): Promise<boolean> => (await get("/notifications/health")).status === "ok",
    /** The projects this agent works in, from NOMOS. */
    projects: async (): Promise<{ id: string; name: string }[]> => get("/notifications/projects"),
    /** Says that a wake for this pointer was sent (or failed). Never throws: the log must not stop a wake. */
    wake: async (notificationId: string, result: "sent" | "failed"): Promise<void> => {
      if (!/^[0-9a-f-]{36}$/i.test(notificationId)) return; // work found live has no pointer of its own
      await fetcher(new URL(`/notifications/${notificationId}/wakes`, baseUrl), {
        method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ attemptId: crypto.randomUUID(), result }),
      }).catch(() => {});
    },
    pending: async (projectId: string): Promise<Notification[]> => get(`/notifications?project_id=${encodeURIComponent(projectId)}`),
  };
}
export type Inbox = ReturnType<typeof createInbox>;
