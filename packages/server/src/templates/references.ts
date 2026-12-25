import { isDeepStrictEqual } from "node:util";
import type pg from "pg";
import { WorkflowDocument, compareReleases, headings } from "@nomos/shared";
import { Problem } from "../problem.js";

// A workflow keeps (templateId, version); name, sections, rules and "starts a round" belong to the library and are read from it.

export type LibraryRow = { id: string; version: string; type: string; name: string; body: string; field_rules: Record<string, unknown>; agent_instructions: string | null; starts_round: boolean };
type Stored = Record<string, unknown> & { id: string; templateId?: string; version: string };
export type StoredDocument = Record<string, unknown> & { artifacts?: Stored[] };

export const libraryRows = async (db: pg.Pool | pg.PoolClient): Promise<LibraryRow[]> =>
  (await db.query("SELECT v.id, v.version, v.type, v.name, v.body, v.field_rules, v.agent_instructions, coalesce(r.starts_round, false) AS starts_round FROM template_versions v LEFT JOIN template_rounds r ON r.id = v.id")).rows;

export const content = (t: LibraryRow) => ({ name: t.name, startsRound: t.starts_round, sections: headings(t.body), fieldRules: t.field_rules, agentInstructions: t.agent_instructions });

/** What the database holds, filled in from the library. */
export function hydrate(document: StoredDocument, rows: LibraryRow[]): WorkflowDocument {
  const artifacts = (document.artifacts ?? []).map((a) => {
    const found = a.templateId !== undefined && rows.find((t) => t.id === a.templateId && t.version === a.version);
    return found ? { ...a, ...content(found) } : a;
  });
  return WorkflowDocument.parse({ ...document, artifacts });
}

/** What the database keeps: the reference the artifact names, and nothing the library owns. It is never found by content, so two
 * templates alike are never swapped. An artifact that names no template is the workflow's own and keeps its content; a name the library
 * does not hold is refused, never turned into a copy in silence. */
export function dehydrate(document: WorkflowDocument, rows: LibraryRow[]): StoredDocument {
  const artifacts = document.artifacts.map((a) => {
    const { id, name, startsRound, sections, fieldRules, agentInstructions, templateId, ...rest } = a;
    const found = rows.find((t) => t.type === "artifact" && t.id === templateId && t.version === a.version);
    // Refused, not dropped in silence nor kept as a second copy. Name and "Starts a round" are left out: the library may change them under an open draft.
    if (found && !(isDeepStrictEqual(sections, headings(found.body)) && (fieldRules === undefined || isDeepStrictEqual(fieldRules, found.field_rules)) && (agentInstructions === undefined || agentInstructions === found.agent_instructions)))
      throw new Problem(422, "template-content-changed", "The template is not editable here", `${name} ${a.version} belongs to the template library. Publish a new version there, or take the reference out of the artifact.`);
    if (!found && templateId !== undefined)
      throw new Problem(422, "template-missing", "The template is not in the library", `${name} ${a.version} names a template version the library does not hold. Choose an existing version, or take the reference out of the artifact.`);
    return found ? { id, templateId, ...rest } : { id, name, startsRound, sections, fieldRules, ...(agentInstructions !== undefined && { agentInstructions }), ...rest };
  });
  return { ...document, artifacts };
}

/** The shipped workflow with its templates as the library has them now: the same version, or else the newest of the same template.
 * A template deleted from the library leaves the shipped text as the workflow's own. */
export function fromLibrary(document: WorkflowDocument, rows: LibraryRow[]): WorkflowDocument {
  const artifacts = document.artifacts.map((a) => {
    const own = rows.filter((t) => t.id === a.templateId).sort((x, y) => compareReleases(y.version, x.version));
    const found = own.find((t) => t.version === a.version) ?? own[0];
    if (found) return { ...a, version: found.version, ...content(found) } as typeof a;
    const copy = { ...a };
    delete copy.templateId;
    return copy;
  });
  return { ...document, artifacts };
}
