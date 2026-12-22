import type { WorkflowVersion } from "@nomos/shared";

/** What is being worked on: the newest version, unless it was already in force. A published one opens too: its first change starts a new draft. */
export const currentDraft = (versions: readonly WorkflowVersion[]): WorkflowVersion | undefined => (versions[0]?.status === "draft" || versions[0]?.status === "published" ? versions[0] : undefined);
