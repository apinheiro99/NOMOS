import type pg from "pg";
import { CardTemplates, DEFAULT_TEMPLATE, ProjectTemplate, StoredTemplate, TemplateDraft, TemplateLibrary, headings, latestVersions, compareReleases, resolveDraft, type DescriptionContract, type TemplateUse } from "@nomos/shared";
import { z } from "zod";
import { inTransaction } from "../db/project-lock.js";
import { Problem, parseInput, revisionConflict } from "../problem.js";
import { dehydrate, hydrate, libraryRows, content } from "./references.js";
import { keep } from "./retention.js";

/** The provisioning template of new projects. The database is where it lives; the one that ships with NOMOS only fills an empty table, so an update never undoes an edit. */
export function createTemplates(pool: pg.Pool) {
  async function get(): Promise<StoredTemplate> {
    await pool.query("INSERT INTO project_template (template) VALUES ($1) ON CONFLICT DO NOTHING", [JSON.stringify(DEFAULT_TEMPLATE)]);
    const row = (await pool.query("SELECT revision, template FROM project_template")).rows[0];
    return StoredTemplate.parse(row);
  }
  /** One writer at a time, in one transaction. */
  async function locked<T>(run: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    return inTransaction(pool, async (client) => {
      await client.query("SELECT pg_advisory_xact_lock(hashtext('template-library'))");
      return run(client);
    });
  }

  async function insertVersion(client: pg.PoolClient, v: TemplateLibrary["versions"][number]) {
    await client.query("INSERT INTO template_versions (id, version, type, name, body, field_rules, agent_instructions) VALUES ($1, $2, $3, $4, $5, $6, $7)", [v.id, v.version, v.type, v.name, v.text, JSON.stringify(v.fieldRules), v.agentInstructions]);
  }

  async function library(): Promise<TemplateLibrary> {
    const [versions, cards] = await Promise.all([
      pool.query('SELECT v.id, v.type, v.name, v.version, v.body AS text, v.field_rules AS "fieldRules", v.agent_instructions AS "agentInstructions", coalesce(r.starts_round, false) AS "startsRound" FROM template_versions v LEFT JOIN template_rounds r ON r.id = v.id ORDER BY v.published_at, v.id, v.version'),
      pool.query("SELECT item_type, template_id FROM card_templates"),
    ]);
    return TemplateLibrary.parse({ versions: versions.rows, cards: { epic: null, story: null, task: null, issue: null, ...Object.fromEntries(cards.rows.map((r) => [r.item_type, r.template_id])) } });
  }

  /** What a card of each type must be written as: the newest version of its template. Null: none. */
  async function cardContracts(): Promise<Record<keyof CardTemplates, DescriptionContract | null>> {
    const { versions, cards } = await library();
    const newest = latestVersions(versions);
    const of = (id: string | null) => { const found = newest.find((v) => v.id === id); return found ? { sections: headings(found.text), fieldRules: found.fieldRules, agentInstructions: found.agentInstructions } : null; };
    return { epic: of(cards.epic), story: of(cards.story), task: of(cards.task), issue: of(cards.issue) };
  }

  const named = (n: unknown) => z.object({ id: z.string(), version: z.string() }).optional().parse(n);

  /** Who uses each template. `version` null: a card type, which follows the template. */
  async function usage(db: pg.Pool | pg.PoolClient = pool): Promise<TemplateUse[]> {
    const [workflows, cards] = await Promise.all([
      db.query(`SELECT DISTINCT a->>'templateId' AS id, a->>'version' AS version, p.name AS project, v.number, v.release, v.status, p.id AS project_id
        FROM workflow_versions v JOIN projects p ON p.id = v.project_id CROSS JOIN LATERAL jsonb_array_elements(coalesce(v.document->'artifacts', '[]')) a
        WHERE a ? 'templateId' ORDER BY p.name, v.number DESC`),
      db.query("SELECT item_type, template_id FROM card_templates WHERE template_id IS NOT NULL"),
    ]);
    const plural: Record<string, string> = { epic: "Epics", story: "Stories", task: "Tasks", issue: "Issues" };
    return [
      ...workflows.rows.map((r) => ({ templateId: r.id, version: r.version, where: `${r.project} ${r.release ? `v${r.release}` : `draft ${r.number}`}${r.status === "active" ? " (in force)" : ""}` })),
      ...cards.rows.map((r) => ({ templateId: r.template_id, version: null, where: `Card description of ${plural[r.item_type]}` })),
    ];
  }

  /** Puts `to` wherever one of `gone` was, in every workflow version. One that already has `to` keeps one of the two. */
  async function replace(client: pg.PoolClient, gone: { id: string; version: string }[], to: { id: string; version: string }) {
    const rows = await libraryRows(client);
    const target = rows.find((t) => t.id === to.id && t.version === to.version)!;
    const isGone = (a: { templateId?: string; version: string }) => gone.some((g) => g.id === a.templateId && g.version === a.version);
    await client.query("SELECT 1 FROM projects ORDER BY id FOR UPDATE");
    for (const row of (await client.query("SELECT project_id, number, document FROM workflow_versions")).rows) {
      if (!row.document.artifacts?.some(isGone)) continue;
      const document = hydrate(row.document, rows);
      for (const old of document.artifacts.filter(isGone)) {
        const kept = document.artifacts.find((a) => a !== old && !isGone(a) && a.name.toLowerCase() === target.name.toLowerCase());
        if (!kept) { Object.assign(old, content(target), { templateId: to.id, version: to.version }); continue; }
        Object.assign(kept, content(target), { templateId: to.id, version: to.version });
        for (const t of document.transitions) for (const use of [...t.guards, ...t.effects]) for (const [key, value] of Object.entries(use.params)) if (value === old.id) Object.assign(use.params, { [key]: kept.id });
        document.artifacts = document.artifacts.filter((a) => a !== old);
      }
      await client.query("UPDATE workflow_versions SET document = $3, revision = revision + 1 WHERE project_id = $1 AND number = $2", [row.project_id, row.number, JSON.stringify(dehydrate(document, rows))]);
    }
  }

  const unknown = () => new Problem(404, "template-not-found", "Template not found", "There is no template with this id.");

  return {
    library,
    usage: () => usage(),
    /** A new version of a template, or the first one of a new template. */
    async publish(input: unknown): Promise<TemplateLibrary> {
      const draft = parseInput(TemplateDraft, input, "template");
      await locked(async (client) => {
        const rows = (await client.query('SELECT id, type, name, version, field_rules AS "fieldRules", agent_instructions AS "agentInstructions" FROM template_versions')).rows;
        const own = rows.filter((r) => r.id === draft.id);
        const latest = latestVersions(own)[0];
        if (latest && latest.type !== draft.type) throw new Problem(422, "invalid-template", "The template is not valid", "A template keeps its type.");
        if (latest && compareReleases(draft.version, latest.version) <= 0) throw new Problem(409, "template-version-taken", "Version not above the latest", `Use a number above ${latest.version}.`);
        if (!latest && latestVersions(rows).some((r) => r.name.toLowerCase() === draft.name.toLowerCase())) throw new Problem(409, "template-name-taken", "Name already used", `Another template is called "${draft.name}".`);
        // The name belongs to the template and only a rename changes it: a screen that still shows the old one cannot split the versions.
        await insertVersion(client, { ...draft, name: latest?.name ?? draft.name, startsRound: false, ...resolveDraft(draft, latest) });
      });
      return library();
    },
    /** Deletes the rows of one version, or of the whole template. What is used needs a replacement, so the last template of a kind in use stays. */
    async remove(id: string, version?: string, replacement?: unknown): Promise<TemplateLibrary> {
      const to = named(replacement);
      await locked(async (client) => {
        const all = (await client.query("SELECT id, version, type, name, body, field_rules, agent_instructions, published_at FROM template_versions")).rows;
        const gone = all.filter((v) => v.id === id && (version === undefined || v.version === version));
        if (gone.length === 0) throw unknown();
        const whole = gone.length === all.filter((v) => v.id === id).length;
        const uses = (await usage(client)).filter((u) => u.templateId === id && (u.version === null ? whole : gone.some((g) => g.version === u.version)));
        const target = to && all.find((v) => v.id === to.id && v.version === to.version && !gone.includes(v) && v.type === gone[0].type);
        if (uses.length > 0 && !target) throw new Problem(409, "template-in-use", "This is in use", "Choose what takes its place.");
        const startsRound = (await client.query("SELECT starts_round FROM template_rounds WHERE id = $1", [id])).rows[0]?.starts_round ?? false;
        const newest = latestVersions(gone)[0];
        await keep(client, version ? `${newest.name} ${version}` : newest.name, version ? "Template version" : "Template", { versions: gone, startsRound });
        if (target) await replace(client, gone, target);
        await client.query("DELETE FROM template_versions WHERE id = $1 AND ($2::text IS NULL OR version = $2)", [id, version ?? null]);
        if (!whole) return;
        // The template is gone: nothing keeps pointing at it.
        await client.query("DELETE FROM template_rounds WHERE id = $1", [id]);
        await client.query("UPDATE card_templates SET template_id = $2 WHERE template_id = $1", [id, target?.id ?? null]);
      });
      return library();
    },
    /** The name of the template, on every version at once. `from` is the name the person saw: someone else's rename is not overwritten. */
    async rename(id: string, input: unknown): Promise<TemplateLibrary> {
      const { name, from } = parseInput(z.object({ name: z.string().trim().min(1).max(60), from: z.string() }), input, "template");
      await locked(async (client) => {
        const rows = (await client.query("SELECT id, name, version FROM template_versions")).rows;
        const own = latestVersions(rows.filter((r) => r.id === id))[0];
        if (!own) throw unknown();
        if (own.name === name) return;
        if (own.name !== from) throw new Problem(409, "template-renamed", "The name changed meanwhile", `This template is now called "${own.name}".`);
        if (latestVersions(rows).some((r) => r.id !== id && r.name.toLowerCase() === name.toLowerCase())) throw new Problem(409, "template-name-taken", "Name already used", `Another template is called "${name}".`);
        await client.query("UPDATE template_versions SET name = $2 WHERE id = $1", [id, name]);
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
    cardContracts,
    /** The sections a card of each type is written with: the headings of the newest version of its template. Null: none. */
    async cardSections(): Promise<Record<keyof CardTemplates, string[] | null>> {
      const { epic, story, task, issue } = await cardContracts();
      return { epic: epic?.sections ?? null, story: story?.sections ?? null, task: task?.sections ?? null, issue: issue?.sections ?? null };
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
