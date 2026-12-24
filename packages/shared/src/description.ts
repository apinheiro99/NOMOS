import { TEMPLATE_CATALOG } from "./catalog.ts";
import type { FieldRule } from "./artifacts.ts";
import { ExecutionType } from "./project.ts";

// The contract of a card description, one per kind, taken from the canonical files in templates/. A description is accepted as written or refused:
// nothing is repaired, so what reaches the Connector is exactly what the author meant.

export type DescriptionKind = "task" | "story";
/** What the chosen template version asks of a description. Without rules every section is asked for and None is accepted. */
export type DescriptionContract = { sections: string[]; fieldRules?: Readonly<Record<string, FieldRule>>; agentInstructions?: string | null };
const CONTRACT = { task: ["task-description", "1.1.0"], story: ["story-description", "1.0.0"] } as const;
const HEADING = /^\*\*[^*]+\*\*$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/** The ordered section names a description of this kind must have. */
export function descriptionContract(kind: DescriptionKind): string[] {
  const [id, version] = CONTRACT[kind];
  return TEMPLATE_CATALOG.find((t) => t.type === "description" && t.id === id && t.version === version)!.sections;
}

/** The bold standalone lines outside fenced code, with the text after each. A fence that is never closed runs to the end. */
function sectionsOf(text: string) {
  const found: { name: string; body: string[] }[] = [];
  const before: string[] = [];
  let fence: string | null = null;
  for (const line of text.replaceAll("\r\n", "\n").split("\n")) {
    const mark = FENCE.exec(line)?.[1];
    if (fence === null && mark) fence = mark;
    else if (fence !== null && mark && mark[0] === fence[0] && mark.length >= fence.length && line.trim() === mark) fence = null;
    else if (fence === null && HEADING.test(line.trim())) { found.push({ name: line.trim().slice(2, -2).trim(), body: [] }); continue; }
    (found.at(-1)?.body ?? before).push(line);
  }
  return { before, found };
}

/** The sections a template text asks for, with what is written under each. */
export const templateSections = (text: string) => sectionsOf(text).found.filter((s) => s.name).map((s) => ({ name: s.name, body: s.body.join("\n").trim() }));

export const EXECUTION_TYPE = "Execution Type";

/** The one Execution Type a Task description declares, or null when it declares none or anything but exactly one valid value. */
export function executionTypeOf(text: string): ExecutionType | null {
  const body = sectionsOf(text).found.find((s) => s.name === EXECUTION_TYPE)?.body.map((l) => l.trim()).filter(Boolean) ?? [];
  const parsed = body.length === 1 ? ExecutionType.safeParse(body[0]) : null;
  return parsed?.success ? parsed.data : null;
}

/** Null when the description follows the contract of its kind, otherwise what is wrong with it. */
export function descriptionProblem(kind: DescriptionKind, text: string, contract: string[] | DescriptionContract = descriptionContract(kind)): string | null {
  const { sections: expected, fieldRules }: DescriptionContract = Array.isArray(contract) ? { sections: contract } : contract;
  const requirement = (name: string) => fieldRules?.[name]?.requirement ?? "required_allow_none";
  const asked = expected.map((n) => (requirement(n) === "optional" ? `${n} (optional)` : n)).join(", ");
  const where = `The ${kind} description must have these bold sections, once each and in this order: ${asked}.`;
  if (!text.trim() && expected.some((n) => requirement(n) !== "optional")) return `A description is required. ${where}`;
  const { before, found } = sectionsOf(text);
  const names = found.map((s) => s.name);
  const written = (s: (typeof found)[number]) => s.body.join("\n").trim();
  const issues = [
    before.some((l) => l.trim()) && "text before the first section",
    ...names.filter((n, i) => names.indexOf(n) !== i).map((n) => `twice: ${n}`),
    ...names.filter((n) => !expected.includes(n)).map((n) => `not in the contract: ${n}`),
    ...expected.filter((n) => requirement(n) !== "optional" && !names.includes(n)).map((n) => `missing: ${n}`),
    ...found.filter((s) => expected.includes(s.name) && !written(s)).map((s) => `empty: ${s.name}`),
    ...found.filter((s) => expected.includes(s.name) && requirement(s.name) === "required" && written(s).toLowerCase() === "none").map((s) => `cannot be None: ${s.name}`),
    kind === "task" && names.includes(EXECUTION_TYPE) && executionTypeOf(text) === null && `${EXECUTION_TYPE} must be exactly one of ${ExecutionType.options.join(", ")}`,
  ].filter(Boolean) as string[];
  if (issues.length === 0 && names.join("\n") !== expected.filter((n) => names.includes(n)).join("\n")) issues.push("sections are out of order");
  return issues.length === 0 ? null : `${where} Found: ${issues.join("; ")}.`;
}
