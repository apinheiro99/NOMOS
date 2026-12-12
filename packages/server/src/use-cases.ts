import type pg from "pg";
import { createActivations } from "./activations/activations.js";
import { createActors } from "./actors/actors.js";
import { createAudit } from "./audit/audit.js";
import { createConnectorSettings, type ConnectorSettings } from "./connectors/settings.js";
import { createProjects, type ProjectSource } from "./projects/projects.js";
import { createSystem } from "./system/system.js";
import { createSimulation } from "./workflows/simulation.js";
import { createWorkflows } from "./workflows/workflows.js";

/** Everything NOMOS can do, behind both doors: the API (api.ts) and MCP (tools.ts). */
export function createUseCases(pool: pg.Pool, source: ProjectSource, settings: ConnectorSettings = createConnectorSettings(pool, source.connector)) {
  const projects = createProjects(pool, source);
  const workflows = createWorkflows(pool);
  const actors = createActors(pool);
  return { projects, workflows, actors, simulate: createSimulation(workflows, actors), activations: createActivations(pool, { projects, workflows, actors }), audit: createAudit(pool), system: createSystem(pool, source, settings) };
}
export type UseCases = ReturnType<typeof createUseCases>;
