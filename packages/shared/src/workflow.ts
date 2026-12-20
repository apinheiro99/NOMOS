import { z } from "zod";
import { ArtifactModels, CardSections, CARD_SECTIONS } from "./artifacts.ts";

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
  color: z.string().regex(/^#[0-9a-f]{6}$/i).default(STATE_COLOR),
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
  /** The sections of the description of every card (the Card Contract). Documents saved before it existed have the default nine. */
  cardSections: CardSections.default(CARD_SECTIONS),
});
export type WorkflowDocument = z.infer<typeof WorkflowDocument>;

export const emptyWorkflow = (): WorkflowDocument => ({
  schemaVersion: 1,
  states: [],
  transitions: [],
  settings: { maxActiveTasks: 1, taskSelection: "FIRST" },
  artifacts: [],
  cardSections: CARD_SECTIONS,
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

export const Release = z.string().regex(/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/, "Use three numbers, like 1.2.0");

export function compareReleases(a: string, b: string): number {
  const [x, y] = [a, b].map((v) => v.split(".").map(Number));
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

/** The releases of a project, newest number first. */
export const released = (versions: readonly WorkflowVersion[]): (WorkflowVersion & { release: string })[] =>
  versions.filter((v): v is WorkflowVersion & { release: string } => v.release !== null).sort((a, b) => compareReleases(b.release, a.release));

/** The number a version gets when it is put in force without having been published. */
export function nextRelease(versions: readonly WorkflowVersion[]): string {
  const latest = released(versions)[0]?.release;
  if (!latest) return "1.0.0";
  const [major, minor] = latest.split(".").map(Number);
  return `${major}.${minor + 1}.0`;
}
