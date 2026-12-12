import { z } from "zod";

/** Identity of the running server, as reported by /readyz and shown in the menu footer. */
export const BuildInfo = z.object({ build: z.string(), commit: z.string() });
export type BuildInfo = z.infer<typeof BuildInfo>;

const Health = z.object({ status: z.enum(["ok", "degraded", "down"]), detail: z.string() });

export const SystemStatus = z.object({
  environment: z.string(),
  database: Health,
  connector: Health.extend({
    id: z.string(),
    name: z.string(),
    capabilities: z.array(z.object({ id: z.string(), label: z.string(), supported: z.boolean() })),
  }),
});
export type SystemStatus = z.infer<typeof SystemStatus>;
