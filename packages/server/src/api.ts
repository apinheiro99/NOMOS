import type { IncomingMessage, ServerResponse } from "node:http";
import { ArtifactInput, GovernedItem } from "@nomos/shared";
import { Problem, parseInput } from "./problem.js";
import type { UseCases } from "./use-cases.js";
import { sendJson, sendProblem } from "./web.js";

const MAX_BODY = 1024 * 1024;
/** There is no login yet: the history only says which door a change came through. */
const AUTHOR = "UI";
/** What an artifact written by a person says about the model and the effort. */
const HUMAN = "Human";

/** A delete may say what takes the place of what goes. No body: nothing does. */
const replacementOf = async (req: IncomingMessage) => (req.headers["content-length"] || req.headers["transfer-encoding"] ? (await readBody(req)).replacement : undefined);

export async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new Problem(413, "body-too-large", "The request is too large", "Send at most 1 MiB.");
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (body !== null && typeof body === "object" && !Array.isArray(body)) return body;
  } catch { /* answered below */ }
  throw new Problem(400, "invalid-json", "The body is not a JSON object", "Send a valid JSON object.");
}

function ifMatch(req: IncomingMessage): number {
  const revision = /^"([1-9]\d{0,8})"$/.exec(req.headers["if-match"] ?? "")?.[1];
  if (!revision) throw new Problem(428, "revision-required", "If-Match is missing", 'Send the revision you read, between quotes, as If-Match: "3".');
  return Number(revision);
}

type Call = { req: IncomingMessage; params: string[] };
/** What the move is of: a Task unless the request says a Story. */
const itemType = (type: unknown) => parseInput(GovernedItem.default("task"), type ?? undefined, "type");
const key = (req: IncomingMessage) => req.headers["idempotency-key"] as string | undefined;
type Route = [method: string, path: RegExp, status: number, run: (use: UseCases, call: Call) => Promise<unknown>];

/** Exported so that a test keeps each route with its MCP disposition (mcp-capabilities.json). */
export const ROUTES: Route[] = [
  ["GET", /^\/projects$/, 200, (use) => use.projects.list()],
  ["POST", /^\/projects$/, 201, async (use, { req }) => use.projects.create(await readBody(req), key(req), AUTHOR)],
  ["GET", /^\/projects\/([^/]+)$/, 200, (use, { params: [id] }) => use.projects.get(id)],
  ["GET", /^\/connector-projects$/, 200, (use) => use.projects.available()],
  ["GET", /^\/system$/, 200, (use) => use.system.status()],
  ["PUT", /^\/connector$/, 200, async (use, { req }) => use.system.connect(await readBody(req))],
  ["GET", /^\/agents$/, 200, (use) => use.agents.list()],
  ["POST", /^\/agents$/, 201, async (use, { req }) => use.agents.create(await readBody(req))],
  ["POST", /^\/agents\/([^/]+)\/leave$/, 200, async (use, { params: [id], req }) => use.agents.leave(id, await readBody(req))],
  ["DELETE", /^\/agents\/([^/]+)$/, 200, (use, { params: [id] }) => use.agents.revoke(id)],
  ["POST", /^\/agents\/([^/]+)\/notifier-token$/, 201, (use, { params: [id] }) => use.agents.createNotifier(id)],
  ["DELETE", /^\/agents\/([^/]+)\/notifier-token$/, 200, (use, { params: [id] }) => use.agents.revokeNotifier(id)],
  ["PUT", /^\/agents\/([^/]+)\/login$/, 200, async (use, { req, params: [id] }) => use.agents.setLogin(id, await readBody(req))],
  ["DELETE", /^\/agents\/([^/]+)\/login$/, 200, (use, { params: [id] }) => use.agents.removeLogin(id)],
  ["GET", /^\/templates$/, 200, (use) => use.templates.library()],
  ["POST", /^\/templates$/, 201, async (use, { req }) => use.templates.create(await readBody(req))],
  ["POST", /^\/templates\/([^/]+)\/preview$/, 200, async (use, { req, params: [id] }) => use.templates.preview(id, await readBody(req))],
  ["POST", /^\/templates\/([^/]+)\/versions$/, 201, async (use, { req, params: [id] }) => use.templates.revise(id, await readBody(req))],
  ["PATCH", /^\/templates\/([^/]+)\/name$/, 200, async (use, { req, params: [id] }) => use.templates.rename(id, await readBody(req))],
  ["PUT", /^\/templates\/([^/]+)\/starts-round$/, 200, async (use, { req, params: [id] }) => use.templates.setStartsRound(id, await readBody(req))],
  ["DELETE", /^\/templates\/([^/]+)$/, 200, async (use, { req, params: [id] }) => use.templates.remove(id, undefined, (await replacementOf(req)))],
  ["DELETE", /^\/templates\/([^/]+)\/versions\/([^/]+)$/, 200, async (use, { req, params: [id, version] }) => use.templates.remove(id, version, (await replacementOf(req)))],
  ["GET", /^\/template-usage$/, 200, (use) => use.templates.usage()],
  ["GET", /^\/retention$/, 200, (use) => use.retention.get()],
  ["PUT", /^\/retention$/, 200, async (use, { req }) => use.retention.setDays(await readBody(req))],
  ["POST", /^\/deleted-items\/([^/]+)\/restore$/, 200, (use, { params: [key] }) => use.retention.restore(key)],
  ["PUT", /^\/card-templates$/, 200, async (use, { req }) => use.templates.setCards(await readBody(req))],
  ["GET", /^\/template$/, 200, (use) => use.templates.get()],
  ["PUT", /^\/template$/, 200, async (use, { req }) => {
    const revision = ifMatch(req);
    return use.templates.save(await readBody(req), revision);
  }],
  ["GET", /^\/default-workflow$/, 200, (use) => use.workflows.getDefault()],
  ["DELETE", /^\/default-workflow$/, 200, (use) => use.workflows.clearDefault()],
  ["PUT", /^\/projects\/([^/]+)\/workflow-versions\/([1-9]\d{0,8})\/default$/, 200, (use, { params: [id, number] }) => use.workflows.setDefault(id, Number(number), AUTHOR)],
  ["GET", /^\/projects\/([^/]+)\/workflow-versions$/, 200, (use, { params: [id] }) => use.workflows.versions(id)],
  ["POST", /^\/projects\/([^/]+)\/workflow-versions$/, 201, async (use, { req, params: [id] }) => {
    const { document, basedOn = null } = await readBody(req);
    if (basedOn !== null && !Number.isSafeInteger(basedOn)) throw new Problem(422, "invalid-workflow", "The workflow is not valid", "basedOn: send a version number or null.");
    return use.workflows.createDraft(id, document, basedOn as number | null, AUTHOR);
  }],
  ["PUT", /^\/projects\/([^/]+)\/workflow-versions\/([1-9]\d{0,8})$/, 200, async (use, { req, params: [id, number] }) => {
    const revision = ifMatch(req);
    return use.workflows.saveDraft(id, Number(number), await readBody(req), revision, AUTHOR);
  }],
  ["PUT", /^\/projects\/([^/]+)\/workflow-versions\/([1-9]\d{0,8})\/in-force$/, 200, async (use, { req, params: [id, number] }) => {
    const revision = ifMatch(req);
    // It changes what governs the moves: signed by the person, as a move of the screen is.
    return use.workflows.saveInForce(id, Number(number), await readBody(req), revision, (await use.actors.human(id)).name);
  }],
  ["PATCH", /^\/projects\/([^/]+)\/workflow-versions\/([1-9]\d{0,8})$/, 200, async (use, { req, params: [id, number] }) => use.workflows.rename(id, Number(number), await readBody(req), AUTHOR)],
  ["DELETE", /^\/projects\/([^/]+)\/workflow-versions\/([1-9]\d{0,8})$/, 200, (use, { params: [id, number] }) => use.workflows.deleteVersion(id, Number(number), AUTHOR)],
  ["POST", /^\/projects\/([^/]+)\/workflow-versions\/([1-9]\d{0,8})\/publish$/, 200, async (use, { req, params: [id, number] }) => use.workflows.publish(id, Number(number), (await readBody(req) as { release?: unknown }).release, ifMatch(req), AUTHOR)],
  ["GET", /^\/projects\/([^/]+)\/workflow-versions\/([1-9]\d{0,8})\/activation-plan$/, 200, (use, { params: [id, number] }) => use.activations.plan(id, Number(number))],
  ["POST", /^\/projects\/([^/]+)\/workflow-versions\/([1-9]\d{0,8})\/activate$/, 200, (use, { req, params: [id, number] }) => use.activations.activate(id, Number(number), ifMatch(req), key(req), AUTHOR)],
  ["GET", /^\/projects\/([^/]+)\/statuses$/, 200, (use, { params: [id] }) => use.projects.liveStatuses(id)],
  ["GET", /^\/projects\/([^/]+)\/story-statuses$/, 200, (use, { params: [id] }) => use.projects.liveStoryStatuses(id)],
  ["GET", /^\/projects\/([^/]+)\/drift$/, 200, (use, { params: [id] }) => use.activations.drift(id)],
  ["GET", /^\/projects\/([^/]+)\/actors$/, 200, (use, { params: [id] }) => use.actors.get(id)],
  ["PUT", /^\/projects\/([^/]+)\/actors$/, 200, async (use, { req, params: [id] }) => {
    const revision = ifMatch(req);
    return use.actors.save(id, await readBody(req), revision, AUTHOR);
  }],
  ["GET", /^\/projects\/([^/]+)\/audit-events$/, 200, (use, { req, params: [id] }) => {
    const { limit, ...filter } = Object.fromEntries(new URL(req.url!, "http://localhost").searchParams);
    return use.audit.list(id, { ...filter, ...(limit ? { limit: Number(limit) } : {}) });
  }],
  // The wake texts and the wakes that clients reported. Global: they belong to NOMOS, not to a project.
  ["GET", /^\/notification-settings$/, 200, (use) => use.notifications.settings()],
  ["PUT", /^\/notification-settings$/, 200, async (use, { req }) => use.notifications.saveSettings(await readBody(req))],
  ["GET", /^\/wakes$/, 200, (use) => use.notifications.wakes()],
  ["POST", /^\/test-wake$/, 200, async (use, { req }) => use.notifications.test(await readBody(req))],
  // A person moves an item. The actor is the one person administrator of the directory, never a name sent by the browser.
  ["GET", /^\/projects\/([^/]+)\/items\/([1-9]\d{0,8})\/transitions$/, 200, async (use, { req, params: [id, item] }) => use.executions.transitions(id, { item: Number(item), actor: (await use.actors.human(id)).id, type: itemType(new URL(req.url!, "http://localhost").searchParams.get("type")) })],
  ["POST", /^\/projects\/([^/]+)\/items\/([1-9]\d{0,8})\/transitions$/, 200, async (use, { req, params: [id, item] }) => {
    const { to, artifact, type } = await readBody(req);
    if (typeof to !== "string" || !to.trim()) throw new Problem(422, "invalid-transition", "The move is not valid", "to: send the name of the State you want.");
    const input = artifact === undefined ? undefined : parseInput(ArtifactInput.partial({ model: true, effort: true }), artifact, "artifact");
    return use.executions.execute(id, { item: Number(item), to, actor: (await use.actors.human(id)).id, artifact: input && { model: HUMAN, effort: HUMAN, ...input }, type: itemType(type) }, key(req));
  }],
  ["POST", /^\/projects\/([^/]+)\/audit-events\/([^/]+)\/resolution$/, 200, async (use, { req, params: [id, eventId] }) => use.executions.resolve(id, eventId, await readBody(req), key(req))],
];

/** Routes of /api/v1. They only translate HTTP: every rule lives in the use cases. The caller already checked network, Host and Origin. */
export async function handleApi(use: UseCases | undefined, pathname: string, req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const path = pathname.slice("/api/v1".length);
    const route = ROUTES.find(([method, pattern]) => method === req.method && pattern.test(path));
    if (!route) throw new Problem(404, "not-found", "Not found", `There is no ${req.method} ${pathname} in this version of the API.`);
    if (!use) throw new Problem(503, "database-not-configured", "No database", "This server runs without a database. Set DATABASE_URL and restart it.");
    const [, pattern, status, run] = route;
    sendJson(res, status, await run(use, { req, params: pattern.exec(path)!.slice(1) }));
  } catch (error) {
    if (error instanceof Problem) return sendProblem(res, error.status, error.code, error.title, error.message, error.revision);
    process.stderr.write(`nomos api: ${req.method} ${pathname}: ${(error as Error).message}\n`);
    sendProblem(res, 500, "internal-error", "Something failed on the server", "The request was not completed. Try again and check the server log if it repeats.");
  }
}
