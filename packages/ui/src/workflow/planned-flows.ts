import { DEFAULT_TEMPLATE, type WorkflowDocument } from "@nomos/shared";

// Shown only: Epics and Issues with the statuses a project is born with in Taiga, and how work usually moves between them.
const FLOWS = {
  epic: { statuses: DEFAULT_TEMPLATE.epicStatuses, moves: [[0, 1], [1, 2], [2, 1], [1, 3], [3, 4]], at: [[0, 0], [1, 0], [1, 1], [2, 0], [3, 0]] },
  issue: { statuses: DEFAULT_TEMPLATE.issueStatuses, moves: [[0, 1], [1, 2], [2, 3], [1, 4], [4, 1], [0, 5], [0, 6]], at: [[0, 0], [1, 0], [2, 0], [3, 0], [1, 1], [0, 1], [0, -1]] },
};

export const planned = (document: WorkflowDocument, type: "epic" | "issue"): WorkflowDocument => {
  const { statuses, moves, at } = FLOWS[type];
  return {
    ...document,
    states: statuses.map(({ name, color, closed }, i) => ({ id: `${type}-${i}`, itemType: "task", name, color, x: at[i][0] * 300, y: at[i][1] * 180, initial: i === 0, terminal: closed, active: false, connectorStatus: null })),
    transitions: moves.map(([a, b]) => ({ id: `${type}-${a}-${b}`, from: `${type}-${a}`, to: `${type}-${b}`, guards: [], effects: [] })),
  };
};
