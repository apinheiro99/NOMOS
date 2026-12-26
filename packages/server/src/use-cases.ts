import { validationContext } from "@nomos/shared";
import type pg from "pg";
import { createActivations } from "./activations/activations.js";
import { createActors } from "./actors/actors.js";
import { createAdmission } from "./admission/admission.js";
import { createAgents } from "./agents/agents.js";
import { createAgentLogins, type AgentLogins } from "./agents/logins.js";
import { createAudit } from "./audit/audit.js";
import { createConnectorSettings, type ConnectorSettings } from "./connectors/settings.js";
import { createExecutions } from "./executions/executions.js";
import { createNotifications } from "./notifications/notifications.js";
import { createProjects, type ProjectSource } from "./projects/projects.js";
import { createSystem } from "./system/system.js";
import { createTemplates } from "./templates/templates.js";
import { createRetention } from "./templates/retention.js";
import { createSimulation } from "./workflows/simulation.js";
import { createWorkflows } from "./workflows/workflows.js";

/** Everything NOMOS can do, behind both doors: the API (api.ts) and MCP (tools.ts). */
export function createUseCases(pool: pg.Pool, source: ProjectSource, settings: ConnectorSettings = createConnectorSettings(pool, source.connector), logins: AgentLogins = createAgentLogins(pool)) {
  const templates = createTemplates(pool);
  const retention = createRetention(pool);
  const projects = createProjects(pool, source, templates, async () => (await settings.read())?.username);
  const actors = createActors(pool);
  const workflows = createWorkflows(pool, async (id) => {
    const [statuses, storyStatuses] = [await projects.liveStatuses(id), await projects.liveStoryStatuses(id)];
    return { context: validationContext((await projects.get(id)).capabilities, statuses, storyStatuses, await actors.get(id)), statuses, storyStatuses };
  });
  const notifications = createNotifications(pool);
  return { admit: createAdmission(pool, workflows, actors), projects, templates, retention, workflows, actors, notifications, agents: createAgents(pool, logins, source, settings, actors), simulate: createSimulation(workflows, actors), activations: createActivations(pool, { projects, workflows, actors }), executions: createExecutions(pool, source, { projects, workflows, actors, notifications, templates }), audit: createAudit(pool), system: createSystem(pool, source, settings) };
}
export type UseCases = ReturnType<typeof createUseCases>;
