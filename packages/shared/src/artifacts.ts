import { z } from "zod";

// What an agent must write to make a move: the plan before the work, the evidence after it, the approval at the end. The model is data of the workflow;
// the text goes to the Connector, in the same write that moves the item.

const unique = (list: readonly string[]) => new Set(list.map((x) => x.trim().toLowerCase())).size === list.length;
const Name = z.string().trim().min(1, "Give it a name").max(60).regex(/^[^\n*]+$/, "A name has one line and no *");

export const ArtifactModel = z.object({
  id: z.string().min(1),
  name: Name,
  version: z.string().trim().min(1, "Give it a version").max(20),
  /** The first artifact of a round of work. The others belong to the round that is open. */
  startsRound: z.boolean(),
  /** Models it answers, by id. The ones written last in the open round are named in its header. */
  answers: z.array(z.string()),
  sections: z.array(Name).min(1, "An artifact needs at least one section").refine(unique, "Two sections have the same name"),
});
export type ArtifactModel = z.infer<typeof ArtifactModel>;

export const ArtifactModels = z.array(ArtifactModel).refine((list) => unique(list.map((m) => m.name)) && unique(list.map((m) => m.id)), "Two artifacts have the same name");

/** The part only the author knows. NOMOS fills in everything else. */
export const ArtifactInput = z.object({
  model: z.string().trim().min(1).max(60).describe("The AI model you are, for example claude-opus-5-5"),
  effort: z.string().trim().min(1).max(30).describe("Your reasoning effort, for example High"),
  sections: z.record(z.string(), z.string()).describe("Text of each section, by its exact name. Write None where there is nothing to say"),
});
export type ArtifactInput = z.infer<typeof ArtifactInput>;

/** An artifact that was written, as the next ones refer to it. */
export type WrittenArtifact = { id: string; modelId: string; name: string; round: number };

/** Null when the text has exactly what the model asks for. */
export function artifactProblem(model: ArtifactModel, input: ArtifactInput | null): string | null {
  const title = `${model.name} ${model.version}`;
  if (!input) return `This move needs the artifact ${title}, with model, effort and the sections: ${model.sections.join(", ")}.`;
  const missing = model.sections.filter((s) => !input.sections[s]?.trim());
  const extra = Object.keys(input.sections).filter((s) => !model.sections.includes(s));
  const said = [missing.length > 0 && `misses: ${missing.join(", ")}`, extra.length > 0 && `does not have: ${extra.join(", ")}`].filter(Boolean);
  return said.length === 0 ? null : `The artifact ${title} ${said.join(". It ")}.`;
}

/** The text that goes to the item, and how the next artifacts will refer to it. `written` are the ones the item already has, oldest first. */
export function writeArtifact(model: ArtifactModel, input: ArtifactInput, move: { id: string; from: string; to: string; author: string; written: readonly WrittenArtifact[] }): { text: string; artifact: WrittenArtifact } {
  const open = move.written.at(-1)?.round ?? 0;
  const round = model.startsRound ? open + 1 : Math.max(open, 1);
  const answered = model.answers.flatMap((id) => move.written.filter((w) => w.modelId === id && w.round === open).slice(-1));
  const header = [
    `${move.from} → ${move.to}`, `Schema: ${model.name} ${model.version}`, `Artifact: ${move.id}`, `Author: ${move.author}`, `Model: ${input.model}`, `Effort: ${input.effort}`, `Round: ${round}`,
    ...answered.map((w) => `${w.name}: ${w.id}`),
  ];
  return {
    text: [header.join("\n"), ...model.sections.map((s) => `**${s}**\n${input.sections[s].trim()}`)].join("\n\n"),
    artifact: { id: move.id, modelId: model.id, name: model.name, round },
  };
}
