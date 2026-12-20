import { z } from "zod";
import { TEMPLATE_CATALOG } from "./catalog.ts";
import { FieldRule } from "./artifacts.ts";

// The template library: the texts agents fill in. A published version is never changed; a new text is a new version.
// The database is where it lives; the files in templates/ only fill an empty one.

export const rank = (v: string) => v.split(".").reduce((n, p) => n * 100000 + Number(p), 0);
export const bump = (v: string, level: string) => {
  const [a, b, c] = v.split(".").map(Number);
  return level === "major" ? `${a + 1}.0.0` : level === "minor" ? `${a}.${b + 1}.0` : `${a}.${b}.${c + 1}`;
};

const HEADING = /^\*\*([^*\n]+)\*\*$/;
/** The bold standalone lines of a text: the sections it asks for. */
export const headings = (text: string) => text.split("\n").flatMap((l) => HEADING.exec(l.trim())?.[1].trim() || []);

/** The rule of each section: the text under its heading, with the requirement the previous version had for that name. */
export function sectionRules(text: string, previous: Record<string, FieldRule> = {}): Record<string, FieldRule> {
  const lines = text.split("\n");
  const starts = lines.flatMap((l, i) => (headings(l).length ? [i] : []));
  return Object.fromEntries(starts.map((start, n) => {
    const name = headings(lines[start])[0];
    const instructions = lines.slice(start + 1, starts[n + 1]).join("\n").trim() || `Write ${name}.`;
    return [name, { requirement: previous[name]?.requirement ?? "required_allow_none", instructions }];
  }));
}

export const TemplateType = z.enum(["artifact", "description"]);
export const TemplateDraft = z.object({
  id: z.string().min(1).max(100),
  type: TemplateType,
  name: z.string().trim().min(1, "Give it a name").max(60).regex(/^[^\n*]+$/, "A name has one line and no *"),
  version: z.string().regex(/^\d{1,4}\.\d{1,4}\.\d{1,4}$/, "A version is MAJOR.MINOR.PATCH"),
  text: z.string().max(50_000).refine((t) => headings(t).length > 0, "Write at least one **heading** on its own line")
    .refine((t) => new Set(headings(t).map((h) => h.toLowerCase())).size === headings(t).length, "Two headings have the same name"),
});
export type TemplateDraft = z.infer<typeof TemplateDraft>;
export const TemplateVersion = TemplateDraft.extend({ text: z.string(), fieldRules: z.record(z.string(), FieldRule), startsRound: z.boolean() });
export type TemplateVersion = z.infer<typeof TemplateVersion>;

/** The card description template of each type of item. Null: none. */
export const CardTemplates = z.object({ epic: z.string().nullable(), story: z.string().nullable(), task: z.string().nullable(), issue: z.string().nullable() });
export type CardTemplates = z.infer<typeof CardTemplates>;

export const TemplateLibrary = z.object({ versions: z.array(TemplateVersion), cards: CardTemplates });
export type TemplateLibrary = z.infer<typeof TemplateLibrary>;

export function seedLibrary(): TemplateLibrary {
  return {
    versions: TEMPLATE_CATALOG.map(({ id, type, name, version, sections, fieldRules }) => ({
      id, type, name, version, fieldRules, startsRound: id.includes("blueprint"),
      text: sections.map((s) => `**${s}**\n${fieldRules[s]?.instructions ?? ""}`).join("\n\n"),
    })),
    cards: { epic: null, story: "story-description", task: "task-description", issue: null },
  };
}
