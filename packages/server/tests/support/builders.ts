import { DEFAULT_WORKFLOW, type ArtifactInput } from "@nomos/shared";

/** What an agent writes for a model of the template: every section it asks for. */
export const fill = (id: string, without: string[] = []): ArtifactInput => ({ model: "claude-test", effort: "High", sections: Object.fromEntries(DEFAULT_WORKFLOW.artifacts.find((a) => a.id === id)!.sections.filter((s) => !without.includes(s)).map((s) => [s, `text of ${s}`])) });

export const TASK_SECTIONS = ["Execution Type", "Purpose", "Context", "What to do", "Deliverables", "Acceptance / Evidence", "TDD Strategy", "Do not", "Dependencies", "Documentation", "Execution Notes"];

/** A card description with every section in order. `purpose` is the text of the first section after Execution Type, which a Story does not have. */
export const cardText = (purpose = "Text.", sections: readonly string[] = TASK_SECTIONS, type = "Implementation") =>
  sections.map((s) => `**${s}**\n${s === "Execution Type" ? type : s === sections.find((x) => x !== "Execution Type") ? purpose : "Text."}`).join("\n\n");
