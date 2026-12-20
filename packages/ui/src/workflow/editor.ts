import { STATE_COLOR, ArtifactModels, CardSections, findPill, type ArtifactModel, type PillUse, type WorkflowDocument, type WorkflowSettings, type WorkflowState } from "@nomos/shared";

// The editor's brain: pure functions over the workflow document. No React, no canvas library.

export type Edit =
  | { type: "set-assign"; transitionId: string; use: PillUse | null }
  | { type: "add-state"; id: string; x: number; y: number; itemType?: "task" | "story" }
  | { type: "update-state"; id: string; patch: Partial<Pick<WorkflowState, "name" | "color" | "initial" | "terminal" | "active" | "connectorStatus">> }
  | { type: "update-card-sections"; sections: string[] }
  | { type: "move-states"; moves: readonly { id: string; x: number; y: number }[] }
  | { type: "remove-state"; id: string }
  | { type: "connect"; id: string; from: string; to: string }
  | { type: "remove-transition"; id: string }
  | { type: "add-pill"; transitionId: string; kind: "guard" | "effect"; use: PillUse }
  | { type: "update-pill"; transitionId: string; id: string; params: Record<string, string> }
  | { type: "remove-pill"; transitionId: string; id: string }
  | { type: "update-settings"; patch: Partial<WorkflowSettings> }
  | { type: "add-artifact"; id: string }
  | { type: "update-artifact"; id: string; patch: Partial<Omit<ArtifactModel, "id">> }
  | { type: "remove-artifact"; id: string };

const LIST = { guard: "guards", effect: "effects" } as const;

function freeName(states: readonly WorkflowState[]): string {
  const taken = new Set(states.map((s) => s.name.toLowerCase()));
  let n = 1;
  while (taken.has(`state ${n}`)) n += 1;
  return `State ${n}`;
}

/** Replaces the items `match` selects. Returns the same array when nothing really changed. */
function patchItems<T extends object>(items: T[], match: (item: T) => boolean, patch: (item: T) => Partial<T>): T[] {
  let changed = false;
  const next = items.map((item) => {
    if (!match(item)) return item;
    const values = patch(item);
    if ((Object.keys(values) as (keyof T)[]).every((k) => Object.is(item[k], values[k]))) return item;
    changed = true;
    return { ...item, ...values };
  });
  return changed ? next : items;
}

const withStates = (doc: WorkflowDocument, states: WorkflowState[]) => (states === doc.states ? doc : { ...doc, states });
const withTransitions = (doc: WorkflowDocument, transitions: WorkflowDocument["transitions"]) => (transitions === doc.transitions ? doc : { ...doc, transitions });

/** Where an artifact model is used: the Transitions that require it and the artifacts that answer it. Empty means it can be deleted. */
export function artifactReferences(doc: WorkflowDocument, id: string): string[] {
  const label = (stateId: string) => doc.states.find((s) => s.id === stateId)?.name ?? "?";
  const transitions = doc.transitions.filter((t) => [...t.guards, ...t.effects].some((u) => findPill(u.pill, u.version)?.params.some((p) => p.kind === "artifact" && u.params[p.name] === id)));
  return [
    ...transitions.map((t) => `Required by the Transition ${label(t.from)} → ${label(t.to)}`),
    ...doc.artifacts.filter((a) => a.id !== id && a.answers.includes(id)).map((a) => `Answered by the artifact ${a.name}`),
  ];
}

/** The document with a new artifact list, or the same document when the list would not be valid: the draft never holds what the server refuses. */
const withArtifacts = (doc: WorkflowDocument, artifacts: ArtifactModel[]) => (artifacts === doc.artifacts || !ArtifactModels.safeParse(artifacts).success ? doc : { ...doc, artifacts });

/** The patch with field rules that name exactly the sections: the editor cannot edit them yet, and activation refuses a mismatch. */
function followSections(next: ArtifactModel, patch: Partial<ArtifactModel>): Partial<ArtifactModel> {
  const rules = next.fieldRules;
  if (!rules || !patch.sections) return patch;
  return { ...patch, fieldRules: Object.fromEntries(next.sections.map((s) => [s, rules[s] ?? { requirement: "required" as const, instructions: `Write ${s}.` }])) };
}

/** Applies one edit. An edit that changes nothing returns the very same document, so it never becomes an undo step. */
export function applyEdit(doc: WorkflowDocument, edit: Edit): WorkflowDocument {
  switch (edit.type) {
    case "set-assign":
      return { ...doc, transitions: doc.transitions.map((t) => (t.id !== edit.transitionId ? t : { ...t, effects: [...t.effects.filter((u) => !u.pill.startsWith("assign-")), ...(edit.use ? [edit.use] : [])] })) };
    case "add-state":
      return { ...doc, states: [...doc.states, { id: edit.id, itemType: edit.itemType ?? "task", name: freeName(doc.states), color: STATE_COLOR, initial: doc.states.length === 0, terminal: false, active: false, connectorStatus: null, x: edit.x, y: edit.y }] };
    case "update-card-sections": {
      // Like the artifacts: the draft never holds what the server refuses.
      const parsed = CardSections.safeParse(edit.sections);
      return !parsed.success || JSON.stringify(parsed.data) === JSON.stringify(doc.cardSections) ? doc : { ...doc, cardSections: parsed.data };
    }
    case "update-state": {
      // There is one initial State: choosing a new one releases the previous.
      const states = edit.patch.initial ? patchItems(doc.states, (s) => s.id !== edit.id, () => ({ initial: false })) : doc.states;
      return withStates(doc, patchItems<WorkflowState>(states, (s) => s.id === edit.id, () => edit.patch));
    }
    case "move-states": {
      const moves = new Map(edit.moves.map((m) => [m.id, m]));
      return withStates(doc, patchItems(doc.states, (s) => moves.has(s.id), (s) => ({ x: moves.get(s.id)!.x, y: moves.get(s.id)!.y })));
    }
    case "remove-state":
      if (!doc.states.some((s) => s.id === edit.id)) return doc;
      return { ...doc, states: doc.states.filter((s) => s.id !== edit.id), transitions: doc.transitions.filter((t) => !touches(t, edit.id)) };
    case "connect":
      if (edit.from === edit.to || doc.transitions.some((t) => t.from === edit.from && t.to === edit.to)) return doc;
      return { ...doc, transitions: [...doc.transitions, { id: edit.id, from: edit.from, to: edit.to, guards: [], effects: [] }] };
    case "remove-transition":
      return doc.transitions.some((t) => t.id === edit.id) ? { ...doc, transitions: doc.transitions.filter((t) => t.id !== edit.id) } : doc;
    case "add-pill": {
      const list = LIST[edit.kind];
      // The same pill twice on one Transition has no meaning.
      return withTransitions(doc, patchItems(doc.transitions, (t) => t.id === edit.transitionId && !t[list].some((u) => u.pill === edit.use.pill), (t) => ({ [list]: [...t[list], edit.use] })));
    }
    case "update-pill": {
      const patch = (uses: PillUse[]) => uses.map((u) => (u.id === edit.id ? { ...u, params: edit.params } : u));
      return withTransitions(doc, patchItems(doc.transitions, (t) => t.id === edit.transitionId, (t) => ({ guards: patch(t.guards), effects: patch(t.effects) })));
    }
    case "remove-pill": {
      const keep = (uses: PillUse[]) => uses.filter((u) => u.id !== edit.id);
      return withTransitions(doc, patchItems(doc.transitions, (t) => t.id === edit.transitionId, (t) => ({ guards: keep(t.guards), effects: keep(t.effects) })));
    }
    case "add-artifact": {
      const taken = new Set(doc.artifacts.map((a) => a.name.toLowerCase()));
      let n = 1;
      while (taken.has(`artifact ${n}`)) n += 1;
      return doc.artifacts.some((a) => a.id === edit.id) ? doc : withArtifacts(doc, [...doc.artifacts, { id: edit.id, name: `Artifact ${n}`, version: "1.0.0", startsRound: false, answers: [], sections: ["Summary"] }]);
    }
    case "update-artifact":
      return withArtifacts(doc, patchItems<ArtifactModel>(doc.artifacts, (a) => a.id === edit.id, (a) => followSections({ ...a, ...edit.patch }, edit.patch)));
    case "remove-artifact":
      // An artifact in use is never removed behind its users' back.
      return !doc.artifacts.some((a) => a.id === edit.id) || artifactReferences(doc, edit.id).length > 0 ? doc : { ...doc, artifacts: doc.artifacts.filter((a) => a.id !== edit.id) };
    case "update-settings": {
      const [settings] = patchItems([doc.settings], () => true, () => edit.patch);
      return settings === doc.settings ? doc : { ...doc, settings };
    }
  }
}

export const touches = (t: { from: string; to: string }, stateId: string): boolean => t.from === stateId || t.to === stateId;

export type History = { past: WorkflowDocument[]; present: WorkflowDocument; future: WorkflowDocument[] };
export type HistoryAction = Edit | { type: "undo" } | { type: "redo" };

const LIMIT = 200;

export const startHistory = (present: WorkflowDocument): History => ({ past: [], present, future: [] });

export function editorReducer(history: History, action: HistoryAction): History {
  const { past, present, future } = history;
  if (action.type === "undo") return past.length === 0 ? history : { past: past.slice(0, -1), present: past[past.length - 1], future: [present, ...future] };
  if (action.type === "redo") return future.length === 0 ? history : { past: [...past, present], present: future[0], future: future.slice(1) };
  const next = applyEdit(present, action);
  return next === present ? history : { past: [...past, present].slice(-LIMIT), present: next, future: [] };
}

/** A place for a State created without pointing at the canvas: right of everything else. */
export function freeSpot(doc: WorkflowDocument): { x: number; y: number } {
  if (doc.states.length === 0) return { x: 40, y: 160 };
  const last = doc.states.reduce((a, b) => (b.x > a.x ? b : a));
  return { x: last.x + 240, y: last.y };
}
