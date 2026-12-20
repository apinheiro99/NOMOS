import type pg from "pg";
import { CardTemplates, DEFAULT_TEMPLATE, ProjectTemplate, StoredTemplate, TemplateDraft, TemplateLibrary, headings, latestVersions, compareReleases, sectionRules, seedLibrary } from "@nomos/shared";
import { z } from "zod";
import { withTransaction } from "../db/project-lock.js";
import { Problem, parseInput, revisionConflict } from "../problem.js";

/** The provisioning template of new projects. The database is where it lives; the one that ships with NOMOS only fills an empty table, so an update never undoes an edit. */
export function createTemplates(pool: pg.Pool) {
  async function get(): Promise<StoredTemplate> {
    await pool.query("INSERT INTO project_template (template) VALUES ($1) ON CONFLICT DO NOTHING", [JSON.stringify(DEFAULT_TEMPLATE)]);
    const row = (await pool.query("SELECT revision, template FROM project_template")).rows[0];
    return StoredTemplate.parse(row);
  }
  /** One writer at a time, in one transaction. */
  async function locked<T>(run: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try {
      return await withTransaction(client, async () => {
        await client.query("SELECT pg_advisory_xact_lock(hashtext('template-library'))");
        return run(client);
      });
    } finally {
      client.release();
    }
  }

  async function insertVersion(client: pg.PoolClient, v: TemplateLibrary["versions"][number]) {
    await client.query("INSERT INTO template_versions (id, version, type, name, body, field_rules) VALUES ($1, $2, $3, $4, $5, $6)", [v.id, v.version, v.type, v.name, v.text, JSON.stringify(v.fieldRules)]);
  }

  /** The library. The files that ship with NOMOS only fill an empty one. */
  async function library(): Promise<TemplateLibrary> {
    if ((await pool.query("SELECT 1 FROM template_versions LIMIT 1")).rowCount === 0) {
      await locked(async (client) => {
        if ((await client.query("SELECT 1 FROM template_versions LIMIT 1")).rowCount !== 0) return;
        const seed = seedLibrary();
        for (const v of seed.versions) {
          await insertVersion(client, v);
          await client.query("INSERT INTO template_rounds VALUES ($1, $2) ON CONFLICT DO NOTHING", [v.id, v.startsRound]);
        }
        for (const [type, id] of Object.entries(seed.cards)) await client.query("INSERT INTO card_templates VALUES ($1, $2) ON CONFLICT DO NOTHING", [type, id]);
      });
    }
    const [versions, cards] = await Promise.all([
      pool.query('SELECT v.id, v.type, v.name, v.version, v.body AS text, v.field_rules AS "fieldRules", coalesce(r.starts_round, false) AS "startsRound" FROM template_versions v LEFT JOIN template_rounds r ON r.id = v.id ORDER BY v.published_at, v.id, v.version'),
      pool.query("SELECT item_type, template_id FROM card_templates"),
    ]);
    return TemplateLibrary.parse({ versions: versions.rows, cards: { epic: null, story: null, task: null, issue: null, ...Object.fromEntries(cards.rows.map((r) => [r.item_type, r.template_id])) } });
  }

  const unknown = () => new Problem(404, "template-not-found", "Template not found", "There is no template with this id.");

  return {
    library,
    /** A new version of a template, or the first one of a new template. */
    async publish(input: unknown): Promise<TemplateLibrary> {
      const draft = parseInput(TemplateDraft, input, "template");
      await library();
      await locked(async (client) => {
        const rows = (await client.query("SELECT id, type, name, version, field_rules FROM template_versions")).rows;
        const own = rows.filter((r) => r.id === draft.id);
        const latest = latestVersions(own)[0];
        if (latest && latest.type !== draft.type) throw new Problem(422, "invalid-template", "The template is not valid", "A template keeps its type.");
        if (latest && compareReleases(draft.version, latest.version) <= 0) throw new Problem(409, "template-version-taken", "Version not above the latest", `Use a number above ${latest.version}.`);
        if (latestVersions(rows).some((r) => r.id !== draft.id && r.name.toLowerCase() === draft.name.toLowerCase())) throw new Problem(409, "template-name-taken", "Name already used", `Another template is called "${draft.name}".`);
        await insertVersion(client, { ...draft, startsRound: false, fieldRules: sectionRules(draft.text, latest?.field_rules) });
      });
      return library();
    },
    async setStartsRound(id: string, input: unknown): Promise<TemplateLibrary> {
      const { startsRound } = parseInput(z.object({ startsRound: z.boolean() }), input, "template");
      if (!(await library()).versions.some((v) => v.id === id)) throw unknown();
      await pool.query("INSERT INTO template_rounds VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET starts_round = $2", [id, startsRound]);
      return library();
    },
    async setCards(input: unknown): Promise<TemplateLibrary> {
      const cards = parseInput(CardTemplates, input, "template");
      const { versions } = await library();
      if (Object.values(cards).some((id) => id !== null && !versions.some((v) => v.id === id && v.type === "description"))) throw unknown();
      await locked(async (client) => {
        for (const [type, id] of Object.entries(cards)) await client.query("INSERT INTO card_templates VALUES ($1, $2) ON CONFLICT (item_type) DO UPDATE SET template_id = $2", [type, id]);
      });
      return library();
    },
    /** The sections a card of each type is written with: the headings of the newest version of its template. Null: none. */
    async cardSections(): Promise<Record<keyof CardTemplates, string[] | null>> {
      const { versions, cards } = await library();
      const newest = latestVersions(versions);
      const of = (id: string | null) => { const found = newest.find((v) => v.id === id); return found ? headings(found.text) : null; };
      return { epic: of(cards.epic), story: of(cards.story), task: of(cards.task), issue: of(cards.issue) };
    },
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
