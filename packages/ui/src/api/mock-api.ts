import {
  ActorDirectory, AuditFilter, NewProject, WorkflowDocument, diffWorkflows, emptyWorkflow, hasErrors, validateWorkflow,
  type ActivationPlan, type ApiProblem, type AuditEvent, type Project, type WorkflowState, type WorkflowVersion,
} from "@nomos/shared";
import { newId } from "../new-id.ts";
import { AVAILABLE, CAPABILITIES, SYSTEM, emptyDirectory, seed, type ProjectData } from "./fixtures.ts";
import { ApiError, type NomosApi } from "./nomos-api.ts";

export const SCENARIOS = ["normal", "empty", "slow", "error", "conflict"] as const;
export type Scenario = (typeof SCENARIOS)[number];

const problem = (status: number, code: string, title: string, detail: string, extra: Partial<ApiProblem> = {}) =>
  new ApiError({ type: `urn:nomos:problem:${code}`, title, status, code, detail, request_id: newId(), ...extra });

/** In-memory NomosApi with example data. `conflict`: someone else saves the same draft right before the first save. */
export function createMockApi(scenario: Scenario = "normal", slowMs = 1500): NomosApi {
  const data = new Map<string, ProjectData>(scenario === "empty" ? [] : seed().map((p) => [p.project.id, p]));
  const answered = new Map<string, unknown>();
  let conflictPending = scenario === "conflict";
  const now = () => new Date().toISOString();

  /** Every call goes through here: scenario first, then a private copy of the result, as a network would give. */
  async function answer<T>(work: () => T): Promise<T> {
    if (scenario === "slow") await new Promise((r) => setTimeout(r, slowMs));
    if (scenario === "error") throw problem(503, "unavailable", "NOMOS is unavailable", "The server did not answer. Check System and try again.");
    return structuredClone(work());
  }
  /** Same key, same answer: repeating an action never runs it twice. */
  function once<T>(key: string, work: () => T): T {
    if (!answered.has(key)) answered.set(key, work());
    return answered.get(key) as T;
  }
  const find = (projectId: string) => {
    const found = data.get(projectId);
    if (!found) throw problem(404, "project-not-found", "Project not found", "The project does not exist. Choose another one.");
    return found;
  };
  const findVersion = (p: ProjectData, number: number) => {
    const found = p.versions.find((v) => v.number === number);
    if (!found) throw problem(404, "version-not-found", "Version not found", `There is no version ${number} in this project.`);
    return found;
  };
  const checkRevision = (current: number, sent: number) => {
    if (current !== sent) throw problem(412, "revision-conflict", "Changed by someone else", "This was saved elsewhere after you opened it. Reload it, or keep your work as a new draft.", { revision: current });
  };
  const contextOf = ({ project, directory }: ProjectData) => ({ capabilities: project.capabilities, statuses: project.statuses.map((s) => s.id), actors: directory.actors.map((a) => a.id) });
  const addVersion = (p: ProjectData, document: WorkflowDocument, basedOn: number | null): WorkflowVersion => {
    const version: WorkflowVersion = {
      number: Math.max(0, ...p.versions.map((v) => v.number)) + 1, status: "draft", revision: 1, basedOn, author: "You", updatedAt: now(), activatedAt: null, document: WorkflowDocument.parse(document),
    };
    p.versions.unshift(version);
    return version;
  };
  const record = (p: ProjectData, event: Pick<AuditEvent, "summary" | "type" | "steps">) =>
    p.audit.unshift({ id: `event-${newId()}`, at: now(), actor: "You", result: "allow", workflowVersion: p.project.activeVersion, requestId: `req-${newId()}`, resolution: null, ...event });

  function plan(p: ProjectData, number: number): ActivationPlan {
    const version = findVersion(p, number);
    const active = p.versions.find((v) => v.status === "active");
    const statusName = (id: string) => p.project.statuses.find((s) => s.id === id)?.name;
    return {
      version: number,
      revision: version.revision,
      replaces: active?.number ?? null,
      changes: diffWorkflows(active?.document ?? emptyWorkflow(), version.document),
      connectorWrites: version.document.states.flatMap((s) => {
        if (s.connectorStatus === null) return [`Create status "${s.name}"`];
        const name = statusName(s.connectorStatus);
        return name === s.name ? [] : [`Rename status "${name}" to "${s.name}"`];
      }),
    };
  }

  return {
    projects: {
      list: () => answer(() => [...data.values()].map((p) => p.project)),
      available: () => answer(() => AVAILABLE.filter((a) => ![...data.values()].some((p) => p.project.connectorProject === a.id))),
      create: (input, key) => answer(() => once(key, () => {
        const { name, connectorProject, start } = NewProject.parse(input);
        const source = AVAILABLE.find((a) => a.id === connectorProject);
        if (!source) throw problem(404, "connector-project-not-found", "Connector project not found", "It no longer exists in the Connector. Choose another one.");
        const project: Project = {
          id: newId(), name, connector: "taiga", connectorProject, statuses: source.statuses, capabilities: CAPABILITIES, activeVersion: null, createdAt: now(),
        };
        const states = start === "blank" ? [] : source.statuses.map((s, i): WorkflowState => ({
          id: newId(), name: s.name, initial: i === 0, terminal: s.closed, active: false, connectorStatus: s.id, x: 40 + i * 240, y: 160,
        }));
        const created: ProjectData = { project, versions: [], directory: emptyDirectory(), audit: [], drift: null };
        addVersion(created, { ...emptyWorkflow(), states }, null);
        data.set(project.id, created);
        record(created, { type: "configuration", summary: `Project ${name} created`, steps: [{ name: "Import", outcome: "done", detail: `${states.length} States imported.` }] });
        return project;
      })),
    },
    workflows: {
      versions: (projectId) => answer(() => find(projectId).versions),
      saveDraft: (projectId, number, document, revision) => answer(() => {
        const version = findVersion(find(projectId), number);
        if (version.status !== "draft") throw problem(409, "version-immutable", "This version cannot change", "Only drafts can be edited. Create a new draft from it.");
        if (conflictPending) {
          conflictPending = false;
          version.revision += 1;
          version.author = "Another person";
        }
        checkRevision(version.revision, revision);
        return Object.assign(version, { document: WorkflowDocument.parse(document), revision: revision + 1, author: "You", updatedAt: now() });
      }),
      createDraft: (projectId, document, basedOn) => answer(() => addVersion(find(projectId), document, basedOn)),
    },
    actors: {
      get: (projectId) => answer(() => find(projectId).directory),
      save: (projectId, directory) => answer(() => {
        const p = find(projectId);
        checkRevision(p.directory.revision, directory.revision);
        p.directory = { ...ActorDirectory.parse(directory), revision: directory.revision + 1 };
        record(p, { type: "configuration", summary: "Actors changed", steps: [{ name: "Save", outcome: "done", detail: `${directory.actors.length} actors.` }] });
        return p.directory;
      }),
    },
    activations: {
      plan: (projectId, number) => answer(() => plan(find(projectId), number)),
      activate: (projectId, { version: number, revision }, key) => answer(() => once(key, () => {
        const p = find(projectId);
        const version = findVersion(p, number);
        if (version.status !== "draft") throw problem(409, "version-immutable", "This version cannot be activated", "Only drafts can be activated. Restore it as a new draft first.");
        checkRevision(version.revision, revision);
        if (hasErrors(validateWorkflow(version.document, contextOf(p)))) throw problem(422, "workflow-invalid", "The workflow has errors", "Open Problems in the editor, fix the errors and try again.");
        const { replaces, connectorWrites } = plan(p, number);
        for (const s of version.document.states) s.connectorStatus ??= s.id;
        const kept = p.project.statuses.filter((x) => !version.document.states.some((s) => s.connectorStatus === x.id));
        p.project.statuses = [...version.document.states.map((s) => ({ id: s.connectorStatus!, name: s.name, closed: s.terminal })), ...kept];
        for (const v of p.versions) if (v.status === "active") v.status = "archived";
        Object.assign(version, { status: "active", activatedAt: now() });
        p.project.activeVersion = number;
        p.drift = null;
        record(p, {
          type: "activation", summary: `Workflow v${number} activated`,
          steps: [{ name: "Activation", outcome: "done", detail: replaces ? `v${number} replaced v${replaces}.` : "First active version." }, ...connectorWrites.map((detail) => ({ name: "Connector", outcome: "done" as const, detail }))],
        });
        return version;
      })),
      drift: (projectId) => answer(() => find(projectId).drift),
    },
    audit: {
      list: (projectId, filter) => answer(() => {
        const { type, result, cursor, limit } = AuditFilter.parse(filter);
        const matching = find(projectId).audit.filter((e) => (!type || e.type === type) && (!result || e.result === result));
        const start = cursor ? matching.findIndex((e) => e.id === cursor) + 1 : 0;
        const items = matching.slice(start, start + limit);
        return { items, nextCursor: start + limit < matching.length ? items[items.length - 1].id : null };
      }),
      resolve: (projectId, eventId, outcome, note, key) => answer(() => once(key, () => {
        const event = find(projectId).audit.find((e) => e.id === eventId);
        if (!event) throw problem(404, "event-not-found", "Event not found", "The event does not exist in this project.");
        if (event.result !== "uncertain" || event.resolution) throw problem(409, "not-uncertain", "Nothing to resolve", "This effect is already settled.");
        event.resolution = { outcome, note, at: now() };
        return event;
      })),
    },
    system: {
      build: () => answer(() => ({ build: "demo", commit: "demo" })),
      status: () => answer(() => SYSTEM),
    },
  };
}
