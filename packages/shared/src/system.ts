import { z } from "zod";

/** Identity of the running server, as reported by /readyz and shown on the System screen. */
export const BuildInfo = z.object({
  build: z.string(),
  commit: z.string(),
});
export type BuildInfo = z.infer<typeof BuildInfo>;
