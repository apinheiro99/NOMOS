import type pg from "pg";
import { DEFAULT_ACTOR, DEFAULT_TEMPLATE, ProjectTemplate, StoredTemplate } from "@nomos/shared";
import { parseInput, revisionConflict } from "../problem.js";

type Saved = { artifacts?: { id: string }[]; actors?: { id: string }[]; transitions?: { from: string; to: string; receiver?: unknown }[]; storyStatuses?: { id: string }[]; storyTransitions?: unknown };

/** A template saved before artifacts or receivers existed lacks them: it gets the default artifacts, and each transition the artifact and receiver of the default transition with the same from and to (a receiver only if that actor exists in it). An edited one is left as it is. Nothing is written.
 *  One saved before Stories were governed also gets the default positions of its story statuses and the default story transitions, when every status they use is in it. */
function withDefaults(template: Saved) {
  const same = (t: { from: string; to: string }) => DEFAULT_TEMPLATE.transitions.find((d) => d.from === t.from && d.to === t.to);
  const receiver = (t: { from: string; to: string }) => { const r = same(t)?.receiver ?? null; return r === null || r === DEFAULT_ACTOR || template.actors?.some((a) => a.id === r) ? r : null; };
  const transitions = template.transitions?.map((t) => ({ ...t, ...(template.artifacts === undefined && { artifact: same(t)?.artifact ?? null }), ...(t.receiver === undefined && { receiver: receiver(t) }) }));
  const artifacts = template.artifacts ?? DEFAULT_TEMPLATE.artifacts;
  if (template.storyTransitions !== undefined) return { ...template, artifacts, transitions };
  const statuses = template.storyStatuses ?? [];
  const usable = DEFAULT_TEMPLATE.storyTransitions.every((t) => [t.from, t.to].every((id) => statuses.some((s) => s.id === id)) && [t.receiver, t.actor].every((a) => a == null || a === DEFAULT_ACTOR || template.actors?.some((x) => x.id === a)));
  return {
    ...template, transitions,
    storyStatuses: statuses.map((s) => ({ ...place(s.id), ...s })),
    storyTransitions: usable ? DEFAULT_TEMPLATE.storyTransitions : [],
    artifacts: usable ? [...artifacts, ...DEFAULT_TEMPLATE.artifacts.filter((a) => !artifacts.some((x) => x.id === a.id))] : artifacts,
  };
}
const place = (id: string) => { const d = DEFAULT_TEMPLATE.storyStatuses.find((x) => x.id === id); return d ? { active: d.active, x: d.x, y: d.y } : {}; };

/** The template new projects are born from. The database is where it lives; the one that ships with NOMOS only fills an empty table, so an update never undoes an edit. */
export function createTemplates(pool: pg.Pool) {
  async function get(): Promise<StoredTemplate> {
    await pool.query("INSERT INTO project_template (template) VALUES ($1) ON CONFLICT DO NOTHING", [JSON.stringify(DEFAULT_TEMPLATE)]);
    const row = (await pool.query("SELECT revision, template FROM project_template")).rows[0];
    return StoredTemplate.parse({ ...row, template: withDefaults(row.template) });
  }
  return {
    get,
    /** Projects that exist keep what they received. */
    async save(input: unknown, revision: number): Promise<StoredTemplate> {
      const template = parseInput(ProjectTemplate, input, "template");
      const { rowCount } = await pool.query("UPDATE project_template SET template = $1, revision = revision + 1, updated_at = now() WHERE revision = $2", [JSON.stringify(template), revision]);
      if (rowCount === 0) throw revisionConflict((await get()).revision);
      return { revision: revision + 1, template };
    },
  };
}
export type Templates = ReturnType<typeof createTemplates>;
