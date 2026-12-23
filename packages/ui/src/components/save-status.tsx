import type { SaveStatus } from "../workflow/draft-saver.ts";

const PROBLEM: Partial<Record<SaveStatus, string>> = { offline: "Offline: your work is kept here and will be saved", conflict: "Conflict" };

/** A change that saves itself and could not. While it saves, the pill of the header says so. */
export const SaveProblem = ({ status }: { status: SaveStatus }) => PROBLEM[status] ? <span role="status" aria-label="Save problem" className="muted">{PROBLEM[status]}</span> : null;
