// The /nomos command of Claude Code: this chat serves one NOMOS project and is woken by a prompt of its own.
// Polling runs on a timer inside the session, so an idle chat spends no model tokens. The connection lives in memory only.
// Delivery rules (once per batch, back-off, wake log) are the notifier's: nothing is decided twice.
import type { Register } from "claude-code";

import { createDispatcher } from "../../notifier/src/dispatch.ts";
import { createInbox, type Inbox } from "../../notifier/src/inbox.ts";

const EVERY_MS = 30_000;

export const register: Register = (on, options) => {
  let connected: { name: string; up: boolean; ping: () => Promise<unknown>; tick: () => Promise<unknown> } | undefined;

  on("session.start", async ($, e, next) => {
    await $.command.register({
      name: "nomos",
      description: "Connect this chat to a NOMOS project",
      argumentHint: "[project | off]",
    });
    // Heartbeat: the same token read the delivery uses, so "on" means a wake can reach this chat.
    $.clock.every(EVERY_MS, async () => {
      const current = connected;
      if (!current) return;
      const up = await current.ping().then(() => true, () => false);
      if (current !== connected) return;
      if (up !== current.up) {
        current.up = up;
        $.ui.invalidate("ui.render");
      }
      if (up) await current.tick();
    });
    return next(e);
  });

  // Below the prompt, beside whatever already draws there.
  on("ui.render", { component: "StatusLine" }, async ($, e, next) => {
    if (!connected) return next(e);
    const { Box, Text } = $.ui.resolve(e);
    const line = h(Text, { color: connected.up ? "#00B85C" : "#DC3545", bold: true }, `● Wake-up ${connected.up ? "on" : "off"}: ${connected.name}`);
    return h(Box, { flexDirection: "column" }, await next(e), line);
  });

  on("command.run", { command: "nomos" }, async ($, e) => {
    const wanted = (e.args ?? "").trim();
    if (wanted.toLowerCase() === "off") {
      connected = undefined;
      $.ui.invalidate("ui.render");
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
    connected = { name: project.name, up: true, ping: () => inbox.projects(), tick: dispatcher.tick };
    $.ui.invalidate("ui.render");
    void connected.tick();
    return { text: `this chat is connected to ${project.name}.` };
  });
};
