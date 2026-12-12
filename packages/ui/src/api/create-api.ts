import { BuildInfo } from "@nomos/shared";
import { createHttpApi } from "./http-api.ts";
import { SCENARIOS, createMockApi, type Scenario } from "./mock-api.ts";
import type { NomosApi } from "./nomos-api.ts";

export type Resource = keyof NomosApi;

/** `?scenario=empty|slow|error|conflict` shows how the screens behave in each situation. */
export function scenarioFrom(search: string): Scenario | null {
  const wanted = new URLSearchParams(search).get("scenario");
  return SCENARIOS.find((s) => s === wanted) ?? null;
}

/**
 * A server with a database answers for real. Without one, or when a scenario is asked for, everything is example data.
 * `demo` names the resources that are example data: their screens carry the "Demo data" badge.
 */
export async function connect(search: string): Promise<{ api: NomosApi; demo: ReadonlySet<Resource> }> {
  const scenario = scenarioFrom(search);
  const mock = createMockApi(scenario ?? "normal");
  const ready = async (): Promise<Record<string, unknown>> => (await fetch("/readyz")).json();
  const system = { ...mock.system, build: async () => BuildInfo.parse(await ready()) };
  const real = scenario === null && "database" in (await ready().catch(() => ({})));
  return real
    ? { api: { ...createHttpApi(), system }, demo: new Set<Resource>(["system"]) }
    : { api: { ...mock, system }, demo: new Set<Resource>(["projects", "workflows", "actors", "activations", "audit", "system"]) };
}
