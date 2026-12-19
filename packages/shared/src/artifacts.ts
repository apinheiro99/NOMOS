import { z } from "zod";
import { TEMPLATE_CATALOG } from "./catalog.ts";

// What an agent must write to make a move: the plan before the work, the evidence after it, the approval at the end. The model is data of the workflow;
// the text goes to the Connector, in the same write that moves the item.

const unique = (list: readonly string[]) => new Set(list.map((x) => x.trim().toLowerCase())).size === list.length;
const Name = z.string().trim().min(1, "Give it a name").max(60).regex(/^[^\n*]+$/, "A name has one line and no *");

/** The sections every card is born with. A project keeps its own list in its workflow, and the template says what a new project starts with. */
export const CARD_SECTIONS = TEMPLATE_CATALOG.find((t) => t.type === "description" && t.id === "task-description" && t.version === "1.0.0")!.sections;
export const CardSections = z.array(Name).min(1, "A card needs at least one section").refine(unique, "Two card sections have the same name");

/** What the version in force says about one section: what the author reads, and the only part of it a machine can check. */
export const FieldRule = z.object({ requirement: z.enum(["required", "required_allow_none", "optional"]), instructions: z.string().trim().min(1, "A field rule needs instructions") });
export type FieldRule = z.infer<typeof FieldRule>;

export const ArtifactModel = z.object({
  id: z.string().min(1),
  name: Name,
  version: z.string().trim().min(1, "Give it a version").max(20),
  /** The first artifact of a round of work. The others belong to the round that is open. */
  startsRound: z.boolean(),
  /** Models it answers, by id. The ones written last in the open round are named in its header. */
  answers: z.array(z.string()),
  sections: z.array(Name).min(1, "An artifact needs at least one section").refine(unique, "Two sections have the same name"),
  /** By exact section name; activation asks for one for every section. Versions saved before it have none: every section is then asked for, and None is accepted. */
  fieldRules: z.record(Name, FieldRule).optional(),
});
export type ArtifactModel = z.infer<typeof ArtifactModel>;

export const ArtifactModels = z.array(ArtifactModel).refine((list) => unique(list.map((m) => m.name)) && unique(list.map((m) => m.id)), "Two artifacts have the same name");

/** The part only the author knows. NOMOS fills in everything else. */
export const ArtifactInput = z.object({
  model: z.string().trim().min(1).max(60).describe("The AI model you are, for example claude-opus-5-5"),
  effort: z.string().trim().min(1).max(30).describe("Your reasoning effort, for example High"),
  sections: z.record(Name, z.string()).describe("Text of each section, by its exact name. Follow the fieldRules of the model: None only where a section allows it, and an optional section may be left out. Without fieldRules, write None where there is nothing to say. Send only the sections of the model: any other is refused"),
});
export type ArtifactInput = z.infer<typeof ArtifactInput>;

/** An artifact that was written, as the next ones refer to it. */
export type WrittenArtifact = { id: string; modelId: string; name: string; round: number; /** Actor id of the authenticated author. */ author?: string; /** Actor id named in the Recipient actor section. */ recipient?: string };

/** The section where a requester names who receives the item. */
export const RECIPIENT_SECTION = "Recipient actor";

/** The actor the Recipient actor section names, by id or by name; undefined when it names nobody of the project. */
export function recipientOf<A extends { id: string; name: string }>(actors: readonly A[], input: ArtifactInput | null | undefined) {
  const text = input?.sections[RECIPIENT_SECTION]?.trim().toLowerCase();
  return text ? actors.find((a) => a.id.toLowerCase() === text || a.name.toLowerCase() === text) : undefined;
}

const requirementOf = (model: ArtifactModel, section: string) => model.fieldRules?.[section]?.requirement ?? "required";

/** Null when the text has every section the model asks for, as its rules ask, and no other. */
export function artifactProblem(model: ArtifactModel, input: ArtifactInput | null): string | null {
  const title = `${model.name} ${model.version}`;
  if (!input) return `This move needs the artifact ${title}, with model, effort and the sections: ${model.sections.map((s) => (requirementOf(model, s) === "optional" ? `${s} (optional)` : s)).join(", ")}.`;
  const text = (s: string) => input.sections[s]?.trim();
  const problems: [string, string[]][] = [
    ["misses", model.sections.filter((s) => requirementOf(model, s) !== "optional" && !text(s))],
    ["has a blank optional section, leave it out", model.sections.filter((s) => requirementOf(model, s) === "optional" && input.sections[s] !== undefined && !text(s))],
    ["has sections that cannot be None", model.sections.filter((s) => model.fieldRules?.[s]?.requirement === "required" && text(s)?.toLowerCase() === "none")],
    ["does not have", Object.keys(input.sections).filter((s) => !model.sections.includes(s))],
  ];
  const found = problems.find(([, sections]) => sections.length > 0);
  return found ? `The artifact ${title} ${found[0]}: ${found[1].join(", ")}.` : null;
}

/** The text that goes to the item, and how the next artifacts will refer to it. A system artifact has no model or effort: NOMOS claims none for a deterministic fact. `written` are the ones the item already has, oldest first. */
export function writeArtifact(model: ArtifactModel, input: Pick<ArtifactInput, "sections"> & Partial<Pick<ArtifactInput, "model" | "effort">>, move: { id: string; from: string; to: string; author: string; authorId?: string; recipient?: string; /** The WorkflowVersion whose model this is. */ workflowVersion: number; written: readonly WrittenArtifact[] }): { text: string; artifact: WrittenArtifact } {
  const open = move.written.at(-1)?.round ?? 0;
  const round = model.startsRound ? open + 1 : Math.max(open, 1);
  const answered = model.answers.flatMap((id) => move.written.filter((w) => w.modelId === id && w.round === open).slice(-1));
  const header = [
    `${move.from} → ${move.to}`, `Schema: ${model.name} ${model.version}`, `Workflow version: ${move.workflowVersion}`, `Artifact: ${move.id}`, `Author: ${move.author}`, ...(input.model === undefined ? [] : [`Model: ${input.model}`, `Effort: ${input.effort}`]), `Round: ${round}`,
    ...answered.map((w) => `${w.name}: ${w.id}`),
  ];
  return {
    text: [header.join("\n"), ...model.sections.filter((s) => input.sections[s]?.trim()).map((s) => `**${s}**\n${input.sections[s].trim()}`)].join("\n\n"),
    artifact: { id: move.id, modelId: model.id, name: model.name, round, ...(move.authorId && { author: move.authorId }), ...(move.recipient && { recipient: move.recipient }) },
  };
}
