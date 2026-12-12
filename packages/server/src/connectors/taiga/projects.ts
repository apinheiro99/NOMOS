import type { ConnectorProject, ConnectorStatus } from "@nomos/shared";
import type { TaigaClient } from "./client.js";
import type { ProjectSource } from "../../projects/projects.js";

type Row = { id: number; name: string };

/** The Taiga side of a NOMOS project: which projects exist and the statuses of their tasks. It only reads. */
export function taigaProjectSource(client: () => Pick<TaigaClient, "get" | "getAll">): ProjectSource {
  const statuses = async (project: string | number): Promise<ConnectorStatus[]> =>
    ((await client().getAll("/task-statuses", { project })) as (Row & { is_closed: boolean })[]).map((s) => ({ id: String(s.id), name: s.name, closed: s.is_closed }));
  return {
    connector: "taiga",
    capabilities: ["work_item.read", "work_item.assign", "workflow.status"],
    statuses,
    async list(): Promise<ConnectorProject[]> {
      const me = (await client().get("/users/me")) as { id: number };
      // Without the member filter Taiga also lists the public projects of everybody else.
      const rows = (await client().getAll("/projects", { member: me.id })) as Row[];
      return Promise.all(rows.map(async (p) => ({ id: String(p.id), name: p.name, statuses: await statuses(p.id) })));
    },
  };
}
