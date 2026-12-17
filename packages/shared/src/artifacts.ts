import { z } from "zod";
import { TEMPLATE_CATALOG } from "./catalog.ts";

// What an agent must write to make a move: the plan before the work, the evidence after it, the approval at the end. The model is data of the workflow;
// the text goes to the Connector, in the same write that moves the item.

const unique = (list: readonly string[]) => new Set(list.map((x) => x.trim().toLowerCase())).size === list.length;
const Name = z.string().trim().min(1, "Give it a name").max(60).regex(/^[^\n*]+$/, "A name has one line and no *");

/** The sections every card is born with. A project keeps its own list in its workflow, and the template says what a new project starts with. */
export const CARD_SECTIONS = TEMPLATE_CATALOG.find((t) => t.type === "description" && t.id === "task-description" && t.version === "1.0.0")!.sections;
export const CardSections = z.array(Name).min(1, "A card needs at least one section").refine(unique, "Two card sections have the same name");

/** Canonical Markdown for card descriptions. Agents provide content; NOMOS owns the persisted section formatting. */
export function formatCardDescription(input: string): string {
  const headings = new Set(CARD_SECTIONS.map((s) => s.toLowerCase()));
  return input.split("\n").map((line) => {
    const trimmed = line.trim();
    const plain = trimmed.replace(/^\*\*(.+)\*\*$/, "$1").trim();
    const canonical = CARD_SECTIONS.find((s) => s.toLowerCase() === plain.toLowerCase());
    return canonical && headings.has(plain.toLowerCase()) ? `**${canonical}**` : line;
  }).join("\n");
}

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
  sections: z.record(Name, z.string()).describe("Text of each section, by its exact name. Write None where there is nothing to say. A section the model does not have is written after the others"),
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

/** Null when the text has what the model asks for. Sections it does not ask for are accepted. */
export function artifactProblem(model: ArtifactModel, input: ArtifactInput | null): string | null {
  const title = `${model.name} ${model.version}`;
  if (!input) return `This move needs the artifact ${title}, with model, effort and the sections: ${model.sections.join(", ")}.`;
  const missing = model.sections.filter((s) => !input.sections[s]?.trim());
  return missing.length === 0 ? null : `The artifact ${title} misses: ${missing.join(", ")}.`;
}

/** The text that goes to the item, and how the next artifacts will refer to it. A system artifact has no model or effort: NOMOS claims none for a deterministic fact. `written` are the ones the item already has, oldest first. */
export function writeArtifact(model: ArtifactModel, input: Pick<ArtifactInput, "sections"> & Partial<Pick<ArtifactInput, "model" | "effort">>, move: { id: string; from: string; to: string; author: string; authorId?: string; recipient?: string; written: readonly WrittenArtifact[] }): { text: string; artifact: WrittenArtifact } {
  const open = move.written.at(-1)?.round ?? 0;
  const round = model.startsRound ? open + 1 : Math.max(open, 1);
  const answered = model.answers.flatMap((id) => move.written.filter((w) => w.modelId === id && w.round === open).slice(-1));
  const header = [
    `${move.from} → ${move.to}`, `Schema: ${model.name} ${model.version}`, `Artifact: ${move.id}`, `Author: ${move.author}`, ...(input.model === undefined ? [] : [`Model: ${input.model}`, `Effort: ${input.effort}`]), `Round: ${round}`,
    ...answered.map((w) => `${w.name}: ${w.id}`),
  ];
  return {
    text: [header.join("\n"), ...[...model.sections, ...Object.keys(input.sections).filter((s) => !model.sections.includes(s))].filter((s) => input.sections[s].trim()).map((s) => `**${s}**\n${input.sections[s].trim()}`)].join("\n\n"),
    artifact: { id: move.id, modelId: model.id, name: model.name, round, ...(move.authorId && { author: move.authorId }), ...(move.recipient && { recipient: move.recipient }) },
  };
}
