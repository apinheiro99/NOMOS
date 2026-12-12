import type { z } from "zod";

/** A refusal with a stable code. The API answers it as application/problem+json and MCP as a tool error. `message` says what happened and how to solve it. */
export class Problem extends Error {
  constructor(
    public readonly status: number, public readonly code: string, public readonly title: string, detail: string,
    /** Current revision, when a write lost a concurrent edit (412). */
    public readonly revision?: number,
  ) {
    super(detail);
    this.name = "Problem";
  }
}

/** The parsed input, or a 422 that names every wrong field. */
export function parseInput<T extends z.ZodType>(schema: T, input: unknown, what: string): z.output<T> {
  const parsed = schema.safeParse(input);
  if (parsed.success) return parsed.data;
  throw new Problem(422, `invalid-${what}`, `The ${what} is not valid`, parsed.error.issues.map((i) => `${i.path.join(".") || what}: ${i.message}`).join(". "));
}

export const projectNotFound = () => new Problem(404, "project-not-found", "Project not found", "The project does not exist. Choose another one.");
export const revisionConflict = (current: number) => new Problem(412, "revision-conflict", "Changed by someone else", "This was saved elsewhere after you opened it. Reload it, or keep your work as a new draft.", current);
export const idempotencyKeyRequired = () => new Problem(400, "idempotency-key-required", "Idempotency-Key is missing", "Send an Idempotency-Key of up to 200 characters, and the same one when repeating this request.");
