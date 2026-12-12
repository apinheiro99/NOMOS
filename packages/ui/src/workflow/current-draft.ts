import type { WorkflowVersion } from "@nomos/shared";

/** The draft being worked on: the newest version, if it is a draft. Older drafts were left behind and can be restored. */
export const currentDraft = (versions: readonly WorkflowVersion[]): WorkflowVersion | undefined => (versions[0]?.status === "draft" ? versions[0] : undefined);
