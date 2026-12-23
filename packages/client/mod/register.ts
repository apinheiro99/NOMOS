// The /nomos command of Claude Code: this chat serves one NOMOS project and is woken by a prompt of its own.
// Polling runs on a timer inside the session, so an idle chat spends no model tokens. The connection lives in memory only.
// Delivery rules (once per batch, back-off, wake log) are the notifier's: nothing is decided twice.
import type { Register } from "claude-code";

import { createDispatcher } from "../../notifier/src/dispatch.ts";
import { createInbox, type Inbox } from "../../notifier/src/inbox.ts";

const EVERY_MS = 30_000;

export const register: Register = (on, options) => {
  let connected: { name: string; tick: () => Promise<unknown> } | undefined;

  on("session.start", async ($, e, next) => {
    await $.command.register({
      name: "nomos",
      description: "Connect this chat to a NOMOS project",
      argumentHint: "[project | off]",
    });
    $.clock.every(EVERY_MS, () => void connected?.tick());
    return next(e);
  });

  on("command.run", { command: "nomos" }, async ($, e) => {
    const wanted = (e.args ?? "").trim();
    if (wanted.toLowerCase() === "off") {
      connected = undefined;
      $.ui.status(undefined);
      return { text: "disconnected." };
    }
    const url = String(options.url || (await $.env.get("NOMOS_URL")) || "");
    const token = String(options.token || (await $.env.get("NOMOS_NOTIFIER_TOKEN")) || "");
    if (!url || !token) return { text: "set the URL and the notification token in /config (or NOMOS_URL and NOMOS_NOTIFIER_TOKEN)." };

    const inbox: Inbox = createInbox({
      baseUrl: url,
      token,
      fetcher: (async (target: URL, init?: { method?: string; headers?: Record<string, string>; body?: string }) => {
        const response = await $.http.fetch(String(target), init);
        return { ok: response.ok, status: response.status, json: async () => JSON.parse(response.text) };
      }) as unknown as typeof fetch,
    });
    let projects: { id: string; name: string }[];
    try {
      projects = await inbox.projects();
    } catch (error) {
      return { text: `${(error as Error).message}` };
    }
    const names = projects.map((p) => (p.name === connected?.name ? `${p.name} (this chat)` : p.name)).join(", ");
    if (!wanted) return { text: `NOMOS projects: ${names || "none"}. Connect with /nomos <project>.` };
    const project = projects.find((p) => p.name.toLowerCase() === wanted.toLowerCase());
    if (!project) return { text: `no project "${wanted}". Projects: ${names || "none"}.` };

    const dispatcher = createDispatcher<true>({
      inbox,
      projects: () => [project.id],
      route: () => true,
      send: async (_, text) => void (await $.prompt.submit({ text })),
      log: (line) => $.ui.log(line),
    });
    connected = { name: project.name, tick: dispatcher.tick };
    $.ui.status(project.name);
    void connected.tick();
    return { text: `this chat is connected to ${project.name}.` };
  });
};
