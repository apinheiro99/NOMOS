// The two steps after the raw capture, both pure: what Taiga sent (normalize) and what it means to NOMOS (interpret).
// Only shapes seen in real Taiga payloads are accepted (tests/fixtures/taiga-webhook); anything else is unknown, never guessed.
import { z } from "zod";

const envelope = z.object({
  action: z.enum(["create", "change", "delete"]),
  type: z.enum(["task", "userstory"]),
  date: z.string(),
  by: z.object({ id: z.number(), username: z.string() }),
  data: z.object({ id: z.number(), ref: z.number(), project: z.object({ id: z.number() }), status: z.object({ name: z.string() }) }),
  change: z.object({ comment: z.string(), delete_comment_date: z.string().nullable(), edit_comment_date: z.string().nullable(), diff: z.record(z.string(), z.unknown()) }).optional(),
}).refine((e) => (e.action === "change") === Boolean(e.change));

/** Taiga names statuses and people in a diff, it does not give their ids. */
const moved = z.object({ from: z.string().nullable(), to: z.string().nullable() });

export type Meaning =
  | { kind: "created" | "deleted" | "commented" }
  | { kind: "status-moved" | "assigned"; from: string | null; to: string | null };

export type WebhookEvent = {
  entity: "task" | "userstory";
  action: "create" | "change" | "delete";
  project: number;
  item: number;
  ref: number;
  actor: { id: number; username: string };
  at: string;
  status: string;
  changed: string[];
  meanings: Meaning[];
};

/** The same delivery can come again with its keys in another order (Taiga resend does): identity is the content, not the bytes. */
export function contentKey(body: string): string {
  const sorted = (_: string, value: unknown) =>
    value && typeof value === "object" && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))) : value;
  try {
    return JSON.stringify(JSON.parse(body), sorted);
  } catch {
    return body;
  }
}

/** Null: unknown shape. */
export function readTaigaEvent(body: string): WebhookEvent | null {
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return null;
  }
  const parsed = envelope.safeParse(json);
  if (!parsed.success) return null;
  const { action, type, date, by, data, change } = parsed.data;
  const meanings: Meaning[] = action === "create" ? [{ kind: "created" }] : action === "delete" ? [{ kind: "deleted" }] : [];
  for (const [field, kind] of [["status", "status-moved"], ["assigned_to", "assigned"]] as const) {
    if (!change || !(field in change.diff)) continue;
    const values = moved.safeParse(change.diff[field]);
    if (!values.success) return null;
    meanings.push({ kind, ...values.data });
  }
  if (change?.comment && !change.delete_comment_date && !change.edit_comment_date) meanings.push({ kind: "commented" });
  return {
    entity: type, action, project: data.project.id, item: data.id, ref: data.ref, actor: by, at: date,
    status: data.status.name, changed: Object.keys(change?.diff ?? {}).sort(), meanings,
  };
}
