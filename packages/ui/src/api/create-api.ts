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
  const http = createHttpApi();
  const ready = async (): Promise<Record<string, unknown>> => (await fetch("/readyz")).json();
  const real = scenario === null && "database" in (await ready().catch(() => ({})));
  if (real) return { api: http, demo: new Set() };
  const mock = createMockApi(scenario ?? "normal", undefined, scenario === "empty" || scenario === "fresh" ? [] : ["GPT", "Claude"]);
  return { api: { ...mock, system: { ...mock.system, build: http.system.build } }, demo: new Set(Object.keys(mock) as Resource[]) };
}
