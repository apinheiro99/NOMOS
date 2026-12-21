import type { ConnectorProject, ConnectorStatus, ProjectTemplate } from "@nomos/shared";
import { TaigaClient } from "./client.js";
import { applyTemplate } from "./template.js";
import { Problem } from "../../problem.js";
import type { ProjectSource } from "../../projects/projects.js";

type Row = { id: number; name: string };

/** In the description of a project NOMOS has not finished creating: how a repeated request knows its own half-made project. */
const CREATING = "[nomos:creating]";

/** Each actor that has its own account enters the project with a role of its own, named after it, and the same rights as the Product Owner. */
async function addMembers(taiga: TaigaClient, project: number, { actors }: ProjectTemplate): Promise<void> {
  const mine = await taiga.authenticatedUsername();
  const roles = (await taiga.getAll("/roles", { project })) as (Row & { slug: string; permissions: string[] })[];
  const permissions = roles.find((r) => r.slug === "product-owner")?.permissions ?? [];
  // A resumed creation already has some of them.
  const members = new Set(((await taiga.getAll("/users", { project })) as { username: string }[]).map((u) => u.username));
  for (const { name, account } of actors) {
    if (account === null || account === mine || members.has(account)) continue;
    const role = roles.find((r) => r.name === name) ?? ((await taiga.post("/roles", { project, name, permissions, computable: false })) as Row);
    await taiga.post("/memberships", { project, role: role.id, username: account }).catch((error: Error & { status?: number }) => {
      if (error.status !== 400) throw error;
      throw new Problem(422, "member-refused", "An account was not accepted", `Taiga did not accept the account "${account}" of ${name}. It must exist and already share a project with the account NOMOS uses. Change it in Projects, Project template, and create the project again.`);
    });
  }
}

/** The Taiga side of a NOMOS project: which projects exist, the statuses of their tasks, and the birth of a new one. */
export function taigaProjectSource(client: (agent?: string, verify?: boolean) => Promise<TaigaClient>): ProjectSource {
  const statusesOf = (kind: "task" | "userstory") => async (project: string | number): Promise<ConnectorStatus[]> =>
    ((await (await client()).getAll(`/${kind}-statuses`, { project })) as (Row & { is_closed: boolean })[]).map((s) => ({ id: String(s.id), name: s.name, closed: s.is_closed }));
  const statuses = statusesOf("task"), storyStatuses = statusesOf("userstory");
  /** One write of status, owner, comment and blocked state in a Task or a Story. */
  const write = (kind: "tasks" | "userstories") => async (project: string, item: { id: string; version: number }, { status, owner, comment, isBlocked }: { status: string; owner?: string; comment?: string; isBlocked?: boolean }, agent?: string) => {
    // Until the PATCH is sent nothing was written, and neither when the connection never opened: those are refusals, not doubts.
    const notWritten = (error: Error) => error instanceof Problem ? error
      : new Problem(502, "connector-unreachable", "Taiga was not reached", `${error.message}. Nothing was written.`);
    let taiga: TaigaClient;
    let assigned: { assigned_to?: number } = {};
    try {
      taiga = await client(agent, true);
      if (owner !== undefined) {
        const user = ((await taiga.getAll("/users", { project })) as { id: number; username: string }[]).find((u) => u.username === owner);
        if (!user) throw Object.assign(new Error(`${owner} is not a member of the project`), { status: 422 });
        assigned = { assigned_to: user.id };
      }
    } catch (error) {
      throw notWritten(error as Error);
    }
    const after = (await taiga.patch(`/${kind}/${item.id}`, { version: item.version, status: Number(status), ...assigned, ...(isBlocked === undefined ? {} : { is_blocked: isBlocked }), ...(comment === undefined ? {} : { comment }) }).catch((error: Error & { cause?: { code?: string } }) => {
      throw ["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN"].includes(error.cause?.code ?? "") ? notWritten(error) : error;
    })) as { status: number };
    if (String(after?.status) !== status) throw new Error("Taiga answered without the new status");
  };
  /** The projects the Connector account belongs to. Without the member filter Taiga also lists the public projects of everybody else. */
  const mine = async (taiga: TaigaClient) => (await taiga.getAll("/projects", { member: ((await taiga.get("/users/me")) as { id: number }).id })) as (Row & { description?: string | null })[];
  return {
    connector: "taiga",
    name: "Taiga",
    check: (login) => new TaigaClient(login).authenticatedUsername(),
    capabilities: ["work_item.read", "work_item.assign", "work_item.comment", "work_item.block", "workflow.status"],
    statuses,
    storyStatuses,
    async create(name, template, states, governed) {
      const taiga = await client();
      const unfinished = (await mine(taiga)).filter((p) => p.name === name && p.description?.includes(CREATING) && !governed.has(String(p.id)));
      // Two unfinished projects of one name: which one is ours cannot be known, so none is claimed and none is created.
      if (unfinished.length > 1) throw new Problem(409, "ambiguous-unfinished-project", "More than one unfinished project", `Taiga holds ${unfinished.length} unfinished projects named "${name}" (${unfinished.map((p) => p.id).join(", ")}). Remove all but one in Taiga, then create the project again.`);
      const left = unfinished[0];
      const { id } = left ?? ((await taiga.post("/projects", { name, description: `${name}\n\n${CREATING}`, is_private: true })) as { id: number });
      if (left) process.stderr.write(`nomos taiga: resuming the creation of project ${id}\n`);
      try {
        const { ok, modules, profile, identity } = await applyTemplate(taiga, id, template, { dryRun: false, states });
        if (!ok) throw new Error(`the template was not fully applied: ${JSON.stringify({ modules, blockers: profile.blockers, failed: profile.resources.flatMap((r) => r.failed), identity: identity?.kinds.flatMap((k) => k.failed) })}`);
        await addMembers(taiga, id, template);
        return { id: String(id), name, statuses: await statuses(id), storyStatuses: await storyStatuses(id), resumed: left !== undefined };
      } catch (error) {
        // Nobody has used a project born in this call: leaving half of it behind would only confuse. One found from before is kept for the next try.
        if (!left) await taiga.delete(`/projects/${id}`).catch((e: Error) => process.stderr.write(`nomos taiga: project ${id} was left incomplete, creating "${name}" again resumes it: ${e.message}\n`));
        throw error;
      }
    },
    async created(project, name) {
      await (await client()).patch(`/projects/${project}`, { description: name });
    },
    async tasks(project) {
      const rows = (await (await client()).getAll("/tasks", { project })) as (Row & { ref: number; subject: string; status: number; version: number; taskboard_order: number; milestone: number | null; user_story: number | null; assigned_to_extra_info: { username: string } | null })[];
      return rows.map((t) => ({ id: String(t.id), ref: t.ref, subject: t.subject, status: String(t.status), owner: t.assigned_to_extra_info?.username ?? null, version: t.version, order: Number(t.taskboard_order) || 0, sprint: t.milestone === null ? null : String(t.milestone), story: t.user_story == null ? null : String(t.user_story) }));
    },
    async stories(project) {
      const rows = (await (await client()).getAll("/userstories", { project })) as (Row & { ref: number; subject: string; status: number; version: number; assigned_to_extra_info: { username: string } | null })[];
      return rows.map((u) => ({ id: String(u.id), ref: u.ref, subject: u.subject, status: String(u.status), owner: u.assigned_to_extra_info?.username ?? null, version: u.version }));
    },
    async taskContext(project, task) {
      const taiga = await client();
      const [row, history] = await Promise.all([taiga.get(`/tasks/${task.id}`), taiga.getAll(`/history/task/${task.id}`)]) as [{ description?: string | null }, { comment?: string; delete_comment_date?: string | null }[]];
      return { description: row.description ?? "", comments: history.filter((h) => h.comment && !h.delete_comment_date).map((h) => h.comment!) };
    },
    async plan(project) {
      const taiga = await client();
      const [sprints, stories] = await Promise.all([taiga.getAll("/milestones", { project }), taiga.getAll("/userstories", { project })]) as [{ id: number; order: number; closed: boolean }[], { id: number; milestone: number | null; sprint_order: number }[]];
      return { sprints: sprints.map((m) => ({ id: String(m.id), order: m.order, closed: m.closed })), stories: stories.map((u) => ({ id: String(u.id), sprint: u.milestone === null ? null : String(u.milestone), order: Number(u.sprint_order) || 0 })) };
    },
    moveTask: write("tasks"),
    moveStory: write("userstories"),
    async applyTemplate(project, template, options) {
      const { ok, modules, profile, identity } = await applyTemplate(await client(), Number(project), template, options);
      return {
        ok,
        changes: [
          ...(options.dryRun ? modules : []).map((m) => `${m}: turn ${template.modules[m as keyof typeof template.modules] ? "on" : "off"}`),
          ...profile.resources.flatMap((r) => r.ops.map((o) => `${r.resource}: ${o.op} ${o.op === "rename" ? `${o.from} to ${o.name}` : o.name}`)),
          ...profile.defaults.map((d) => `${d.field}: ${d.want}`),
        ],
        blockers: profile.blockers.map((b) => ({ list: b.resource, value: b.value, cards: Object.values(b.cards).reduce((sum, n) => sum + n, 0) })),
        failures: [...profile.resources.flatMap((r) => r.failed), ...(options.dryRun ? [] : modules.map((m) => `${m}: not changed`)), ...(identity?.kinds.flatMap((k) => k.failed.map((f) => f.error)) ?? [])],
      };
    },
    async list(): Promise<ConnectorProject[]> {
      const rows = await mine(await client());
      return Promise.all(rows.map(async (p) => ({ id: String(p.id), name: p.name, statuses: await statuses(p.id) })));
    },
  };
}
