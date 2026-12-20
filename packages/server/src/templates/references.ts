import type pg from "pg";
import { WorkflowDocument, compareReleases, headings } from "@nomos/shared";

// A workflow keeps (templateId, version); name, sections, rules and "starts a round" belong to the library and are read from it.

export type LibraryRow = { id: string; version: string; type: string; name: string; body: string; field_rules: Record<string, unknown>; starts_round: boolean };
type Stored = Record<string, unknown> & { id: string; templateId?: string; version: string };
export type StoredDocument = Record<string, unknown> & { artifacts?: Stored[] };

export const libraryRows = async (db: pg.Pool | pg.PoolClient): Promise<LibraryRow[]> =>
  (await db.query("SELECT v.id, v.version, v.type, v.name, v.body, v.field_rules, coalesce(r.starts_round, false) AS starts_round FROM template_versions v LEFT JOIN template_rounds r ON r.id = v.id")).rows;

export const content = (t: LibraryRow) => ({ name: t.name, startsRound: t.starts_round, sections: headings(t.body), fieldRules: t.field_rules });

const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
};

/** What the database holds, filled in from the library. */
export function hydrate(document: StoredDocument, rows: LibraryRow[]): WorkflowDocument {
  const artifacts = (document.artifacts ?? []).map((a) => {
    const found = a.templateId !== undefined && rows.find((t) => t.id === a.templateId && t.version === a.version);
    return found ? { ...a, ...content(found) } : a;
  });
  return WorkflowDocument.parse({ ...document, artifacts });
}

/** What the database keeps: a copy of a library version becomes its reference. Anything else keeps its content and no reference. */
export function dehydrate(document: WorkflowDocument, rows: LibraryRow[]): StoredDocument {
  const artifacts = document.artifacts.map((a) => {
    const { id, name, startsRound, sections, fieldRules, ...rest } = a;
    delete rest.templateId;
    const found = rows.find((t) => t.type === "artifact" && t.version === a.version && t.name.toLowerCase() === name.toLowerCase() && same(headings(t.body), sections) && (fieldRules === undefined || same(t.field_rules, fieldRules)));
    return found ? { id, templateId: found.id, ...rest } : { id, name, startsRound, sections, fieldRules, ...rest };
  });
  return { ...document, artifacts };
}

/** The shipped workflow with its templates as the library has them now: the same version, or else the newest of the same template. */
export function fromLibrary(document: WorkflowDocument, rows: LibraryRow[]): WorkflowDocument {
  const artifacts = document.artifacts.map((a) => {
    const own = rows.filter((t) => t.id === a.templateId).sort((x, y) => compareReleases(y.version, x.version));
    const found = own.find((t) => t.version === a.version) ?? own[0];
    return found ? { ...a, version: found.version, ...content(found) } as typeof a : a;
  });
  return { ...document, artifacts };
}
