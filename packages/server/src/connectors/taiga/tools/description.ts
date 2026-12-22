import { z } from "zod";
import { descriptionProblem, type DescriptionKind } from "@nomos/shared";

/** The sections each kind of description must have. Null: the library chose none, so any text is taken. Left out: the ones that ship with NOMOS. */
export type CardContracts = Partial<Record<DescriptionKind, string[] | null>>;

/** The description argument, naming the contract the caller must follow. */
export const descriptionField = (what: string, sections: string[] | null) =>
  z.string().describe(sections === null ? what : `${what} Required sections, in this order, each a bold line on its own (**Name**) followed by its text: ${sections.join(", ")}. Write None where a section does not apply.`);

const refusal = (text: string) => ({ isError: true as const, content: [{ type: "text" as const, text }] });

/** A refusal when the description does not follow the contract of its kind, before anything is written; null when it does. */
export const badDescription = (kind: DescriptionKind, text: string, sections: string[] | null) => {
  const problem = sections === null ? null : descriptionProblem(kind, text, sections);
  return problem === null ? null : refusal(problem);
};

/** Taiga's bulk creation carries subjects only, so it cannot give a card the description its contract requires. */
export const bulkRefused = (kind: DescriptionKind, single: string) =>
  refusal(`Bulk creation is not available: Taiga takes subjects only, and every ${kind} needs a description that follows its contract. Create each one with ${single}.`);
