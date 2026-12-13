import { z } from "zod";

export const ItemType = z.enum(["story", "task", "issue"]);
export type ItemType = z.infer<typeof ItemType>;

export const Permission = z.enum(["read", "execute", "administrator"]);
export type Permission = z.infer<typeof Permission>;

export const Actor = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(60),
  kind: z.enum(["person", "agent"]),
  /** Account of this actor in the Connector. */
  account: z.string().trim().min(1).max(60),
  /** "administer" is the old name of "administrator", still found in stored data. It is only read. */
  permissions: z.array(z.preprocess((name) => (name === "administer" ? "administrator" : name), Permission)),
});
export type Actor = z.infer<typeof Actor>;

export const ActorDirectory = z.object({
  revision: z.number().int().positive(),
  actors: z.array(Actor),
  defaults: z.record(ItemType, z.string().nullable()),
});
export type ActorDirectory = z.infer<typeof ActorDirectory>;

export const ConnectorStatus = z.object({ id: z.string().min(1), name: z.string().min(1), closed: z.boolean() });
export type ConnectorStatus = z.infer<typeof ConnectorStatus>;

export const Project = z.object({
  id: z.string().min(1),
  name: z.string(),
  connector: z.string(),
  connectorProject: z.string(),
  capabilities: z.array(z.string()),
  activeVersion: z.number().int().positive().nullable(),
  createdAt: z.iso.datetime(),
});
export type Project = z.infer<typeof Project>;

/** A project that already exists in the Connector and can be put under NOMOS. */
export const ConnectorProject = z.object({ id: z.string(), name: z.string(), statuses: z.array(ConnectorStatus),
  /** The statuses of its Stories. A project that is only listed does not carry them. */
  storyStatuses: z.array(ConnectorStatus).optional() });
export type ConnectorProject = z.infer<typeof ConnectorProject>;

export const NewProject = z.object({
  name: z.string().trim().min(1, "Give the project a name").max(60),
  /** `template`: NOMOS creates the Connector project too. The others take over one that exists. */
  start: z.enum(["template", "import", "blank"]),
  connectorProject: z.string().default(""),
}).refine((p) => p.start === "template" || p.connectorProject !== "", { path: ["connectorProject"], message: "Choose a Connector project", when: () => true });
export type NewProject = z.infer<typeof NewProject>;

/** Who a new project starts with. */
export const emptyDirectory = (): ActorDirectory => ({
  revision: 1,
  actors: [{ id: "owner", name: "Product Owner", kind: "person", account: "owner", permissions: ["read", "execute", "administrator"] }],
  defaults: { story: null, task: null, issue: null },
});
