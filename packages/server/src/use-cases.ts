import type pg from "pg";
import { createProjects, type ProjectSource } from "./projects/projects.js";
import { createWorkflows } from "./workflows/workflows.js";

/** Everything NOMOS can do, behind both doors: the API (api.ts) and MCP (tools.ts). */
export const createUseCases = (pool: pg.Pool, source: ProjectSource) => ({ projects: createProjects(pool, source), workflows: createWorkflows(pool) });
export type UseCases = ReturnType<typeof createUseCases>;
