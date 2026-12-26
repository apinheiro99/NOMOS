import { ActivationPlan, ActorDirectory, AgentToken, ApiProblem, AuditEvent, AuditPage, BuildInfo, ConnectorProject, ConnectorStatus, CreatedAgentToken, CreatedNotifierToken, DefaultWorkflow, Drift, Execution, ItemTransitions, NotificationSettings, Project, Wake, StoredTemplate, TemplateLibrary, TemplateVersion, TemplateUse, Retention, SystemStatus, WorkflowVersion } from "@nomos/shared";
import { z } from "zod";
import { newId } from "../new-id.ts";
import { ApiError, type NomosApi } from "./nomos-api.ts";

type Send = { method?: "POST" | "PUT" | "PATCH" | "DELETE"; body?: unknown; revision?: number; key?: string };

/** The real backend. `origin` is only for tests, a browser uses its own. */
export function createHttpApi(origin = ""): NomosApi {
  async function call<T extends z.ZodType>(schema: T, path: string, { method, body = {}, revision, key }: Send = {}): Promise<z.output<T>> {
    let response: Response;
    let answer: unknown;
    try {
      response = await fetch(`${origin}/api/v1${path}`, method && {
        method,
        body: JSON.stringify(body),
        headers: { "content-type": "application/json", ...(origin && { origin }), ...(revision && { "if-match": `"${revision}"` }), ...(key && { "idempotency-key": key }) },
      });
      answer = await response.json();
    } catch {
      throw new ApiError({ type: "urn:nomos:problem:unavailable", title: "NOMOS is unavailable", status: 503, code: "unavailable", detail: "The server did not answer. Check Config and try again.", request_id: newId() });
    }
    if (!response.ok) throw new ApiError(ApiProblem.parse(answer));
    return schema.parse(answer);
  }
  const of = (projectId: string) => `/projects/${encodeURIComponent(projectId)}`;

  return {
    projects: {
      list: () => call(z.array(Project), "/projects"),
      statuses: (id) => call(z.array(ConnectorStatus), `${of(id)}/statuses`),
      storyStatuses: (id) => call(z.array(ConnectorStatus), `${of(id)}/story-statuses`),
      available: () => call(z.array(ConnectorProject), "/connector-projects"),
      create: (body, key) => call(Project, "/projects", { method: "POST", body, key }),
    },
    template: {
      get: () => call(StoredTemplate, "/template"),
      save: ({ revision, template }) => call(StoredTemplate, "/template", { method: "PUT", body: template, revision }),
    },
    library: {
      rename: (id, name, from) => call(TemplateLibrary, `/templates/${encodeURIComponent(id)}/name`, { method: "PATCH", body: { name, from } }),
      get: () => call(TemplateLibrary, "/templates"),
      create: (input) => call(TemplateVersion, "/templates", { method: "POST", body: input }),
      preview: (id, changes) => call(z.object({ version: z.string(), level: z.enum(["patch", "minor", "major"]) }), `/templates/${encodeURIComponent(id)}/preview`, { method: "POST", body: changes }),
      revise: (id, changes) => call(TemplateVersion, `/templates/${encodeURIComponent(id)}/versions`, { method: "POST", body: changes }),
      setStartsRound: (id, startsRound) => call(TemplateLibrary, `/templates/${encodeURIComponent(id)}/starts-round`, { method: "PUT", body: { startsRound } }),
      setCards: (cards) => call(TemplateLibrary, "/card-templates", { method: "PUT", body: cards }),
      remove: (id, version, replacement) => call(TemplateLibrary, `/templates/${encodeURIComponent(id)}${version ? `/versions/${encodeURIComponent(version)}` : ""}`, { method: "DELETE", body: { replacement } }),
    },
    notifications: {
      settings: () => call(NotificationSettings, "/notification-settings"),
      saveSettings: (body) => call(NotificationSettings, "/notification-settings", { method: "PUT", body }),
      wakes: () => call(z.array(Wake), "/wakes"),
      test: async (agentId) => { await call(z.object({ agents: z.number() }), "/test-wake", { method: "POST", body: { agentId } }); },
    },
    usage: { list: () => call(z.array(TemplateUse), "/template-usage") },
    retention: {
      get: () => call(Retention, "/retention"),
      setDays: async (days) => { await call(Retention, "/retention", { method: "PUT", body: { days } }); },
      restore: async (key) => { await call(Retention, `/deleted-items/${encodeURIComponent(key)}/restore`, { method: "POST" }); },
    },
    workflows: {
      publish: (id, number, release, revision) => call(WorkflowVersion, `${of(id)}/workflow-versions/${number}/publish`, { method: "POST", body: { release }, revision }),
      versions: (id) => call(z.array(WorkflowVersion), `${of(id)}/workflow-versions`),
      saveDraft: (id, number, body, revision) => call(WorkflowVersion, `${of(id)}/workflow-versions/${number}`, { method: "PUT", body, revision }),
      saveInForce: (id, number, body, revision) => call(WorkflowVersion, `${of(id)}/workflow-versions/${number}/in-force`, { method: "PUT", body, revision }),
      createDraft: (id, document, basedOn) => call(WorkflowVersion, `${of(id)}/workflow-versions`, { method: "POST", body: { document, basedOn } }),
      rename: (id, number, name) => call(WorkflowVersion, `${of(id)}/workflow-versions/${number}`, { method: "PATCH", body: { name } }),
      getDefault: () => call(DefaultWorkflow, "/default-workflow"),
      setDefault: (id, number) => call(DefaultWorkflow, `${of(id)}/workflow-versions/${number}/default`, { method: "PUT" }),
      clearDefault: () => call(DefaultWorkflow, "/default-workflow", { method: "DELETE" }),
      deleteVersion: (id, number) => call(WorkflowVersion, `${of(id)}/workflow-versions/${number}`, { method: "DELETE" }),
    },
    actors: {
      get: (id) => call(ActorDirectory, `${of(id)}/actors`),
      save: (id, { revision, ...body }) => call(ActorDirectory, `${of(id)}/actors`, { method: "PUT", body, revision }),
    },
    agents: {
      list: () => call(z.array(AgentToken), "/agents"),
      create: (name, password, join) => call(CreatedAgentToken, "/agents", { method: "POST", body: { name, password, join } }),
      leave: (id, input) => call(AgentToken, `/agents/${encodeURIComponent(id)}/leave`, { method: "POST", body: input }),
      revoke: (id) => call(AgentToken, `/agents/${encodeURIComponent(id)}`, { method: "DELETE" }),
      createNotifier: (id) => call(CreatedNotifierToken, `/agents/${encodeURIComponent(id)}/notifier-token`, { method: "POST" }),
      revokeNotifier: (id) => call(AgentToken, `/agents/${encodeURIComponent(id)}/notifier-token`, { method: "DELETE" }),
      setLogin: (id, body) => call(AgentToken, `/agents/${encodeURIComponent(id)}/login`, { method: "PUT", body }),
      removeLogin: (id) => call(AgentToken, `/agents/${encodeURIComponent(id)}/login`, { method: "DELETE" }),
    },
    activations: {
      plan: (id, number) => call(ActivationPlan, `${of(id)}/workflow-versions/${number}/activation-plan`),
      activate: (id, { version, revision }, key) => call(WorkflowVersion, `${of(id)}/workflow-versions/${version}/activate`, { method: "POST", revision, key }),
      drift: (id) => call(Drift.nullable(), `${of(id)}/drift`),
    },
    audit: {
      list: (id, filter) => call(AuditPage, `${of(id)}/audit-events?${new URLSearchParams(Object.entries(filter).flatMap(([k, v]) => (v === undefined ? [] : [[k, String(v)]])))}`),
      // Uncertain effects only appear with governed execution, and its endpoint arrives together with it.
      resolve: (id, eventId, outcome, note, key) => call(AuditEvent, `${of(id)}/audit-events/${encodeURIComponent(eventId)}/resolution`, { method: "POST", body: { outcome, note }, key }),
    },
    executions: {
      transitions: (id, item) => call(ItemTransitions, `${of(id)}/items/${item}/transitions`),
      execute: (id, item, to, sections, key) => call(Execution, `${of(id)}/items/${item}/transitions`, { method: "POST", body: { to, ...(sections && { artifact: { sections } }) }, key }),
    },
    system: {
      build: async () => BuildInfo.parse(await (await fetch(`${origin}/readyz`)).json()),
      status: () => call(SystemStatus, "/system"),
      connect: (body) => call(SystemStatus, "/connector", { method: "PUT", body }),
    },
  };
}
