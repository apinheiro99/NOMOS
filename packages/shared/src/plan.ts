import type { ActivationPlan } from "./activation.ts";
import { diffWorkflows } from "./changes.ts";
import type { ConnectorStatus } from "./project.ts";
import { STATE_COLOR, emptyWorkflow, type WorkflowDocument, type WorkflowState, type WorkflowVersion } from "./workflow.ts";

/** What activating `version` will do, given the version in force and the statuses the Connector has now. */
export function planActivation(version: WorkflowVersion, active: WorkflowVersion | undefined, statuses: readonly ConnectorStatus[], storyStatuses: readonly ConnectorStatus[] = []): ActivationPlan {
  return {
    version: version.number,
    revision: version.revision,
    replaces: active?.number ?? null,
    changes: diffWorkflows(active?.document ?? emptyWorkflow(), version.document),
    connectorWrites: version.document.states.flatMap((s) => {
      if (s.connectorStatus === null) return [`Create status "${s.name}"`];
      const name = (s.itemType === "story" ? storyStatuses : statuses).find((x) => x.id === s.connectorStatus)?.name;
      return name === s.name ? [] : [`Rename status "${name}" to "${s.name}"`];
    }),
  };
}

/** The first draft of a project: one State per imported status, side by side, or nothing. */
export function firstWorkflow(start: "import" | "blank", statuses: readonly ConnectorStatus[], newId: () => string): WorkflowDocument {
  const states = start === "blank" ? [] : statuses.map((s, i): WorkflowState => ({
    id: newId(), itemType: "task", name: s.name, color: STATE_COLOR, initial: i === 0, terminal: s.closed, active: false, connectorStatus: s.id, x: 40 + i * 240, y: 160,
  }));
  return { ...emptyWorkflow(), states };
}
