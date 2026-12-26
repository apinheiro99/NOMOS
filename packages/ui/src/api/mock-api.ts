import {
  ActorDirectory, AgentLogin, AuditFilter, ConnectorLogin, type DefaultWorkflow, DEFAULT_TEMPLATE, DEFAULT_WORKFLOW, bindStates, NewAgentToken, NewProject, ProjectTemplate, WorkflowDocument, WorkflowName, Release, compareReleases, released, nextRelease, emptyDirectory, diffWorkflows, firstWorkflow, hasErrors, planActivation, templateDirectory, validateWorkflow, CardTemplates, NEW_TEMPLATE_TEXT, NewTemplate, TemplateChanges, TemplateDraft, freeName, planVersion, latestVersions, resolveDraft, seedLibrary, headings, type TemplateLibrary, type DeletedItem, type TemplateUse,
  type AgentToken, type ApiProblem, type AuditEvent, type Project, type StoredTemplate, type WorkflowVersion,
} from "@nomos/shared";
import { ASSIGNED_VARIABLES, WAKE_VARIABLES, type NotificationSettings, type SystemStatus } from "@nomos/shared";
import { newId } from "../new-id.ts";
import { AVAILABLE, CAPABILITIES, SYSTEM, seed, type ProjectData } from "./fixtures.ts";
import { ApiError, RETENTION_DAYS, type NomosApi } from "./nomos-api.ts";

export const SCENARIOS = ["normal", "empty", "fresh", "slow", "error", "conflict"] as const;
export type Scenario = (typeof SCENARIOS)[number];

const problem = (status: number, code: string, title: string, detail: string, extra: Partial<ApiProblem> = {}) =>
  new ApiError({ type: `urn:nomos:problem:${code}`, title, status, code, detail, request_id: newId(), ...extra });

/** In-memory NomosApi with example data. `conflict`: someone else saves the same draft right before the first save. */
export function createMockApi(scenario: Scenario = "normal", slowMs = 1500, demoAgents: readonly string[] = []): NomosApi {
  const data = new Map<string, ProjectData>(scenario === "empty" || scenario === "fresh" ? [] : seed().map((p) => [p.project.id, p]));
  const answered = new Map<string, unknown>();
  const moved = new Map<string, string>();
  /** `fresh`: nothing is configured yet, not even the Connector. */
  let system: SystemStatus = scenario === "fresh" ? { ...SYSTEM, connector: { ...SYSTEM.connector, status: "off", detail: "Not connected", url: null, username: null } } : SYSTEM;
  let template: StoredTemplate = { revision: 1, template: DEFAULT_TEMPLATE };
  let wakeTexts: NotificationSettings = { text: "NOMOS: {card} of project {project} moved from {from} to {to}. Read your notifications in NOMOS before acting, and mark them read.", assignedText: "NOMOS: {card} of project {project} is assigned to you. Read your notifications in NOMOS before acting, and mark them read.", textWait: 1, assignedEvery: 1 };
  let agents: AgentToken[] = demoAgents.map((name) => ({ id: newId(), name, createdAt: new Date().toISOString(), account: null }));
  const library = seedLibrary();
  const projectsOf = (name: string) => [...data.values()].filter((p) => p.directory.actors.some((a) => a.kind === "agent" && a.account.toLowerCase() === name.toLowerCase())).map((p) => p.project.id);
  const notified = new Set<string>();
  const withNotifier = (a: AgentToken): AgentToken => ({ ...a, ...(notified.has(a.id) ? { notifierCreatedAt: a.createdAt } : {}), projects: projectsOf(a.name) });
  // how long a deleted item waits, and how each one comes back. 0 days: gone at once. Starts at RETENTION_DAYS.
  let retentionDays = RETENTION_DAYS;
  let trash: (Omit<DeletedItem, "daysLeft"> & { days: number; undo: () => void })[] = [];
  const bin = (name: string, kind: DeletedItem["kind"], undo: () => void) => {
    if (retentionDays > 0) trash.unshift({ key: newId(), name, kind, deletedAt: now(), days: retentionDays, undo });
  };
  let chosen: DefaultWorkflow = null;
  // Demo data: uses by projects that are only a name here, so that the lists have one, several and many.
  const portal = (i: number) => `Client portal ${String(i).padStart(2, "0")} v1.0.0 (in force)`;
  let outside: (TemplateUse & { version: string })[] = data.size === 0 ? [] : [
    ...Array.from({ length: 18 }, (_, i) => ({ templateId: "implementation-blueprint", version: "1.4.2", where: portal(i + 1) })),
    { templateId: "implementation-blueprint", version: "1.4.1", where: "Billing v1.2.0" },
    { templateId: "implementation-blueprint", version: "1.4.1", where: "Billing draft 4" },
    { templateId: "execution-handoff", version: "1.2.0", where: portal(7) },
    { templateId: "execution-handoff", version: "1.2.0", where: "Billing v1.2.0" },
    { templateId: "workflow-request", version: "1.1.0", where: portal(7) },
    { templateId: "validation-approval", version: "1.0.0", where: "Billing v1.2.0" },
  ];
  const named = (id: string, version: string) => library.versions.find((v) => v.id === id && v.version === version);
  const lower = (s: string) => s.toLowerCase();
  const uses = (): TemplateUse[] => [
    ...[...data.values()].flatMap((p) => p.versions.flatMap((w) => w.document.artifacts.flatMap((a) => {
      const found = library.versions.find((v) => v.type === "artifact" && lower(v.name) === lower(a.name) && v.version === a.version);
      const where = `${p.project.name} ${w.release ? `v${w.release}` : `draft ${w.number}`}${w.status === "active" ? " (in force)" : ""}`;
      return found ? [{ templateId: found.id, version: found.version, where }] : [];
    }))),
    ...outside,
    ...Object.entries(library.cards).flatMap(([type, id]) => (id ? [{ templateId: id, version: null, where: `Card description of ${type === "story" ? "Stories" : `${type[0].toUpperCase()}${type.slice(1)}s`}` }] : [])),
  ];
  /** Puts `to` wherever one of `gone` was. A workflow that already has `to` keeps one of the two. */
  const replace = (gone: TemplateLibrary["versions"], to: TemplateLibrary["versions"][number]) => {
    const content = { name: to.name, version: to.version, startsRound: to.startsRound, sections: headings(to.text), fieldRules: to.fieldRules, agentInstructions: to.agentInstructions };
    for (const p of data.values()) for (const w of p.versions) {
      const old = w.document.artifacts.find((a) => gone.some((g) => lower(g.name) === lower(a.name) && g.version === a.version));
      if (!old) continue;
      const kept = w.document.artifacts.find((a) => a !== old && lower(a.name) === lower(to.name));
      Object.assign(kept ?? old, content);
      if (!kept) continue;
      for (const t of w.document.transitions) for (const use of [...t.guards, ...t.effects]) for (const [key, value] of Object.entries(use.params)) if (value === old.id) Object.assign(use.params, { [key]: kept.id });
      w.document.artifacts = w.document.artifacts.filter((a) => a !== old);
    }
    outside = outside.map((u) => (gone.some((g) => g.id === u.templateId && g.version === u.version) ? { ...u, templateId: to.id, version: to.version } : u))
      .filter((u, i, all) => all.findIndex((x) => x.templateId === u.templateId && x.where === u.where) === i);
  };
  const defaultDocument = () => (chosen ? findVersion(find(chosen.projectId), chosen.number).document : DEFAULT_WORKFLOW);
  const setAccount = (agent: AgentToken, account: string | null) => { const next = { ...agent, name: account ?? agent.name, account }; agents = agents.map((a) => (a === agent ? next : a)); return next; };
  let conflictPending = scenario === "conflict";
  const now = () => new Date().toISOString();

  /** Every call goes through here: scenario first, then a private copy of the result, as a network would give. */
  async function answer<T>(work: () => T): Promise<T> {
    if (scenario === "slow") await new Promise((r) => setTimeout(r, slowMs));
    if (scenario === "error") throw problem(503, "unavailable", "NOMOS is unavailable", "The server did not answer. Check Config and try again.");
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
  const contextOf = ({ project, statuses, storyStatuses, directory }: ProjectData) => ({ capabilities: project.capabilities, statuses: statuses.map((s) => s.id), storyStatuses: storyStatuses.map((s) => s.id), actors: directory.actors.map((a) => a.id) });
  const addVersion = (p: ProjectData, document: WorkflowDocument, basedOn: number | null): WorkflowVersion => {
    const version: WorkflowVersion = {
      number: Math.max(p.lastDeleted ?? 0, ...p.versions.map((v) => v.number)) + 1, name: p.versions.find((v) => v.number === basedOn)?.name ?? null, status: "draft", release: null, revision: 1, basedOn, author: "You", updatedAt: now(), activatedAt: null, document: WorkflowDocument.parse(document),
    };
    p.versions.unshift(version);
    return version;
  };
  const record = (p: ProjectData, event: Pick<AuditEvent, "summary" | "type" | "steps">) =>
    p.audit.unshift({ id: `event-${newId()}`, at: now(), actor: "You", result: "allow", workflowVersion: p.project.activeVersion, requestId: `req-${newId()}`, resolution: null, ...event });

  const refuseInvalid = (p: ProjectData, document: WorkflowDocument) => {
    const problems = validateWorkflow(document, contextOf(p));
    if (hasErrors(problems)) throw problem(422, "workflow-invalid", "The workflow has errors", problems.filter((x) => x.severity === "error").map((x) => x.message).join(" "));
  };
  /** One revision check for both saves; "conflict" loses the first of them to another person. */
  const write = (version: WorkflowVersion, document: WorkflowDocument, revision: number, check?: () => void) => {
    if (conflictPending) {
      conflictPending = false;
      version.revision += 1;
      version.author = "Another person";
    }
    checkRevision(version.revision, revision);
    check?.();
    return Object.assign(version, { document, revision: revision + 1, author: "You", updatedAt: now() });
  };
  const plan = (p: ProjectData, number: number) => planActivation(findVersion(p, number), p.versions.find((v) => v.status === "active"), p.statuses, p.storyStatuses);

  return {
    projects: {
      list: () => answer(() => [...data.values()].map((p) => p.project)),
      statuses: (projectId) => answer(() => find(projectId).statuses),
      storyStatuses: (projectId) => answer(() => find(projectId).storyStatuses),
      available: () => answer(() => AVAILABLE.filter((a) => ![...data.values()].some((p) => p.project.connectorProject === a.id))),
      create: (input, key) => answer(() => once(key, () => {
        const { name, connectorProject, start } = NewProject.parse(input);
        const fromTemplate = start === "template";
        const columns = (kind: "task" | "story") => defaultDocument().states.filter((s) => s.itemType === kind).map((s) => ({ id: newId(), name: s.name, closed: s.terminal }));
        const source = fromTemplate ? { id: newId(), statuses: columns("task"), storyStatuses: columns("story") } : AVAILABLE.find((a) => a.id === connectorProject);
        if (!source) throw problem(404, "connector-project-not-found", "Connector project not found", "It no longer exists in the Connector. Choose another one.");
        const project: Project = {
          id: newId(), name, connector: "taiga", connectorProject: source.id, capabilities: CAPABILITIES, activeVersion: null, createdAt: now(),
        };
        const storyStatuses = "storyStatuses" in source ? source.storyStatuses ?? [] : [];
        const document = fromTemplate ? bindStates(defaultDocument(), source.statuses, storyStatuses) : firstWorkflow(start, source.statuses, newId, storyStatuses);
        const created: ProjectData = { project, statuses: source.statuses, storyStatuses, versions: [], directory: fromTemplate ? templateDirectory(template.template, "nomos") : emptyDirectory(), audit: [], drift: null };
        addVersion(created, document, null);
        data.set(project.id, created);
        record(created, { type: "configuration", summary: `Project ${name} created`, steps: [{ name: "Import", outcome: "done", detail: `${document.states.length} States imported.` }] });
        return project;
      })),
    },
    template: {
      get: () => answer(() => template),
      save: (input) => answer(() => {
        checkRevision(template.revision, input.revision);
        template = { revision: input.revision + 1, template: ProjectTemplate.parse(input.template) };
        return template;
      }),
    },
    retention: {
      get: () => answer(() => ({ days: retentionDays, items: trash.map(({ key, name, kind, deletedAt, days }) => ({ key, name, kind, deletedAt, daysLeft: Math.max(0, days - Math.floor((Date.parse(now()) - Date.parse(deletedAt)) / 86_400_000)) })) })),
      setDays: (days) => answer(() => { retentionDays = days; }),
      restore: (key) => answer(() => {
        const item = trash.find((t) => t.key === key);
        if (!item) throw problem(404, "not-found", "Not found", "It is not on the list any more.");
        item.undo();
        trash = trash.filter((t) => t !== item);
      }),
    },
    library: {
      get: () => answer(() => library),
      create: (input) => answer(() => {
        const { type, name, from } = NewTemplate.parse(input);
        const source = from && named(from.id, from.version);
        const taken = latestVersions(library.versions).map((v) => v.name);
        const draft = TemplateDraft.parse({ id: `template-${library.versions.length + 1}`, type, name: freeName(name ?? (source ? `${source.name} copy` : "New template"), taken), version: "1.0.0", text: source?.text ?? NEW_TEMPLATE_TEXT, ...(source && { fieldRules: resolveDraft({ ...source, fieldRules: undefined }, source).fieldRules, agentInstructions: source.agentInstructions }) });
        const made = { ...draft, ...resolveDraft(draft), startsRound: false };
        library.versions.push(made);
        return made;
      }),
      preview: (id, changes) => answer(() => {
        const latest = latestVersions(library.versions.filter((v) => v.id === id))[0];
        if (!latest) throw problem(404, "template-not-found", "Template not found", "There is no template with this id.");
        const { level, draft } = planVersion(latest, TemplateChanges.parse(changes));
        return { version: draft.version, level };
      }),
      revise: (id, changes) => answer(() => {
        const latest = latestVersions(library.versions.filter((v) => v.id === id))[0];
        if (!latest) throw problem(404, "template-not-found", "Template not found", "There is no template with this id.");
        const asked = TemplateChanges.parse(changes);
        if (latest.version !== asked.baseVersion) throw problem(409, "template-version-moved", "A newer version exists", `The newest version is ${latest.version}.`);
        const { draft } = planVersion(latest, asked);
        if (compareReleases(draft.version, latest.version) <= 0) throw problem(409, "template-version-taken", "Version not above the latest", `Use a number above ${latest.version}.`);
        TemplateDraft.parse(draft);
        const made = { ...draft, startsRound: latest.startsRound };
        library.versions.push(made);
        return made;
      }),
      rename: (id, wanted, from) => answer(() => {
        const own = library.versions.filter((v) => v.id === id);
        const name = wanted.trim();
        if (own.length === 0) throw problem(404, "template-not-found", "Template not found", "There is no template with this id.");
        if (!name || name.length > 60) throw problem(422, "invalid-template", "The template is not valid", "A name has 1 to 60 characters.");
        if (own[0].name !== from) throw problem(409, "template-renamed", "The name changed meanwhile", `This template is now called "${own[0].name}".`);
        if (library.versions.some((v) => v.id !== id && v.name.toLowerCase() === name.toLowerCase())) throw problem(409, "template-name-taken", "Name already used", `Another template is called "${name}".`);
        for (const p of data.values()) for (const w of p.versions) for (const a of w.document.artifacts) if (lower(a.name) === lower(from) && own.some((v) => v.version === a.version)) a.name = name;
        for (const v of own) v.name = name;
        return library;
      }),
      setStartsRound: (id, startsRound) => answer(() => {
        for (const v of library.versions) if (v.id === id) v.startsRound = startsRound;
        return library;
      }),
      setCards: (cards) => answer(() => {
        library.cards = CardTemplates.parse(cards);
        return library;
      }),
      remove: (id, version, replacement) => answer(() => {
        const gone = library.versions.filter((v) => v.id === id && (version === undefined || v.version === version));
        if (gone.length === 0) throw problem(404, "template-not-found", "Template not found", "There is no template with this id.");
        const kept = library.versions.filter((v) => !gone.includes(v));
        const whole = !kept.some((v) => v.id === id);
        const types = whole ? (Object.keys(library.cards) as (keyof CardTemplates)[]).filter((type) => library.cards[type] === id) : [];
        const inUse = types.length > 0 || uses().some((u) => u.templateId === id && gone.some((g) => g.version === u.version));
        const to = replacement && named(replacement.id, replacement.version);
        if (inUse && (!to || gone.includes(to) || to.type !== gone[0].type)) throw problem(409, "template-in-use", "This is in use", "Choose what takes its place.");
        if (to) replace(gone, to);
        library.versions = kept;
        for (const type of types) library.cards[type] = to!.id;
        bin(version ? `${gone[0].name} ${version}` : latestVersions(gone)[0].name, version ? "Template version" : "Template", () => {
          if (gone.some((g) => named(g.id, g.version))) throw problem(409, "template-version-taken", "Cannot restore", "That number was published again.");
          library.versions.push(...gone);
        });
        return library;
      }),
    },
    usage: { list: () => answer(uses) },
    workflows: {
      publish: (projectId, number, release, revision) => answer(() => {
        const p = find(projectId);
        const version = findVersion(p, number);
        if (version.status !== "draft") throw problem(409, "version-immutable", "This version cannot change", "Only drafts can be published.");
        const latest = released(p.versions)[0]?.release;
        if (latest && compareReleases(Release.parse(release), latest) <= 0) throw problem(422, "release-not-higher", "Use a higher number", `The number must be above ${latest}.`);
        checkRevision(version.revision, revision);
        refuseInvalid(p, version.document);
        Object.assign(version, { status: "published", release });
        record(p, { type: "configuration", summary: `Workflow ${release} published`, steps: [{ name: "Publish", outcome: "done", detail: `Draft v${number} is version ${release}.` }] });
        return version;
      }),
      getDefault: () => answer(() => chosen),
      setDefault: (projectId, number) => answer(() => {
        if (findVersion(find(projectId), number).status === "draft") throw problem(409, "version-not-eligible", "A draft cannot be the default", "Activate it first: the default is a version that no longer changes.");
        return (chosen = { projectId, number });
      }),
      clearDefault: () => answer(() => (chosen = null)),
      versions: (projectId) => answer(() => find(projectId).versions),
      saveDraft: (projectId, number, document, revision) => answer(() => {
        const version = findVersion(find(projectId), number);
        if (version.status !== "draft") throw problem(409, "version-immutable", "This version cannot change", "Only drafts can be edited. Create a new draft from it.");
        return write(version, WorkflowDocument.parse(document), revision);
      }),
      saveInForce: (projectId, number, document, revision) => answer(() => {
        const p = find(projectId);
        const version = findVersion(p, number);
        if (version.status !== "active") throw problem(409, "version-not-in-force", "This version is not in force", "Only the version in force is changed in place. Read the versions again.");
        const before = version.document, next = WorkflowDocument.parse(document);
        const saved = write(version, next, revision, () => {
          refuseInvalid(p, next);
          const { connectorWrites } = planActivation({ ...version, document: next }, version, p.statuses, p.storyStatuses);
          if (connectorWrites.length > 0) throw problem(422, "connector-writes-unsupported", "NOMOS cannot change the Connector yet", `Do this in the Connector first, map the States to the result and try again: ${connectorWrites.join("; ")}.`);
        });
        const changes = diffWorkflows(before, next);
        record(p, {
          type: "configuration", summary: `Workflow ${version.release} edited in force: ${changes.map((c) => c.subject).join(", ") || "layout"}`,
          steps: changes.length === 0 ? [{ name: "Layout", outcome: "done", detail: "Only positions on the canvas." }] : changes.map((c) => ({ name: c.subject, outcome: "done" as const, detail: `${c.kind}: ${c.detail}` })),
        });
        return saved;
      }),
      createDraft: (projectId, document, basedOn) => answer(() => addVersion(find(projectId), document, basedOn)),
      rename: (projectId, number, name) => answer(() => {
        const p = find(projectId);
        const version = Object.assign(findVersion(p, number), WorkflowName.parse({ name }));
        record(p, { type: "configuration", summary: `Workflow v${number} renamed`, steps: [{ name: "Rename", outcome: "done", detail: version.name ?? "No name" }] });
        return version;
      }),
      deleteVersion: (projectId, number) => answer(() => {
        const p = find(projectId);
        const version = findVersion(p, number);
        if (version.status === "active") throw problem(409, "version-in-force", "This version cannot be deleted", "It is in force. Put another version in force first.");
        if (chosen?.projectId === projectId && chosen.number === number) throw problem(409, "version-default", "This version cannot be deleted", "It is the default for new projects. Choose another default first.");
        if (p.versions.length === 1) throw problem(409, "last-version", "This version cannot be deleted", "It is the only version of the project. Create another one first.");
        p.versions = p.versions.filter((v) => v !== version).map((v) => (v.basedOn === number ? { ...v, basedOn: null } : v));
        p.lastDeleted = Math.max(p.lastDeleted ?? 0, number);
        bin(`${p.project.name} ${version.release ? `v${version.release}` : `draft ${number}`}`, "Workflow version", () => { p.versions = [...p.versions, version].sort((a, b) => b.number - a.number); });
        record(p, { type: "configuration", summary: version.release ? `Workflow ${version.release} deleted` : `Workflow draft v${number} deleted`, steps: [{ name: "Delete", outcome: "done", detail: version.name ?? "No name" }] });
        return version;
      }),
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
    notifications: {
      settings: () => answer(() => wakeTexts),
      saveSettings: (next) => answer(() => {
        const unknown = [...(next.text.match(/\{[^{}]*\}/g) ?? []).filter((v) => !(v in WAKE_VARIABLES)), ...(next.assignedText.match(/\{[^{}]*\}/g) ?? []).filter((v) => !ASSIGNED_VARIABLES.includes(v))][0];
        if (unknown) throw problem(422, "unknown-variable", "That variable cannot be used there", `${unknown} cannot be used in this message.`);
        wakeTexts = next;
        return wakeTexts;
      }),
      wakes: () => answer(() => []),
      test: (agentId) => answer(() => { if (!notified.has(agentId)) throw problem(404, "notifier-not-found", "This agent has no notifier token", "Generate its token in Notifications and try again."); }),
    },
    agents: {
      list: () => answer(() => agents.map(withNotifier)),
      create: (input, password, join) => answer(() => {
        const name = NewAgentToken.parse({ name: input }).name;
        const agent = { id: newId(), name, createdAt: now(), account: name };
        if (agents.some((a) => a.name.toLowerCase() === agent.name.toLowerCase())) throw problem(409, "agent-exists", "This agent has a token", `${agent.name} already has a token. Revoke it first to create another.`);
        if (system.connector.status === "off") throw problem(409, "connector-not-connected", "Taiga is not connected", "Open Connectors, enter the address and the account of your Taiga, and then type the login of the agent.");
        if (password === "wrong") throw problem(422, "agent-login-refused", "Taiga did not accept this login", "Taiga refused this account. Check the account and the password. Nothing was saved.");
        if (join) { const p = find(join.projectId); checkRevision(p.directory.revision, join.revision); p.directory = { ...p.directory, actors: [...p.directory.actors, { id: newId(), name, kind: "agent", account: name, permissions: [] }], revision: join.revision + 1 }; record(p, { type: "configuration", summary: "Actors changed", steps: [{ name: "Save", outcome: "done", detail: `${p.directory.actors.length} actors.` }] }); }
        agents = [...agents, agent];
        return { ...agent, projects: projectsOf(name), token: ["nomos", "example", agent.id].join("_") };
      }),
      leave: (id, input) => answer(() => {
        const agent = agents.find((a) => a.id === id);
        if (!agent) throw problem(404, "agent-not-found", "Agent not found", "This token was already revoked.");
        const p = find(input.projectId);
        checkRevision(p.directory.revision, input.revision);
        const actor = p.directory.actors.find((a) => a.id === input.actorId);
        if (!actor) throw problem(404, "actor-not-found", "Actor not found", "This actor is not in the project any more.");
        if (actor.kind !== "agent" || actor.account.toLowerCase() !== agent.name.toLowerCase()) throw problem(422, "actor-not-of-agent", "This actor is not that agent", "Nothing changed.");
        const without = (value: string | null) => (value === actor.id ? null : value);
        const { story, task, issue, epic } = p.directory.defaults;
        const projects = projectsOf(agent.name).filter((id) => id !== input.projectId);
        if (projects.length === 0 && !input.revoke) throw problem(409, "last-project", "This is the last project of the agent", `Removing ${agent.name} here also revokes its token. Confirm it. Nothing changed.`);
        p.directory = { ...p.directory, actors: p.directory.actors.filter((a) => a !== actor), defaults: { story: without(story), task: without(task), issue: without(issue), epic: without(epic) }, executionDefaults: Object.fromEntries(Object.entries(p.directory.executionDefaults).map(([k, v]) => [k, without(v as string | null)])) as typeof p.directory.executionDefaults, revision: input.revision + 1 };
        if (projects.length === 0) agents = agents.filter((a) => a !== agent);
        return { ...agent, projects };
      }),
      revoke: (id) => answer(() => {
        const agent = agents.find((a) => a.id === id);
        if (!agent) throw problem(404, "agent-not-found", "Agent not found", "This token was already revoked.");
        agents = agents.filter((a) => a !== agent);
        return { ...agent, account: null };
      }),
      createNotifier: (id) => answer(() => {
        if (!agents.some((a) => a.id === id)) throw problem(404, "agent-not-found", "Agent not found", "This token was already revoked.");
        notified.add(id);
        return { agentId: id, token: ["nomos", "notify", "example", newId()].join("_") };
      }),
      revokeNotifier: (id) => answer(() => {
        const agent = agents.find((a) => a.id === id);
        if (!agent) throw problem(404, "agent-not-found", "Agent not found", "This token was already revoked.");
        notified.delete(id);
        return agent;
      }),
      setLogin: (id, input) => answer(() => {
        const agent = agents.find((a) => a.id === id);
        if (!agent) throw problem(404, "agent-not-found", "Agent not found", "This token was already revoked.");
        if (system.connector.status === "off") throw problem(409, "connector-not-connected", "Taiga is not connected", "Open Connectors, enter the address and the account of your Taiga, and then type the login of the agent.");
        const { username, password } = AgentLogin.parse(input);
        if (password === "wrong") throw problem(422, "agent-login-refused", "Taiga did not accept this login", "Taiga refused this account. Check the account and the password. Nothing was saved.");
        return setAccount(agent, username);
      }),
      removeLogin: (id) => answer(() => {
        const agent = agents.find((a) => a.id === id);
        if (!agent) throw problem(404, "agent-not-found", "Agent not found", "This token was already revoked.");
        return setAccount(agent, null);
      }),
    },
    activations: {
      plan: (projectId, number) => answer(() => plan(find(projectId), number)),
      activate: (projectId, { version: number, revision }, key) => answer(() => once(key, () => {
        const p = find(projectId);
        const version = findVersion(p, number);
        if (version.status === "active") throw problem(409, "version-in-force", "This version is in force already", "Choose another version.");
        checkRevision(version.revision, revision);
        refuseInvalid(p, version.document);
        const { replaces, connectorWrites } = plan(p, number);
        for (const s of version.document.states) s.connectorStatus ??= s.id;
        const kept = p.statuses.filter((x) => !version.document.states.some((s) => s.connectorStatus === x.id));
        p.statuses = [...version.document.states.map((s) => ({ id: s.connectorStatus!, name: s.name, closed: s.terminal })), ...kept];
        for (const v of p.versions) if (v.status === "active") v.status = "archived";
        Object.assign(version, { status: "active", release: version.release ?? nextRelease(p.versions), activatedAt: now() });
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
    // Example items: #1 waits for a person in "Human Decision"; moving #2 never gets an answer from the Connector.
    executions: {
      transitions: (projectId, item) => answer(() => {
        find(projectId);
        if (item !== 1 && item !== 2) throw problem(404, "item-not-found", "Work item not found", `There is no Task #${item} in the Connector project.`);
        const done = moved.get(`${projectId}/${item}`);
        return {
          item, subject: item === 1 ? "Choose the payment provider" : "Rename the export", state: done ?? "Human Decision", owner: null, workflowVersion: 1,
          transitions: done ? [] : [
            { to: "Validation", decision: "ALLOW" as const, reason: "Human Decision to Validation is allowed.", artifact: { name: "Human Decision Resolution", version: "1.0.0", sections: ["Decision", "Evidence"] } },
            { to: "In Progress", decision: "DENY" as const, reason: "Only Product Owner can leave Human Decision." },
          ],
        };
      }),
      // Like the server: a refusal is not remembered under the key, so the same form may try again; a move that happened is.
      execute: (projectId, item, to, sections, key) => answer(() => {
        find(projectId);
        const base = { item, from: "Human Decision", to, destinations: ["Done"] };
        const missing = ["Decision", "Evidence"].filter((s) => !sections?.[s]?.trim());
        if (missing.length > 0) return { ...base, decision: "DENY" as const, reason: `The artifact Human Decision Resolution 1.0.0 misses: ${missing.join(", ")}.` };
        return once(key, () => {
          if (item === 2) return { ...base, decision: "UNCERTAIN" as const, reason: "NOMOS stopped before seeing the result. Do not repeat it: a person settles it in Audit." };
          moved.set(`${projectId}/${item}`, to);
          return { ...base, decision: "ALLOW" as const, reason: `Human Decision to ${to} is allowed.` };
        });
      }),
    },
    system: {
      build: () => answer(() => ({ build: "demo", commit: "demo" })),
      status: () => answer(() => system),
      // The password "wrong" shows how a refusal looks.
      connect: (input) => answer(() => {
        const { url, username, password } = ConnectorLogin.parse(input);
        if (password === "wrong") throw problem(422, "connector-refused", "Taiga is not connected", "Taiga refused this account. Check the account and the password. Nothing was saved.");
        system = { ...system, connector: { ...system.connector, status: "ok", detail: "Connected", url, username } };
        return system;
      }),
    },
  };
}
