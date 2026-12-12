import type { IncomingMessage, ServerResponse } from "node:http";
import { Problem } from "./problem.js";
import type { Projects } from "./projects/projects.js";
import { sendJson, sendProblem } from "./web.js";

const MAX_BODY = 1024 * 1024;

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new Problem(413, "body-too-large", "The request is too large", "Send at most 1 MiB.");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new Problem(400, "invalid-json", "The body is not JSON", "Send a valid JSON document.");
  }
}

/** Routes of /api/v1. They only translate HTTP: every rule lives in the use cases. The caller already checked network, Host and Origin. */
export async function handleApi(projects: Projects | undefined, pathname: string, req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const route = `${req.method} ${pathname.slice("/api/v1".length)}`;
    const id = /^GET \/projects\/([^/]+)$/.exec(route)?.[1];
    const known = route === "GET /projects" || route === "POST /projects" || route === "GET /connector-projects" || id !== undefined;
    if (!known) throw new Problem(404, "not-found", "Not found", `There is no ${req.method} ${pathname} in this version of the API.`);
    if (!projects) throw new Problem(503, "database-not-configured", "No database", "This server runs without a database. Set DATABASE_URL and restart it.");
    if (route === "GET /projects") return sendJson(res, 200, await projects.list());
    if (route === "GET /connector-projects") return sendJson(res, 200, await projects.available());
    if (id !== undefined) return sendJson(res, 200, await projects.get(id));
    return sendJson(res, 201, await projects.create(await readBody(req), req.headers["idempotency-key"] as string | undefined));
  } catch (error) {
    if (error instanceof Problem) return sendProblem(res, error.status, error.code, error.title, error.message);
    process.stderr.write(`nomos api: ${req.method} ${pathname}: ${(error as Error).message}\n`);
    sendProblem(res, 500, "internal-error", "Something failed on the server", "The request was not completed. Try again and check the server log if it repeats.");
  }
}
