import type { ConnectorProject, ConnectorStatus } from "@nomos/shared";
import { TaigaClient } from "./client.js";
import type { ProjectSource } from "../../projects/projects.js";

type Row = { id: number; name: string };

/** The Taiga side of a NOMOS project: which projects exist and the statuses of their tasks. It only reads. */
export function taigaProjectSource(client: () => Promise<Pick<TaigaClient, "get" | "getAll">>): ProjectSource {
  const statuses = async (project: string | number): Promise<ConnectorStatus[]> =>
    ((await (await client()).getAll("/task-statuses", { project })) as (Row & { is_closed: boolean })[]).map((s) => ({ id: String(s.id), name: s.name, closed: s.is_closed }));
  return {
    connector: "taiga",
    name: "Taiga",
    check: (login) => new TaigaClient(login).authenticatedUsername(),
    capabilities: ["work_item.read", "work_item.assign", "workflow.status"],
    statuses,
    async list(): Promise<ConnectorProject[]> {
      const taiga = await client();
      const me = (await taiga.get("/users/me")) as { id: number };
      // Without the member filter Taiga also lists the public projects of everybody else.
      const rows = (await taiga.getAll("/projects", { member: me.id })) as Row[];
      return Promise.all(rows.map(async (p) => ({ id: String(p.id), name: p.name, statuses: await statuses(p.id) })));
    },
  };
}
