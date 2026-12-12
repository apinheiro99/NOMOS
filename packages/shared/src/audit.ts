import { z } from "zod";

export const AuditEvent = z.object({
  id: z.string(),
  at: z.iso.datetime(),
  actor: z.string(),
  type: z.enum(["transition", "activation", "configuration"]),
  summary: z.string(),
  result: z.enum(["allow", "deny", "uncertain"]),
  workflowVersion: z.number().int().positive().nullable(),
  requestId: z.string(),
  steps: z.array(z.object({ name: z.string(), outcome: z.enum(["pass", "fail", "done", "uncertain"]), detail: z.string() })),
  /** Present once a person settled an uncertain effect. */
  resolution: z.object({ outcome: z.enum(["succeeded", "failed"]), note: z.string(), at: z.iso.datetime() }).nullable(),
});
export type AuditEvent = z.infer<typeof AuditEvent>;

export const AuditFilter = z.object({
  type: AuditEvent.shape.type.optional(),
  result: AuditEvent.shape.result.optional(),
  cursor: z.string().optional(),
  limit: z.number().int().min(1).max(100).default(20),
});
export type AuditFilter = z.input<typeof AuditFilter>;

export const AuditPage = z.object({ items: z.array(AuditEvent), nextCursor: z.string().nullable() });
export type AuditPage = z.infer<typeof AuditPage>;
