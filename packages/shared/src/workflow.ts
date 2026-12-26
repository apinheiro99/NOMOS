import { z } from "zod";
import { VERSION_PATTERN, bump, compareReleases } from "./version.ts";
import { ArtifactModels, type ArtifactModel } from "./artifacts.ts";

// The workflow document: what a person draws and what a version stores. It is NOMOS's own format, never the canvas library's.

export const PillUse = z.object({
  id: z.string().min(1),
  pill: z.string().min(1),
  version: z.number().int().positive(),
  params: z.record(z.string(), z.string()),
});
export type PillUse = z.infer<typeof PillUse>;

/** What the workflow governs: Tasks and Stories, with one engine. A State and the Transitions between States belong to one of them. */
export const GovernedItem = z.enum(["task", "story"]);
export type GovernedItem = z.infer<typeof GovernedItem>;

/** A State that was given no color. */
export const STATE_COLOR = "#8b9dc3";

export const WorkflowState = z.object({
  id: z.string().min(1),
  /** Documents saved before Stories were governed have only Task States. */
  itemType: GovernedItem.default("task"),
  name: z.string().trim().min(1).max(60),
  /** The color of its column in the Connector, when NOMOS creates it. */
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default(STATE_COLOR),
  initial: z.boolean(),
  terminal: z.boolean(),
  /** A Task: counts against `settings.maxActiveTasks`. A Story: it has started, so its Tasks may start. */
  active: z.boolean(),
  /** Connector status (of Tasks or of Stories, by `itemType`) this State maps to. `null`: the status is created on activation. */
  connectorStatus: z.string().nullable(),
  x: z.number(),
  y: z.number(),
});
export type WorkflowState = z.infer<typeof WorkflowState>;

export const Transition = z.object({
  id: z.string().min(1),
  from: z.string().min(1),
  to: z.string().min(1),
  guards: z.array(PillUse),
  effects: z.array(PillUse),
});
export type Transition = z.infer<typeof Transition>;

export const WorkflowSettings = z.object({
  /** `null`: unlimited. */
  maxActiveTasks: z.number().int().positive().nullable(),
  taskSelection: z.enum(["FIRST", "LAST"]),
});
export type WorkflowSettings = z.infer<typeof WorkflowSettings>;

export const WorkflowDocument = z.object({
  schemaVersion: z.literal(1),
  states: z.array(WorkflowState),
  transitions: z.array(Transition),
  settings: WorkflowSettings,
  /** What a Transition can ask for with the pill Artifact Required. Documents saved before it existed have none. */
  artifacts: ArtifactModels.default([]),
});
export type WorkflowDocument = z.infer<typeof WorkflowDocument>;

export const emptyWorkflow = (): WorkflowDocument => ({
  schemaVersion: 1,
  states: [],
  transitions: [],
  settings: { maxActiveTasks: 1, taskSelection: "FIRST" },
  artifacts: [],
});

/** What a person calls a version. Blank means no name. */
export const WorkflowName = z.object({ name: z.string().trim().max(60).nullable().transform((name) => name || null) });

export const WorkflowVersion = z.object({
  number: z.number().int().positive(),
  name: z.string().nullable(),
  status: z.enum(["draft", "published", "active", "archived"]),
  /** X.Y.Z, given when the version is published or put in force. From then on the document never changes. */
  release: z.string().nullable().default(null),
  /** Optimistic concurrency token: it changes on every save (ETag / If-Match). */
  revision: z.number().int().positive(),
  basedOn: z.number().int().positive().nullable(),
  author: z.string(),
  updatedAt: z.iso.datetime(),
  activatedAt: z.iso.datetime().nullable(),
  document: WorkflowDocument,
});
export type WorkflowVersion = z.infer<typeof WorkflowVersion>;

/** The version whose copy new projects are born with. Null: the workflow that ships with NOMOS. */
export const DefaultWorkflow = z.object({ projectId: z.string(), number: z.number().int().positive() }).nullable();
export type DefaultWorkflow = z.infer<typeof DefaultWorkflow>;

export const Release = z.string().regex(VERSION_PATTERN, "Use three numbers, like 1.2.0");

/** The releases of a project, newest number first. */
export const released = (versions: readonly WorkflowVersion[]): (WorkflowVersion & { release: string })[] =>
  versions.filter((v): v is WorkflowVersion & { release: string } => v.release !== null).sort((a, b) => compareReleases(b.release, a.release));

/** The number a version gets when it is put in force without having been published. */
export function nextRelease(versions: readonly WorkflowVersion[]): string {
  const latest = released(versions)[0]?.release;
  return latest ? bump(latest, "minor") : "1.0.0";
}

/** What a draft is told about one template. `template` null takes the artifact out. */
export const DraftTemplate = z.object({ revision: z.number().int().positive(), artifactId: z.string().optional(), template: z.object({ id: z.string(), version: z.string() }).nullable() });

/** A library template as an artifact of a workflow holds it. */
export type AttachedTemplate = { id: string; version: string; name: string; startsRound: boolean; sections: string[]; fieldRules: ArtifactModel["fieldRules"]; agentInstructions?: string | null };

/** A template enters a workflow by reference to that exact version, one entry per version in use. `into` points an entry that exists at it. */
export function attachTemplate(document: WorkflowDocument, { id: templateId, version, ...content }: AttachedTemplate, newId: string, into?: string): { document: WorkflowDocument; artifactId: string } {
  const same = document.artifacts.filter((a) => a.templateId === templateId);
  const held = document.artifacts.find((a) => a.id === into) ?? same.find((a) => a.version === version)
    // What was written only here gives way to the library template of the same name.
    ?? document.artifacts.find((a) => a.templateId === undefined && a.name.toLowerCase() === content.name.toLowerCase());
  const artifactId = held?.id ?? newId;
  const entry = { ...(held ?? { id: artifactId, answers: same[0]?.answers ?? [] }), ...content, templateId, version };
  const artifacts = held
    ? document.artifacts.map((a) => (a === held ? entry : a))
    // Whoever answered this template at another version answers the new entry too.
    : [...document.artifacts.map((a) => (same.some((s) => a.answers.includes(s.id)) ? { ...a, answers: [...a.answers, artifactId] } : a)), entry];
  return { document: { ...document, artifacts }, artifactId };
}
