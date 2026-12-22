import { DEFAULT_ACTOR, findPill, isAssign, pillParams } from "./pills.ts";
import type { ActorDirectory, ConnectorStatus } from "./project.ts";
import { GovernedItem, type WorkflowDocument } from "./workflow.ts";

export type Target = { type: "state" | "transition"; id: string };
export type Problem = { severity: "error" | "warning"; code: string; message: string; target: Target | null };

export type ValidationContext = {
  capabilities: readonly string[];
  /** Ids of the Task statuses that exist in the Connector. */
  statuses: readonly string[];
  /** Ids of the Story statuses. */
  storyStatuses?: readonly string[];
  /** Ids of the actors of the project. */
  actors: readonly string[];
};

/** The one builder of what a document is checked against. */
export const validationContext = (capabilities: readonly string[], statuses: readonly ConnectorStatus[], storyStatuses: readonly ConnectorStatus[], directory: ActorDirectory): ValidationContext =>
  ({ capabilities, statuses: statuses.map((s) => s.id), storyStatuses: storyStatuses.map((s) => s.id), actors: directory.actors.map((a) => a.id) });

/** Pure validation of a workflow document. The UI uses it to warn, the server to decide. Errors block activation. */
export function validateWorkflow(doc: WorkflowDocument, context: ValidationContext): Problem[] {
  const problems: Problem[] = [];
  const report = (severity: Problem["severity"], code: string, message: string, target: Target | null = null) => problems.push({ severity, code, message, target });
  const states = new Map(doc.states.map((s) => [s.id, s]));
  const name = (id: string) => states.get(id)?.name ?? "a missing State";

  // Tasks and Stories are two lists of States in one document: each is checked on its own.
  for (const type of GovernedItem.options) {
    const of = doc.states.filter((s) => s.itemType === type);
    if (type === "story" && of.length === 0) continue;
    const initial = of.filter((s) => s.initial);
    const what = type === "story" ? "Story State" : "State";
    if (initial.length === 0) report("error", "initial-missing", `Choose the initial ${what}.`);
    for (const s of initial.slice(1)) report("error", "initial-duplicate", `Only one ${what} can be initial: ${initial[0].name} already is.`, { type: "state", id: s.id });

    const names = new Set<string>();
    const statuses = new Set<string>();
    const known = type === "story" ? context.storyStatuses ?? [] : context.statuses;
    for (const s of of) {
      const target: Target = { type: "state", id: s.id };
      const key = s.name.trim().toLowerCase();
      if (names.has(key)) report("error", "state-name-duplicate", `There is more than one ${what} called ${s.name}.`, target);
      names.add(key);
      if (s.connectorStatus === null) continue;
      if (!known.includes(s.connectorStatus)) report("error", "mapping-missing", `${s.name} points to a Connector status that no longer exists.`, target);
      else if (statuses.has(s.connectorStatus)) report("error", "mapping-duplicate", `${s.name} shares its Connector status with another ${what}.`, target);
      statuses.add(s.connectorStatus);
    }
    if (initial.length === 1) {
      const reached = reachableFrom(doc, initial[0].id);
      for (const s of of) {
        if (!reached.has(s.id)) report("warning", "state-unreachable", `${s.name} cannot be reached from ${initial[0].name}.`, { type: "state", id: s.id });
      }
    }
  }

  for (const a of doc.artifacts) {
    if (!a.fieldRules) continue;
    const missing = a.sections.filter((s) => !Object.hasOwn(a.fieldRules!, s)), extra = Object.keys(a.fieldRules).filter((s) => !a.sections.includes(s));
    if (missing.length + extra.length > 0) report("error", "artifact-rules", `The field rules of ${a.name} ${a.version} do not match its sections: ${[...missing.map((s) => `${s} has no rule`), ...extra.map((s) => `${s} is not a section`)].join(", ")}.`);
  }

  const pairs = new Set<string>();
  for (const t of doc.transitions) {
    const target: Target = { type: "transition", id: t.id };
    const label = `${name(t.from)} → ${name(t.to)}`;
    if (!states.has(t.from) || !states.has(t.to)) report("error", "transition-dangling", `${label} points to a State that does not exist.`, target);
    else if (states.get(t.from)!.itemType !== states.get(t.to)!.itemType) report("error", "transition-mixed", `${label} joins a Task State and a Story State.`, target);
    const pair = JSON.stringify([t.from, t.to]);
    if (pairs.has(pair)) report("error", "transition-duplicate", `${label} exists more than once.`, target);
    pairs.add(pair);
    if (t.effects.filter((u) => isAssign(u.pill)).length > 1) report("error", "assign-duplicate", `${label} assigns more than once. Keep one Assign To.`, target);
    for (const [kind, uses] of [["guard", t.guards], ["effect", t.effects]] as const) {
      for (const use of uses) {
        const pill = findPill(use.pill, use.version);
        if (!pill || pill.kind !== kind) {
          report("error", "pill-unknown", `${label} uses an unknown ${kind}: ${use.pill} v${use.version}.`, target);
          continue;
        }
        if (!pillParams(pill).safeParse(use.params).success) report("error", "pill-params", `Fill in ${pill.name} on ${label}.`, target);
        else if (pill.params.some((p) => p.kind === "actor" && use.params[p.name] !== undefined && use.params[p.name] !== DEFAULT_ACTOR && !context.actors.includes(use.params[p.name]))) {
          report("error", "actor-unknown", `${pill.name} on ${label} points to an actor that left the project.`, target);
        }
        else if (pill.params.some((p) => p.kind === "artifact" && !doc.artifacts.some((a) => a.id === use.params[p.name]))) {
          report("error", "artifact-unknown", `${pill.name} on ${label} points to an artifact that does not exist.`, target);
        }
        if (pill.id === "tasks-closed" && states.get(t.from)?.itemType !== "story") report("error", "pill-item", `${pill.name} on ${label} belongs to Stories.`, target);
        if (!context.capabilities.includes(pill.requires)) report("error", "capability-missing", `The Connector cannot run ${pill.name} (${pill.requires}).`, target);
      }
    }
  }

  if (doc.states.length > 0 && !doc.states.some((s) => s.terminal)) report("warning", "terminal-missing", "No State is final, so work never finishes.");
  for (const s of doc.states) {
    if (!s.terminal && !doc.transitions.some((t) => t.from === s.id)) report("warning", "state-dead-end", `Nothing leaves ${s.name}, and it is not final.`, { type: "state", id: s.id });
  }
  return problems;
}

function reachableFrom(doc: WorkflowDocument, start: string): Set<string> {
  const reached = new Set([start]);
  // A Set visits items added while it is being iterated, so this walks the whole graph.
  for (const id of reached) for (const t of doc.transitions) if (t.from === id) reached.add(t.to);
  return reached;
}

export const hasErrors = (problems: readonly Problem[]): boolean => problems.some((p) => p.severity === "error");
