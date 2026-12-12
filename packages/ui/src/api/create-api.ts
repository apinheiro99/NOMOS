import { BuildInfo } from "@nomos/shared";
import { SCENARIOS, createMockApi, type Scenario } from "./mock-api.ts";
import type { NomosApi } from "./nomos-api.ts";

export type Resource = keyof NomosApi;

/** Resources still answered by example data: their screens carry the "Demo data" badge. Each slice removes its own. */
export const DEMO_RESOURCES: ReadonlySet<Resource> = new Set(["projects", "workflows", "actors", "activations", "audit", "system"]);

/** `?scenario=empty|slow|error|conflict` shows how the screens behave in each situation. */
export function scenarioFrom(search: string): Scenario {
  const wanted = new URLSearchParams(search).get("scenario");
  return SCENARIOS.find((s) => s === wanted) ?? "normal";
}

export function createApi(scenario: Scenario): NomosApi {
  const mock = createMockApi(scenario);
  return {
    ...mock,
    // The build shown in the menu always identifies the real server, even while everything else is an example.
    system: { ...mock.system, build: async () => BuildInfo.parse(await (await fetch("/readyz")).json()) },
  };
}
