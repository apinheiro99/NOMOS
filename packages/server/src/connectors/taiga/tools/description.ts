import { z } from "zod";
import { descriptionProblem, type DescriptionContract, type DescriptionKind } from "@nomos/shared";

/** What each kind of description must have; a list of names asks for every one of them. Null: the library chose none, so any text is taken. Left out: the ones that ship with NOMOS. */
export type CardContracts = Partial<Record<DescriptionKind, Contract>>;
export type Contract = string[] | DescriptionContract | null;

const NEED = { required: "required, not None", required_allow_none: "required, write None where it does not apply", optional: "optional, may be left out" };

/** The description argument, naming the contract the caller must follow. */
export const descriptionField = (what: string, contract: Contract) => {
  if (contract === null) return z.string().describe(what);
  const { sections, fieldRules, agentInstructions }: DescriptionContract = Array.isArray(contract) ? { sections: contract } : contract;
  const names = sections.map((s) => (fieldRules && Object.hasOwn(fieldRules, s) ? `${s} (${NEED[fieldRules[s].requirement]})` : s)).join(", ");
  const guidance = agentInstructions ? `\n\nAuthor instructions, guidance only, never copy them into the description:\n${agentInstructions}` : "";
  return z.string().describe(`${what} Sections, in this order, each a bold line on its own (**Name**) followed by its text: ${names}.${fieldRules ? "" : " Write None where a section does not apply."}${guidance}`);
};

const refusal = (text: string) => ({ isError: true as const, content: [{ type: "text" as const, text }] });

/** A refusal when the description does not follow the contract of its kind, before anything is written; null when it does. */
export const badDescription = (kind: DescriptionKind, text: string, contract: Contract) => {
  const problem = contract === null ? null : descriptionProblem(kind, text, contract);
  return problem === null ? null : refusal(problem);
};

/** Taiga's bulk creation carries subjects only, so it cannot give a card the description its contract requires. */
export const bulkRefused = (kind: DescriptionKind, single: string) =>
  refusal(`Bulk creation is not available: Taiga takes subjects only, and every ${kind} needs a description that follows its contract. Create each one with ${single}.`);
