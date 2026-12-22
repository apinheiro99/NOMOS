import { z } from "zod";

/** Identity of the running server, as reported by /readyz and shown in the menu footer. */
export const BuildInfo = z.object({ build: z.string(), commit: z.string(), release: z.string().optional() });
export type BuildInfo = z.infer<typeof BuildInfo>;

/** What a Connector may offer. The pills and the Config screen use these ids. */
export const CAPABILITY_LABELS: Readonly<Record<string, string>> = {
  "work_item.read": "Read work items",
  "work_item.assign": "Assign work items",
  "work_item.comment": "Comment on work items",
  "work_item.block": "Block and unblock work items",
  "workflow.status": "Create and rename statuses",
  "work_item.conditional_update": "Conditional updates",
};

/** Where the external system is and the account NOMOS uses there. The password only goes in: no answer ever carries it. */
export const ConnectorLogin = z.object({
  url: z.url({ protocol: /^https?$/, error: "Enter an address that starts with http:// or https://" }).max(500).transform((url) => url.replace(/\/+$/, "")),
  username: z.string().trim().min(1, "Enter the account").max(150),
  password: z.string().min(1, "Enter the password").max(500),
});
export type ConnectorLogin = z.infer<typeof ConnectorLogin>;

export const SystemStatus = z.object({
  database: z.object({ status: z.enum(["ok", "down"]), detail: z.string() }),
  connector: z.object({
    id: z.string(),
    name: z.string(),
    /** `off`: nobody has connected it yet. */
    status: z.enum(["ok", "down", "off"]),
    detail: z.string(),
    url: z.string().nullable(),
    username: z.string().nullable(),
    capabilities: z.array(z.string()),
  }),
});
export type SystemStatus = z.infer<typeof SystemStatus>;
