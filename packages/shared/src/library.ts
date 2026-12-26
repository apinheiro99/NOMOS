import { z } from "zod";
import { TEMPLATE_CATALOG } from "./catalog.ts";
import { FieldRule } from "./artifacts.ts";
import { EXECUTION_TYPE, templateSections } from "./description.ts";
import { VERSION_PATTERN, bump } from "./version.ts";

// The template library: the texts agents fill in. A published version is never changed; a new text is a new version.
// The database is where it lives; a migration fills it with the shipped ones.

/** The bold standalone lines of a text outside fenced code: the sections it asks for. */
export const headings = (text: string) => templateSections(text).map((s) => s.name);

/** The rule of each section: the text under its heading, with the requirement the previous version had for that name. */
export function sectionRules(text: string, previous: Record<string, FieldRule> = {}): Record<string, FieldRule> {
  return Object.fromEntries(templateSections(text).map(({ name, body }) => [name, { requirement: Object.hasOwn(previous, name) ? previous[name].requirement : "required_allow_none", instructions: body || `Write ${name}.` }]));
}

export const TemplateType = z.enum(["artifact", "description"]);
/** What the author of a card or an artifact is told about the whole of it. Guidance only, never part of what is written. Null: not known. "": none. */
const AgentInstructions = z.string().max(50_000).nullable();
const Draft = z.object({
  id: z.string().min(1).max(100),
  type: TemplateType,
  name: z.string().trim().min(1, "Give it a name").max(60).regex(/^[^\n*]+$/, "A name has one line and no *"),
  version: z.string().regex(VERSION_PATTERN, "A version is MAJOR.MINOR.PATCH"),
  text: z.string().max(50_000).refine((t) => headings(t).length > 0, "Write at least one **heading** on its own line")
    .refine((t) => new Set(headings(t).map((h) => h.toLowerCase())).size === headings(t).length, "Two headings have the same name")
    .refine((t) => headings(t).every((h) => h.length <= 60), "A heading has at most 60 characters")
    .refine((t) => !headings(t).includes("__proto__"), "A heading cannot be named __proto__"),
  /** One rule per heading of the text. Left out: each name keeps the requirement the latest version gave it. */
  // A record drops a __proto__ key without a word, so it is refused before that.
  fieldRules: z.preprocess((rules, context) => {
    if (rules && Object.hasOwn(rules, "__proto__")) context.addIssue({ code: "custom", message: "No rule can be named __proto__" });
    return rules;
  }, z.record(z.string(), FieldRule)).optional(),
  /** Left out: what the latest version says. */
  agentInstructions: AgentInstructions.optional(),
});

/** A Task description is assigned by its Execution Type, so a template that asks for it cannot let it go unwritten. */
const mustBeRequired = (type: string, heading: string) => type === "description" && heading === EXECUTION_TYPE;

export const TemplateDraft = Draft.superRefine(({ type, text, fieldRules }, context) => {
  if (!fieldRules) return;
  const expected = sectionRules(text), names = Object.keys(fieldRules);
  const wrong = (message: string) => context.addIssue({ code: "custom", path: ["fieldRules"], message });
  if (names.length !== Object.keys(expected).length || names.some((n) => !Object.hasOwn(expected, n))) return wrong("Send one rule for each heading of the text, and no other");
  for (const n of names) {
    if (fieldRules[n].instructions !== expected[n].instructions.trim()) wrong(`The instructions of ${n} are the text under its heading`);
    if (mustBeRequired(type, n) && fieldRules[n].requirement !== "required") wrong(`${n} is always required`);
  }
});
export type TemplateDraft = z.infer<typeof Draft>;
export const TemplateVersion = Draft.extend({ text: z.string(), fieldRules: z.record(z.string(), FieldRule), agentInstructions: AgentInstructions, startsRound: z.boolean() });
export type TemplateVersion = z.infer<typeof TemplateVersion>;

/** What a draft becomes, given the latest version of the same template. */
export function resolveDraft(draft: TemplateDraft, latest?: Pick<TemplateVersion, "fieldRules" | "agentInstructions">) {
  const fieldRules = draft.fieldRules ?? sectionRules(draft.text, latest?.fieldRules);
  if (!draft.fieldRules) for (const [name, rule] of Object.entries(fieldRules)) if (mustBeRequired(draft.type, name)) rule.requirement = "required";
  return { fieldRules, agentInstructions: draft.agentInstructions !== undefined ? draft.agentInstructions : (latest?.agentInstructions ?? null) };
}

/** A new template, empty or a copy of a version. NOMOS gives it its id, its number and a name that is free. */
export const NewTemplate = z.object({
  type: TemplateType,
  name: z.string().trim().min(1).max(60).optional(),
  from: z.object({ id: z.string(), version: z.string() }).optional(),
});
export type NewTemplate = z.infer<typeof NewTemplate>;
export const NEW_TEMPLATE_TEXT = "**First heading**\nWhat to write here.";

/** What changes in the newest version of a template. What is left out stays. */
export const TemplateChanges = z.object({
  /** The version that was read: an edit of an older one is refused, never merged in silence. */
  baseVersion: z.string(),
  text: z.string().max(50_000).optional(),
  agentInstructions: AgentInstructions.optional(),
  /** By heading. */
  requirements: z.record(z.string(), FieldRule.shape.requirement).optional(),
  /** Left out: minor when headings or rules changed, else patch. */
  level: z.enum(["patch", "minor", "major"]).optional(),
  /** A number a person typed, in place of the calculated one. */
  version: z.string().optional(),
});
export type TemplateChanges = z.infer<typeof TemplateChanges>;

/** The name itself, or the first numbered one no template has. */
export function freeName(wanted: string, taken: readonly string[]): string {
  const used = new Set(taken.map((n) => n.toLowerCase()));
  let name = wanted;
  for (let n = 2; used.has(name.toLowerCase()); n += 1) name = `${wanted} ${n}`;
  return name;
}

/** The version that changes would publish over the newest one, and whether anything changes at all. */
export function planVersion(latest: TemplateVersion, changes: TemplateChanges) {
  const text = changes.text ?? latest.text;
  const fieldRules = sectionRules(text, latest.fieldRules);
  for (const [name, rule] of Object.entries(fieldRules)) rule.requirement = mustBeRequired(latest.type, name) ? "required" : (changes.requirements?.[name] ?? rule.requirement);
  const agentInstructions = changes.agentInstructions !== undefined ? changes.agentInstructions : latest.agentInstructions;
  const shape = (rules: Record<string, FieldRule>, of: string) => JSON.stringify(headings(of).map((n) => [n, rules[n]?.requirement ?? "required_allow_none"]));
  const reshaped = shape(fieldRules, text) !== shape(latest.fieldRules, latest.text);
  const changed = reshaped || text !== latest.text || agentInstructions !== latest.agentInstructions;
  const version = changes.version ?? bump(latest.version, changes.level ?? (reshaped ? "minor" : "patch"));
  const unknown = Object.keys(changes.requirements ?? {}).filter((n) => !Object.hasOwn(fieldRules, n));
  return { changed, unknown, draft: { id: latest.id, type: latest.type, name: latest.name, version, text, fieldRules, agentInstructions } };
}

/** The card description template of each type of item. Null: none. */
export const CardTemplates = z.object({ epic: z.string().nullable(), story: z.string().nullable(), task: z.string().nullable(), issue: z.string().nullable() });
export type CardTemplates = z.infer<typeof CardTemplates>;

/** Who uses a template. `version` null: a card type, which follows the template. */
export const TemplateUse = z.object({ templateId: z.string(), version: z.string().nullable(), where: z.string() });
export type TemplateUse = z.infer<typeof TemplateUse>;

export const DeletedItem = z.object({ key: z.string(), name: z.string(), kind: z.enum(["Template", "Template version", "Workflow version"]), deletedAt: z.string(), daysLeft: z.number() });
export type DeletedItem = z.infer<typeof DeletedItem>;
export const Retention = z.object({ days: z.number().int().min(0), items: z.array(DeletedItem) });
export type Retention = z.infer<typeof Retention>;

export const TemplateLibrary = z.object({ versions: z.array(TemplateVersion), cards: CardTemplates });
export type TemplateLibrary = z.infer<typeof TemplateLibrary>;

export function seedLibrary(): TemplateLibrary {
  return {
    versions: TEMPLATE_CATALOG.map(({ id, type, name, version, sections, fieldRules, agentInstructions = null }) => ({
      id, type, name, version, fieldRules, agentInstructions, startsRound: id.includes("blueprint"),
      text: sections.map((s) => `**${s}**\n${fieldRules[s]?.instructions ?? ""}`).join("\n\n"),
    })),
    cards: { epic: null, story: "story-description", task: "task-description", issue: null },
  };
}
