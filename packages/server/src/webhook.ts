// Taiga webhook receiver, in a directory given by NOMOS_WEBHOOK_DIR:
//   raw/<time>-<uuid>.json   the exact body of each delivery, one file each, never rewritten
//   events/<sha256>.json     what a known body means, once: the same content delivered again adds nothing
//   unknown/<sha256>.json    a body NOMOS does not know, kept for review
// Nothing is removed: retention waits for real volume.
// Logs say what happened and how big it was, never what was in it.
import { createHash, randomUUID } from "node:crypto";
import { link, mkdir, rm, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { contentKey, readTaigaEvent, type WebhookEvent } from "./webhook-event.js";

const LIMIT = 1024 * 1024;
const APP_ROOT = path.resolve(import.meta.dirname, "../../..");

/** Absent: no capture. There is no default, and the application tree (checkout, worktree or image) is refused. */
export function parseWebhookDir(value: string | undefined): string | undefined {
  if (!value) return undefined;
  if (!path.isAbsolute(value)) throw new Error("NOMOS_WEBHOOK_DIR must be an absolute path");
  const inside = path.relative(APP_ROOT, value);
  if (!inside.startsWith("..") && !path.isAbsolute(inside)) throw new Error("NOMOS_WEBHOOK_DIR must be outside the application directory");
  return value;
}

/** Whole or nothing: written aside, flushed, then given its name. A name that is taken stays as it is and answers false. */
async function keep(dir: string, name: string, body: Buffer | string): Promise<boolean> {
  await mkdir(dir, { recursive: true });
  const temp = path.join(dir, `.${randomUUID()}`);
  await writeFile(temp, body, { flush: true });
  try {
    await link(temp, path.join(dir, name));
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw error;
  } finally {
    await rm(temp, { force: true });
  }
}

/** The raw file first: it is what the 204 promises. Returns what was done with the meaning, and the event when it is new. */
async function capture(dir: string, name: string, body: Buffer): Promise<{ kind: string; event?: WebhookEvent }> {
  await keep(path.join(dir, "raw"), name, body);
  const hash = createHash("sha256").update(contentKey(body.toString("utf8"))).digest("hex");
  const event = readTaigaEvent(body.toString("utf8"));
  if (!event) return { kind: (await keep(path.join(dir, "unknown"), `${hash}.json`, body)) ? "unknown" : "duplicate" };
  return (await keep(path.join(dir, "events"), `${hash}.json`, JSON.stringify({ ...event, raw: name }))) ? { kind: "event", event } : { kind: "duplicate" };
}

/** `consume` gets each new event once, after the delivery was answered. */
export function handleTaigaWebhook(dir: string | undefined, req: IncomingMessage, res: ServerResponse, consume?: (event: WebhookEvent) => Promise<void>): void {
  const answer = (status: number, outcome: string, bytes?: number) => {
    console.log(`taiga-webhook ${outcome} status=${status}${bytes === undefined ? "" : ` bytes=${bytes}`}`);
    res.writeHead(status, status === 405 ? { allow: "POST" } : {}).end();
  };
  if (req.method !== "POST") return answer(405, "rejected method");
  if (!(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) return answer(415, "rejected content-type");
  if (!dir) return answer(503, "failed not-configured");

  let size = 0;
  const chunks: Buffer[] = [];
  req.on("data", (chunk: Buffer) => {
    size += chunk.length;
    if (size <= LIMIT) chunks.push(chunk);
  });
  req.on("end", () => {
    if (size > LIMIT) return answer(413, "rejected too-large", size);
    const name = `${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID()}.json`;
    void capture(dir, name, Buffer.concat(chunks)).then(
      ({ kind, event }) => {
        answer(204, `accepted ${kind} file=${name}`, size);
        if (event && consume) void consume(event).catch((error: Error) => console.log(`taiga-webhook not-reconciled file=${name} error=${error.name}`));
      },
      (error: NodeJS.ErrnoException) => answer(500, `failed ${error.code ?? "error"}`, size),
    );
  });
  req.on("error", () => { if (!res.headersSent) answer(400, "rejected broken-request"); });
}
