import type { Change } from "./activation.ts";
import { findPill } from "./pills.ts";
import type { PillUse, WorkflowDocument, WorkflowState } from "./workflow.ts";

const pillNames = (uses: readonly PillUse[]) => uses.map((u) => {
  const params = Object.values(u.params).join(", ");
  return `${findPill(u.pill, u.version)?.name ?? u.pill}${params ? ` (${params})` : ""}`;
});
const role = (s: WorkflowState) => [s.initial && "initial", s.terminal && "final", s.active && "active"].filter(Boolean).join(", ") || "regular";
const listed = (items: readonly string[]) => items.join(", ") || "none";

/** What changes, in words, from one workflow to another. Positions on the canvas are not a change of behavior. */
export function diffWorkflows(before: WorkflowDocument, after: WorkflowDocument): Change[] {
  const changes: Change[] = [];
  const flow = (doc: WorkflowDocument, id: string) => doc.states.find((s) => s.id === id)?.itemType;
  const label = (doc: WorkflowDocument, from: string, to: string) => {
    const name = (id: string) => doc.states.find((s) => s.id === id)?.name ?? "?";
    return `${name(from)} → ${name(to)}`;
  };
  const add = (kind: Change["kind"], subject: string, details: readonly (string | false)[], itemType?: string) => {
    const detail = details.filter(Boolean).join("; ");
    if (kind !== "changed" || detail) changes.push({ kind, subject, detail, ...(itemType && { itemType }) });
  };

  for (const s of after.states) {
    const old = before.states.find((x) => x.id === s.id);
    if (!old) add("added", s.name, [`State, ${role(s)}`], s.itemType);
    else add("changed", old.name, [old.name !== s.name && `renamed to ${s.name}`, role(old) !== role(s) && `${role(old)} → ${role(s)}`, old.connectorStatus !== s.connectorStatus && "Connector status changed", old.color !== s.color && `color changed: ${old.color} → ${s.color}`], s.itemType);
  }
  for (const s of before.states) if (!after.states.some((x) => x.id === s.id)) add("removed", s.name, ["State"], s.itemType);

  for (const t of after.transitions) {
    const old = before.transitions.find((x) => x.from === t.from && x.to === t.to);
    const [guards, effects] = [listed(pillNames(t.guards)), listed(pillNames(t.effects))];
    if (!old) add("added", label(after, t.from, t.to), [`Transition. Guards: ${guards}. Effects: ${effects}`], flow(after, t.from));
    else {
      const [oldGuards, oldEffects] = [listed(pillNames(old.guards)), listed(pillNames(old.effects))];
      add("changed", label(after, t.from, t.to), [oldGuards !== guards && `Guards: ${oldGuards} → ${guards}`, oldEffects !== effects && `Effects: ${oldEffects} → ${effects}`], flow(after, t.from));
    }
  }
  for (const t of before.transitions) if (!after.transitions.some((x) => x.from === t.from && x.to === t.to)) add("removed", label(before, t.from, t.to), ["Transition"], flow(before, t.from));

  for (const a of after.artifacts) {
    const old = before.artifacts.find((x) => x.id === a.id);
    if (!old) add("added", a.name, [`Artifact ${a.version}`]);
    else add("changed", old.name, [JSON.stringify(old) !== JSON.stringify(a) && `Artifact ${old.version} → ${a.version}`]);
  }
  for (const a of before.artifacts) if (!after.artifacts.some((x) => x.id === a.id)) add("removed", a.name, ["Artifact"]);

  const limit = (doc: WorkflowDocument) => doc.settings.maxActiveTasks ?? "unlimited";
  add("changed", "Settings", [
    limit(before) !== limit(after) && `active tasks: ${limit(before)} → ${limit(after)}`,
    before.settings.taskSelection !== after.settings.taskSelection && `selection: ${before.settings.taskSelection} → ${after.settings.taskSelection}`,
  ]);
  return changes;
}
