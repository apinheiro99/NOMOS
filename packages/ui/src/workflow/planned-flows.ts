import type { ProjectTemplate, WorkflowDocument } from "@nomos/shared";

// Shown only: Epics and Issues with the statuses a project is born with in Taiga, and how work usually moves between them.
const FLOWS = {
  epic: { moves: [[0, 1], [1, 2], [2, 1], [1, 3], [3, 4]], at: [[0, 0], [1, 0], [1, 1], [2, 0], [3, 0]] },
  issue: { moves: [[0, 1], [1, 2], [2, 3], [1, 4], [4, 1], [0, 5], [0, 6]], at: [[0, 0], [1, 0], [2, 0], [3, 0], [1, 1], [0, 1], [0, -1]] },
};

// The statuses are those of the stored project template; a move or a place it has no status for is left out, or put in a row below.
export const planned = (document: WorkflowDocument, type: "epic" | "issue", template: ProjectTemplate): WorkflowDocument => {
  const statuses = template[`${type}Statuses`];
  const { moves, at } = FLOWS[type];
  return {
    ...document,
    states: statuses.map(({ name, color, closed }, i) => ({ id: `${type}-${i}`, itemType: "task", name, color, x: (at[i]?.[0] ?? i) * 300, y: (at[i]?.[1] ?? 2) * 180, initial: i === 0, terminal: closed, active: false, connectorStatus: null })),
    transitions: moves.filter(([a, b]) => a < statuses.length && b < statuses.length).map(([a, b]) => ({ id: `${type}-${a}-${b}`, from: `${type}-${a}`, to: `${type}-${b}`, guards: [], effects: [] })),
  };
};
