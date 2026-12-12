import { z } from "zod";

/** Error body of the API (application/problem+json). `detail` says what happened and how to solve it. */
export const ApiProblem = z.object({
  type: z.string(),
  title: z.string(),
  status: z.number().int(),
  code: z.string(),
  detail: z.string(),
  request_id: z.string(),
  /** Current revision, when a write lost a concurrent edit (412). */
  revision: z.number().int().positive().optional(),
});
export type ApiProblem = z.infer<typeof ApiProblem>;
