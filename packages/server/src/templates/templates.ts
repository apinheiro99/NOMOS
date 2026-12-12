import type pg from "pg";
import { DEFAULT_TEMPLATE, ProjectTemplate, StoredTemplate } from "@nomos/shared";
import { parseInput, revisionConflict } from "../problem.js";

/** A template saved before artifacts existed has no `artifacts` key: it gets the default ones, and each transition the one of the default transition with the same from and to. An edited one is left as it is. Nothing is written. */
function withArtifacts(template: { artifacts?: unknown; transitions?: { from: string; to: string }[] }) {
  if (template.artifacts !== undefined) return template;
  const asked = (t: { from: string; to: string }) => DEFAULT_TEMPLATE.transitions.find((d) => d.from === t.from && d.to === t.to)?.artifact ?? null;
  return { ...template, artifacts: DEFAULT_TEMPLATE.artifacts, transitions: template.transitions?.map((t) => ({ ...t, artifact: asked(t) })) };
}

/** The template new projects are born from. The database is where it lives; the one that ships with NOMOS only fills an empty table, so an update never undoes an edit. */
export function createTemplates(pool: pg.Pool) {
  async function get(): Promise<StoredTemplate> {
    await pool.query("INSERT INTO project_template (template) VALUES ($1) ON CONFLICT DO NOTHING", [JSON.stringify(DEFAULT_TEMPLATE)]);
    const row = (await pool.query("SELECT revision, template FROM project_template")).rows[0];
    return StoredTemplate.parse({ ...row, template: withArtifacts(row.template) });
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
