import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import path from "node:path";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { BuildInfo } from "@nomos/shared";
import { createNomosServer } from "./server.js";
import { handleApi, readBody } from "./api.js";
import type { UseCases } from "./use-cases.js";
import { isLoopback, isTrustedHost, parseAllowlist } from "./network.js";
import { Problem } from "./problem.js";
import { claudePluginFiles, extensionFiles, zip } from "./extension-zip.js";
import { handleTaigaWebhook, parseWebhookDir } from "./webhook.js";
import { refuseForgedWrite, sendJson, sendProblem, serveUi } from "./web.js";

export type NomosHttpConfig = {
  host: string;
  port: number;
  path: string;
  allowNonLoopback: boolean;
  allowedOrigins: string[];
  /** Host names, besides localhost and IP addresses, that browsers may use to reach this server. */
  allowedHosts: string[];
  /** Addresses and CIDR ranges that may use the UI and the API. Empty: nobody. */
  adminAllowFrom: string;
  uiRoot: string;
  /** The notifier package: its manifest, popup and compiled scripts are the Chrome extension offered for download. */
  extensionRoot: string;
  build: BuildInfo;
  /** PostgreSQL. Absent: the server runs without a database (local UI preview). */
  databaseUrl?: string;
  /** Where the Taiga webhook bodies are kept, outside the application. Absent: the receiver refuses them. */
  webhookDir?: string;
};

const DEFAULT_UI_ROOT = path.resolve(import.meta.dirname, "../../ui/dist");
const PLUGIN_ROOT = path.resolve(import.meta.dirname, "../../..");
const DEFAULT_EXTENSION_ROOT = path.resolve(import.meta.dirname, "../../notifier");
const list = (raw: string | undefined) => (raw ?? "").split(",").map((x) => x.trim()).filter(Boolean);

const allowedOrigin = (origin: string | undefined, configured: readonly string[]) => {
  if (origin === undefined) return true;
  if (configured.includes(origin)) return true;
  try {
    return isLoopback(new URL(origin).hostname);
  } catch {
    return false;
  }
};

export function parseNomosHttpConfig(env: NodeJS.ProcessEnv = process.env): NomosHttpConfig {
  const host = env.NOMOS_HTTP_HOST ?? "127.0.0.1";
  const portRaw = env.NOMOS_HTTP_PORT ?? "8800";
  const port = Number(portRaw);
  const path = env.NOMOS_HTTP_PATH ?? "/mcp";
  const allowNonLoopback = env.NOMOS_HTTP_ALLOW_NON_LOOPBACK === "1";
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("NOMOS_HTTP_PORT must be an integer from 0 to 65535");
  if (!path.startsWith("/")) throw new Error("NOMOS_HTTP_PATH must start with /");
  if (!isLoopback(host) && !allowNonLoopback) throw new Error("non-loopback NOMOS_HTTP_HOST requires NOMOS_HTTP_ALLOW_NON_LOOPBACK=1");
  // On a loopback bind only this machine can connect, so it is the default audience. Any other bind must name its audience.
  const adminAllowFrom = env.NOMOS_ADMIN_ALLOW_FROM ?? (isLoopback(host) ? "127.0.0.0/8,::1" : "");
  parseAllowlist(adminAllowFrom);
  const webhookDir = parseWebhookDir(env.NOMOS_WEBHOOK_DIR);
  return {
    host,
    port,
    path,
    allowNonLoopback,
    allowedOrigins: list(env.NOMOS_HTTP_ALLOWED_ORIGINS),
    allowedHosts: list(env.NOMOS_ALLOWED_HOSTS),
    adminAllowFrom,
    uiRoot: env.NOMOS_UI_ROOT ?? DEFAULT_UI_ROOT,
    extensionRoot: env.NOMOS_EXTENSION_ROOT ?? DEFAULT_EXTENSION_ROOT,
    build: { build: env.NOMOS_BUILD || "dev", commit: env.NOMOS_BUILD_COMMIT || "unknown", ...(env.NOMOS_RELEASE ? { release: env.NOMOS_RELEASE } : {}) },
    ...(env.DATABASE_URL ? { databaseUrl: env.DATABASE_URL } : {}),
    ...(webhookDir ? { webhookDir } : {}),
  };
}

/** Reachable from other machines with no database means no agent tokens, so no way to tell who calls: in that case /mcp does not exist. */
export const mcpEnabled = (config: Pick<NomosHttpConfig, "host" | "databaseUrl">): boolean => isLoopback(config.host) || Boolean(config.databaseUrl);

/** `caller`: name of the agent that holds the token; `agent`: its id, which its own Connector login hangs from. */
type McpFactory = (caller?: string, agent?: string) => McpServer | Promise<McpServer>;
type Agents = Pick<UseCases["agents"], "holder">;
type Inbox = Pick<UseCases, "agents" | "actors" | "notifications" | "executions" | "projects">;

/** Who calls, by the agent token of the request. With a database a token is always required; without one (local preview, loopback only) nobody is identified. Null: refused. */
async function identify(config: NomosHttpConfig, header: string | undefined, agents?: Agents): Promise<{ caller?: string; agent?: string } | null> {
  if (header === undefined) return config.databaseUrl ? null : {};
  const sent = bearer(header);
  if (!sent) return null;
  const holder = await agents?.holder(sent);
  return holder ? { caller: holder.name, agent: holder.id } : null;
}

const bearer = (header: string | undefined): string | undefined => /^Bearer (.+)$/.exec(header ?? "")?.[1];

const text = (res: ServerResponse, status: number, body: string, headers: Record<string, string> = {}) =>
  void res.writeHead(status, { "content-type": "text/plain", ...headers }).end(body);

const PLUGIN_ZIP = "nomos-claude-plugin.zip";

function sendZip(req: IncomingMessage, res: ServerResponse, name: string, files: () => [string, Buffer][]): void {
  if (req.method !== "GET") return text(res, 405, "Method not allowed", { allow: "GET" });
  try {
    const body = zip(files());
    res.writeHead(200, { "content-type": "application/zip", "content-disposition": `attachment; filename="${name}"`, "content-length": body.length, "cache-control": "no-store" });
    res.end(body);
  } catch {
    text(res, 404, "This download is not built on this server");
  }
}

async function handlePluginDownload(config: NomosHttpConfig, use: Inbox | undefined, req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (isLoopback(config.host) && !isTrustedHost(req.headers.host, config.allowedHosts)) return text(res, 403, "Forbidden");
  try {
    const sent = bearer(req.headers.authorization);
    if (!sent || !(await use?.agents.notifierHolder(sent))) return text(res, 401, "Unauthorized", { "www-authenticate": "Bearer" });
  } catch {
    return text(res, 500, "Internal error");
  }
  sendZip(req, res, PLUGIN_ZIP, () => claudePluginFiles(PLUGIN_ROOT));
}

/** The read-only door of the notifiers: the credential says who asks, the project says where, and nothing here can write. */
async function handleNotifications(config: NomosHttpConfig, pathname: string, use: Inbox | undefined, req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (!use) return text(res, 404, "Not found");
  if (isLoopback(config.host) && !isTrustedHost(req.headers.host, config.allowedHosts)) return text(res, 403, "Forbidden");
  const wake = /^\/notifications\/([0-9a-f-]{36})\/wakes$/i.exec(pathname);
  if (req.method !== (wake ? "POST" : "GET")) return text(res, 405, "Method not allowed", { allow: wake ? "POST" : "GET" });
  try {
    const sent = bearer(req.headers.authorization);
    const holder = sent ? await use.agents.notifierHolder(sent) : undefined;
    if (!holder) return text(res, 401, "Unauthorized", { "www-authenticate": "Bearer" });
    if (pathname === "/notifications/health") return sendJson(res, 200, { status: "ok" });
    // The one thing a notifier token may write: that it sent a wake. It marks nothing as read.
    if (wake) {
      if (use.notifications.isTest(holder.name, wake[1])) {
        await use.notifications.recordTest(holder.name, await readBody(req));
        return void res.writeHead(204).end();
      }
      const { rows } = await use.notifications.pointer(wake[1]);
      if (rows.length === 0) throw new Problem(404, "pointer-not-found", "No such pointer", "This pointer is not waiting for this agent.");
      const actor = await use.actors.agent(rows[0].project_id, holder.name).catch(() => undefined);
      if (!actor) throw new Problem(404, "pointer-not-found", "No such pointer", "This pointer is not waiting for this agent.");
      await use.notifications.recordWake(holder.name, actor.id, wake[1], await readBody(req));
      return void res.writeHead(204).end();
    }
    // The projects where this agent is an actor: the list the extension offers, so nobody types an id.
    if (pathname === "/notifications/projects") {
      const served = [];
      for (const project of await use.projects.list()) if (await use.actors.agent(project.id, holder.name).then(() => true, () => false)) served.push({ id: project.id, name: project.name });
      return sendJson(res, 200, served);
    }
    const projectId = URL.parse(req.url ?? "/", "http://localhost")?.searchParams.get("project_id");
    if (!projectId) return text(res, 400, "project_id is required");
    // The identity is the credential's: the agent must be an agent of this project, and only its own pointers come back.
    const actor = await use.actors.agent(projectId, holder.name);
    const pending = await use.notifications.pending(projectId, actor.id);
    // After a restart a pointer that was read is gone, but the work stays assigned: the Connector says so. A Connector that does not answer leaves the pointers alone.
    const assigned = await use.executions.assigned(projectId, actor.id).catch(() => []);
    const live = assigned.filter((a) => !pending.some((p) => p.itemKind === a.itemKind && p.itemRef === a.itemRef));
    const projectName = live.length > 0 ? (await use.projects.get(projectId)).name : null;
    // A test goes first and without the stored pointers, so none of them counts as woken by it; they come on the next read.
    const test = use.notifications.testFor(holder.name, projectId, actor.id);
    const rendered = await use.notifications.render([...(test ? [] : pending), ...live.map((a) => ({ ...a, projectName }))]);
    sendJson(res, 200, test ? [test, ...rendered] : rendered);
  } catch (error) {
    if (error instanceof Problem) return sendProblem(res, error.status, error.code, error.title, error.message, error.revision);
    text(res, 500, "Internal error");
  }
}

async function handleMcp(config: NomosHttpConfig, serverFactory: McpFactory, agents: Agents | undefined, req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (!allowedOrigin(req.headers.origin, config.allowedOrigins) || (isLoopback(config.host) && !isTrustedHost(req.headers.host, config.allowedHosts))) return text(res, 403, "Forbidden");
  if (req.method !== "POST") return text(res, 405, "Method not allowed", { allow: "POST" });
  let server: McpServer;
  try {
    const identity = await identify(config, req.headers.authorization, agents);
    if (!identity) return text(res, 401, "Unauthorized", { "www-authenticate": "Bearer" });
    server = await serverFactory(identity.caller, identity.agent);
  } catch {
    return text(res, 500, "Internal error");
  }
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on("close", () => { void transport.close(); void server.close(); });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res);
  } catch {
    if (!res.headersSent) text(res, 500, "Internal error");
  }
}

export function startNomosHttpServer(
  config: NomosHttpConfig = parseNomosHttpConfig(),
  serverFactory: McpFactory = () => createNomosServer(),
  checkDatabase?: () => Promise<unknown>,
  useCases?: UseCases,
): Promise<Server> {
  const isAdmin = parseAllowlist(config.adminAllowFrom);

  const http = createServer((req, res) => {
    const pathname = URL.parse(req.url ?? "/", "http://localhost")?.pathname;
    if (pathname === undefined) return text(res, 400, "Bad request");
    if (pathname === "/livez") return sendJson(res, 200, { status: "alive" });
    if (pathname === "/readyz") {
      const answer = (status: number, body: object) => sendJson(res, status, { ...body, ...config.build });
      if (!checkDatabase) return answer(200, { status: "ready" });
      return void checkDatabase().then(() => answer(200, { status: "ready", database: "ok" }), () => answer(503, { status: "unavailable", database: "down" }));
    }
    if (pathname === config.path) return mcpEnabled(config) ? void handleMcp(config, serverFactory, useCases?.agents, req, res) : text(res, 404, "Not found");

    if (pathname === "/notifications" || pathname === "/notifications/health" || pathname === "/notifications/projects" || /^\/notifications\/[0-9a-f-]{36}\/wakes$/i.test(pathname)) return void handleNotifications(config, pathname, useCases, req, res);
    if (pathname === "/taiga-webhook") return handleTaigaWebhook(config.webhookDir, req, res, useCases && (async (e) => {
      for (const m of e.meanings) if (m.kind === "status-moved" && m.from !== null && m.to !== null) await useCases.executions.statusMoved(String(e.project), { entity: e.entity, ref: e.ref, from: m.from, to: m.to, at: e.at });
    }));

    // NOMOS publishes no OAuth metadata: discovery gets the plain not-found of an unsupported feature, from any network.
    if (pathname === "/.well-known/oauth-protected-resource" || pathname === `/.well-known/oauth-protected-resource${config.path}`) return text(res, 404, "Not found");

    // The machine that installs the plugin is rarely an admin one: a notifier token opens that one download.
    if (pathname === "/claude-plugin.zip" && req.headers.authorization !== undefined) return void handlePluginDownload(config, useCases, req, res);

    // Everything else is for people: only listed networks, judged by the socket address (forwarding headers can be forged).
    if (!isAdmin(req.socket.remoteAddress) || !isTrustedHost(req.headers.host, config.allowedHosts)) return text(res, 403, "Forbidden");
    if (pathname.startsWith("/api/v1/")) {
      if (refuseForgedWrite(req, res)) return;
      return void handleApi(useCases, pathname, req, res);
    }
    if (pathname === "/chrome-extension.zip") return sendZip(req, res, "nomos-chrome-extension.zip", () => extensionFiles(config.extensionRoot));
    if (pathname === "/claude-plugin.zip") return sendZip(req, res, PLUGIN_ZIP, () => claudePluginFiles(PLUGIN_ROOT));
    void serveUi(config.uiRoot, pathname, req, res);
  });

  return new Promise((resolve, reject) => {
    http.once("error", reject);
    http.listen(config.port, config.host, () => resolve(http));
  });
}
