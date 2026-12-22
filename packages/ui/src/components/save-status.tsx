import type { SaveStatus } from "../workflow/draft-saver.ts";

const STATUS: Record<SaveStatus, string> = { saved: "Saved", saving: "Saving…", offline: "Offline: your work is kept here and will be saved", conflict: "Conflict" };

/** What became of a change that saves itself. */
export const SaveState = ({ status }: { status: SaveStatus }) => <span role="status" aria-label="Save status" className="muted">{STATUS[status]}</span>;
