import type { WorkflowDocument, WorkflowVersion } from "@nomos/shared";
import { ApiError, isConflict, type NomosApi } from "../api/nomos-api.ts";

export type SaveStatus = "saved" | "saving" | "offline" | "conflict";

type Options = {
  api: Pick<NomosApi["workflows"], "saveDraft" | "createDraft">;
  projectId: string;
  version: WorkflowVersion;
  onChange: (status: SaveStatus, version: WorkflowVersion) => void;
  delayMs?: number;
  retryMs?: number;
};

/**
 * Saves the latest document, one request at a time, a moment after the last change. It never drops work: what could not be saved stays
 * pending, and a conflict waits for a person to choose. Editing a version that is no longer a draft starts a new draft.
 */
export class DraftSaver {
  #options: Required<Options>;
  #version: WorkflowVersion;
  #pending: WorkflowDocument | null = null;
  #running: Promise<void> | null = null;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #status: SaveStatus = "saved";

  constructor(options: Options) {
    this.#options = { delayMs: 600, retryMs: 5000, ...options };
    this.#version = options.version;
  }

  push(document: WorkflowDocument): void {
    if (document === (this.#pending ?? this.#version.document)) return;
    this.#pending = document;
    if (this.#status === "conflict") return;
    this.#report("saving");
    this.#schedule(this.#options.delayMs);
  }

  /** Saves now. Resolves when there is nothing left to try, saved or not. */
  flush(): Promise<void> {
    clearTimeout(this.#timer);
    this.#running ??= this.#run().finally(() => { this.#running = null; });
    return this.#running;
  }

  /** Way out of a conflict that keeps both works: the other person's draft stays, this one becomes a new version. */
  async keepAsNewDraft(): Promise<void> {
    const document = this.#pending ?? this.#version.document;
    const version = await this.#options.api.createDraft(this.#options.projectId, document, this.#version.number);
    this.#settle(document, version);
    this.#report("saved");
    if (this.#pending) await this.flush();
  }

  dispose(): void {
    if (this.#pending && this.#status !== "conflict") void this.flush();
    else clearTimeout(this.#timer);
  }

  async #run(): Promise<void> {
    const { api, projectId, retryMs } = this.#options;
    while (this.#pending && this.#status !== "conflict") {
      const document = this.#pending;
      this.#report("saving");
      try {
        const { number, status, revision } = this.#version;
        this.#settle(document, status === "draft" ? await api.saveDraft(projectId, number, document, revision) : await api.createDraft(projectId, document, number));
      } catch (error) {
        // 409: the draft was activated elsewhere. Like a lost revision, only a person can say what to do with this work.
        if (isConflict(error) || (error instanceof ApiError && error.problem.status === 409)) this.#report("conflict");
        else {
          this.#report("offline");
          this.#schedule(retryMs);
        }
        return;
      }
    }
    this.#report(this.#status === "conflict" ? "conflict" : "saved");
  }

  #settle(sent: WorkflowDocument, version: WorkflowVersion): void {
    // Keep the local object: comparing by identity is what tells "nothing new to save".
    this.#version = { ...version, document: sent };
    if (this.#pending === sent) this.#pending = null;
  }

  #schedule(ms: number): void {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => void this.flush(), ms);
  }

  #report(status: SaveStatus): void {
    this.#status = status;
    this.#options.onChange(status, this.#version);
  }
}
