import { createServer, type Server } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createNomosServer } from "./server.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { createTaigaConnector } from "./connectors/taiga/connector.js";

export type NomosHttpConfig = {
  host: string;
  port: number;
  path: string;
  allowNonLoopback: boolean;
  allowedOrigins: string[];
  bearerToken?: string;
};

const loopback = (host: string) => host === "127.0.0.1" || host === "localhost" || host === "::1";
const allowedHost = (host: string | undefined) => {
  if (!host) return false;
  const value = host.toLowerCase();
  return value === "localhost" || value.startsWith("localhost:") || value === "127.0.0.1" || value.startsWith("127.0.0.1:") || value === "[::1]" || value.startsWith("[::1]:");
};
const allowedOrigin = (origin: string | undefined, configured: readonly string[]) => {
  if (origin === undefined) return true;
  if (configured.includes(origin)) return true;
  try {
    const u = new URL(origin);
    return loopback(u.hostname);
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
  if (!loopback(host) && !allowNonLoopback) throw new Error("non-loopback NOMOS_HTTP_HOST requires NOMOS_HTTP_ALLOW_NON_LOOPBACK=1");
  const allowedOrigins = (env.NOMOS_HTTP_ALLOWED_ORIGINS ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  return { host, port, path, allowNonLoopback, allowedOrigins, ...(env.NOMOS_MCP_TOKEN ? { bearerToken: env.NOMOS_MCP_TOKEN } : {}) };
}

function authorized(header: string | undefined, expected?: string): boolean {
  if (!expected) return true;
  const prefix = "Bearer ";
  if (!header?.startsWith(prefix)) return false;
  const got = Buffer.from(header.slice(prefix.length));
  const want = Buffer.from(expected);
  return got.length === want.length && timingSafeEqual(got, want);
}

export function startNomosHttpServer(
  config: NomosHttpConfig = parseNomosHttpConfig(),
  serverFactory: () => McpServer = () => createNomosServer([createTaigaConnector()]),
): Promise<Server> {
  const http = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname !== config.path) return void res.writeHead(404, { "content-type": "text/plain" }).end("Not found");
    if (!allowedOrigin(req.headers.origin, config.allowedOrigins) || (loopback(config.host) && !allowedHost(req.headers.host))) {
      return void res.writeHead(403, { "content-type": "text/plain" }).end("Forbidden");
    }
    if (req.method !== "POST") return void res.writeHead(405, { allow: "POST", "content-type": "text/plain" }).end("Method not allowed");
    if (!authorized(req.headers.authorization, config.bearerToken)) {
      return void res.writeHead(401, { "content-type": "text/plain", "www-authenticate": "Bearer" }).end("Unauthorized");
    }

    let server: McpServer;
    try {
      server = serverFactory();
    } catch {
      return void res.writeHead(500, { "content-type": "text/plain" }).end("Internal error");
    }
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => { void transport.close(); void server.close(); });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res);
    } catch {
      if (!res.headersSent) res.writeHead(500, { "content-type": "text/plain" }).end("Internal error");
    }
  });

  return new Promise((resolve, reject) => {
    http.once("error", reject);
    http.listen(config.port, config.host, () => resolve(http));
  });
}
