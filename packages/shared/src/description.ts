import { TEMPLATE_CATALOG } from "./catalog.ts";

// The contract of a card description, one per kind, taken from the canonical files in templates/. A description is accepted as written or refused:
// nothing is repaired, so what reaches the Connector is exactly what the author meant.

export type DescriptionKind = "task" | "story";
const CONTRACT = { task: ["task-description", "1.0.0"], story: ["story-description", "1.0.0"] } as const;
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
    else if (fence === null && HEADING.test(line.trim())) { found.push({ name: line.trim().slice(2, -2), body: [] }); continue; }
    (found.at(-1)?.body ?? before).push(line);
  }
  return { before, found };
}

/** Null when the description follows the contract of its kind, otherwise what is wrong with it. */
export function descriptionProblem(kind: DescriptionKind, text: string): string | null {
  const expected = descriptionContract(kind);
  const where = `The ${kind} description must have these bold sections, once each and in this order: ${expected.join(", ")}.`;
  if (!text.trim()) return `A description is required. ${where}`;
  const { before, found } = sectionsOf(text);
  const names = found.map((s) => s.name);
  const issues = [
    before.some((l) => l.trim()) && "text before the first section",
    ...names.filter((n, i) => names.indexOf(n) !== i).map((n) => `twice: ${n}`),
    ...names.filter((n) => !expected.includes(n)).map((n) => `not in the contract: ${n}`),
    ...expected.filter((n) => !names.includes(n)).map((n) => `missing: ${n}`),
    ...found.filter((s) => expected.includes(s.name) && !s.body.some((l) => l.trim())).map((s) => `empty: ${s.name}`),
  ].filter(Boolean) as string[];
  if (issues.length === 0 && names.join("\n") !== expected.join("\n")) issues.push("sections are out of order");
  return issues.length === 0 ? null : `${where} Found: ${issues.join("; ")}.`;
}
