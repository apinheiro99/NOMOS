import { readFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import type { ApiProblem } from "@nomos/shared";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
};

export const SECURITY_HEADERS = {
  "content-security-policy": "default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
} as const;

export function sendJson(res: ServerResponse, status: number, body: unknown, type = "application/json"): void {
  res.writeHead(status, { ...SECURITY_HEADERS, "content-type": type, "cache-control": "no-store" }).end(JSON.stringify(body));
}

export function sendProblem(res: ServerResponse, status: number, code: string, title: string, detail: string, revision?: number): void {
  const body: ApiProblem = { type: `urn:nomos:problem:${code}`, title, status, code, detail, request_id: randomUUID(), revision };
  sendJson(res, status, body, "application/problem+json");
}

/**
 * A browser on an allowed machine can be tricked by any open site into sending requests. Writes therefore need a JSON content type
 * (which forces a CORS preflight that this server never grants) and an Origin that is this very host.
 * Returns true when the request was refused and answered.
 */
export function refuseForgedWrite(req: IncomingMessage, res: ServerResponse): boolean {
  if (req.method === "GET" || req.method === "HEAD") return false;
  let sameOrigin = false;
  try {
    sameOrigin = new URL(req.headers.origin ?? "").host === req.headers.host;
  } catch { /* a missing or malformed Origin is not the same origin */ }
  if (!sameOrigin) {
    sendProblem(res, 403, "origin-mismatch", "Request refused", "Writes are accepted only from the NOMOS UI served by this same host.");
    return true;
  }
  if (req.headers["content-type"]?.split(";")[0].trim().toLowerCase() !== "application/json") {
    sendProblem(res, 415, "unsupported-media-type", "Unsupported content type", "Send the body as application/json.");
    return true;
  }
  return false;
}

/** Serves the built UI: `/` and `/assets/*`. Asset names carry a content hash, so they never change. */
export async function serveUi(root: string, pathname: string, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const isAsset = /^\/assets\/[\w.-]+$/.test(pathname);
  const name = pathname === "/" ? "index.html" : isAsset || pathname === "/favicon.svg" ? pathname.slice(1) : null;
  if (name === null) return void res.writeHead(404, { ...SECURITY_HEADERS, "content-type": "text/plain" }).end("Not found");
  if (req.method !== "GET" && req.method !== "HEAD") return void res.writeHead(405, { ...SECURITY_HEADERS, allow: "GET, HEAD" }).end();
  try {
    const body = await readFile(path.join(root, name));
    // The editor writes its own <style>: the page gets a new nonce each time it is served.
    const nonce = name === "index.html" ? randomBytes(16).toString("base64") : null;
    res.writeHead(200, {
      ...SECURITY_HEADERS,
      ...(nonce && { "content-security-policy": `${SECURITY_HEADERS["content-security-policy"]}; style-src 'self' 'nonce-${nonce}'` }),
      "content-type": TYPES[path.extname(name)] ?? "application/octet-stream",
      "cache-control": isAsset ? "public, max-age=31536000, immutable" : "no-cache",
    }).end(req.method === "HEAD" ? undefined : nonce ? body.toString().replace("</head>", `<meta name="csp-nonce" content="${nonce}"></head>`) : body);
  } catch {
    const missingBuild = name === "index.html";
    res.writeHead(missingBuild ? 503 : 404, { ...SECURITY_HEADERS, "content-type": "text/plain" }).end(missingBuild ? "The UI is not built. Run: npm run build" : "Not found");
  }
}
