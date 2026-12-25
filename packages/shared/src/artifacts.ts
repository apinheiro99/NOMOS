import { z } from "zod";

// What an agent must write to make a move: the plan before the work, the evidence after it, the approval at the end. The model is data of the workflow;
// the text goes to the Connector, in the same write that moves the item.

const unique = (list: readonly string[]) => new Set(list.map((x) => x.trim().toLowerCase())).size === list.length;
const Name = z.string().trim().min(1, "Give it a name").max(60).regex(/^[^\n*]+$/, "A name has one line and no *");

/** What the version in force says about one section: what the author reads, and the only part of it a machine can check. */
export const FieldRule = z.object({ requirement: z.enum(["required", "required_allow_none", "optional"]), instructions: z.string().trim().min(1, "A field rule needs instructions") });
export type FieldRule = z.infer<typeof FieldRule>;

export const ArtifactModel = z.object({
  id: z.string().min(1),
  name: Name,
  /** The library template this is: its content has that one owner, and the database stores only this and the version. */
  templateId: z.string().min(1).max(100).optional(),
  version: z.string().trim().min(1, "Give it a version").max(20),
  /** The first artifact of a round of work. The others belong to the round that is open. */
  startsRound: z.boolean(),
  /** Models it answers, by id. The ones written last in the open round are named in its header. */
  answers: z.array(z.string()),
  sections: z.array(Name).min(1, "An artifact needs at least one section").refine(unique, "Two sections have the same name"),
  /** By exact section name; activation asks for one for every section. Versions saved before it have none: every section is then asked for, and None is accepted. */
  fieldRules: z.record(Name, FieldRule).optional(),
  /** Of the library template: guidance for the author, never written into the artifact. */
  agentInstructions: z.string().max(50_000).nullable().optional(),
});
export type ArtifactModel = z.infer<typeof ArtifactModel>;

export const ArtifactModels = z.array(ArtifactModel).refine((list) => unique(list.map((m) => `${m.name} ${m.version}`)) && unique(list.map((m) => m.id)), "Two artifacts have the same name and version");

/** The part only the author knows. NOMOS fills in everything else. */
export const ArtifactInput = z.object({
  model: z.string().trim().min(1).max(60).describe("The AI model you are, for example claude-opus-5-5"),
  effort: z.string().trim().min(1).max(30).describe("Your reasoning effort, for example High"),
  sections: z.record(Name, z.string()).describe("Text of each section, by its exact name. Follow the fieldRules of the model: None only where a section allows it, and an optional section may be left out. Without fieldRules, write None where there is nothing to say. Send only the sections of the model: any other is refused"),
});
export type ArtifactInput = z.infer<typeof ArtifactInput>;

/** An artifact that was written, as the next ones refer to it. */
export type WrittenArtifact = { id: string; modelId: string; name: string; round: number; /** Actor id of the authenticated author. */ author?: string };

const requirementOf = (model: ArtifactModel, section: string) => model.fieldRules?.[section]?.requirement ?? "required";

/** What was sent for a section. A name such as constructor is sent only as an own key: what every object inherits is not an answer. */
const sent = (sections: Record<string, string>, name: string) => (Object.hasOwn(sections, name) ? sections[name] : undefined);

/** Null when the text has every section the model asks for, as its rules ask, and no other. */
export function artifactProblem(model: ArtifactModel, input: ArtifactInput | null): string | null {
  const title = `${model.name} ${model.version}`;
  if (!input) return `This move needs the artifact ${title}, with model, effort and the sections: ${model.sections.map((s) => (requirementOf(model, s) === "optional" ? `${s} (optional)` : s)).join(", ")}.`;
  const text = (s: string) => sent(input.sections, s)?.trim();
  const problems: [string, string[]][] = [
    ["misses", model.sections.filter((s) => requirementOf(model, s) !== "optional" && !text(s))],
    ["has a blank optional section, leave it out", model.sections.filter((s) => requirementOf(model, s) === "optional" && sent(input.sections, s) !== undefined && !text(s))],
    ["has sections that cannot be None", model.sections.filter((s) => model.fieldRules?.[s]?.requirement === "required" && text(s)?.toLowerCase() === "none")],
    ["does not have", Object.keys(input.sections).filter((s) => !model.sections.includes(s))],
  ];
  const found = problems.find(([, sections]) => sections.length > 0);
  return found ? `The artifact ${title} ${found[0]}: ${found[1].join(", ")}.` : null;
}

/** The text that goes to the item, and how the next artifacts will refer to it. A system artifact has no model or effort: NOMOS claims none for a deterministic fact. `written` are the ones the item already has, oldest first. */
export function writeArtifact(model: ArtifactModel, input: Pick<ArtifactInput, "sections"> & Partial<Pick<ArtifactInput, "model" | "effort">>, move: { id: string; from: string; to: string; author: string; authorId?: string; /** The WorkflowVersion whose model this is. */ workflowVersion: number; written: readonly WrittenArtifact[] }): { text: string; artifact: WrittenArtifact } {
  const open = move.written.at(-1)?.round ?? 0;
  const round = model.startsRound ? open + 1 : Math.max(open, 1);
  const answered = model.answers.flatMap((id) => move.written.filter((w) => w.modelId === id && w.round === open).slice(-1));
  const header = [
    `${move.from} → ${move.to}`, `Schema: ${model.name} ${model.version}`, `Workflow version: ${move.workflowVersion}`, `Artifact: ${move.id}`, `Author: ${move.author}`, ...(input.model === undefined ? [] : [`Model: ${input.model}`, `Effort: ${input.effort}`]), `Round: ${round}`,
    ...answered.map((w) => `${w.name}: ${w.id}`),
  ];
  return {
    text: [header.join("\n"), ...model.sections.flatMap((s) => { const body = sent(input.sections, s)?.trim(); return body ? [`**${s}**\n${body}`] : []; })].join("\n\n"),
    artifact: { id: move.id, modelId: model.id, name: model.name, round, ...(move.authorId && { author: move.authorId }) },
  };
}
