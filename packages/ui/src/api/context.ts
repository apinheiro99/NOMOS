import { released } from "@nomos/shared";
import { useQueries, useQuery } from "@tanstack/react-query";
import { createContext, useContext } from "react";
import type { NomosApi } from "./nomos-api.ts";

export const ApiContext = createContext<NomosApi | null>(null);

export function useApi(): NomosApi {
  const api = useContext(ApiContext);
  if (!api) throw new Error("useApi needs an ApiContext");
  return api;
}

/** Query keys in one place: [resource, projectId]. Invalidate with the same key. */
export const keys = {
  system: ["system"],
  template: ["template"],
  library: ["library"],
  defaultWorkflow: ["default-workflow"],
  agents: ["agents"],
  notifications: ["notifications"],
  projects: ["projects"],
  available: ["projects", "available"],
  versions: (projectId: string) => ["workflows", projectId],
  actors: (projectId: string) => ["actors", projectId],
  statuses: (projectId: string) => ["projects", projectId, "statuses"],
  storyStatuses: (projectId: string) => ["projects", projectId, "story-statuses"],
  drift: (projectId: string) => ["activations", projectId, "drift"],
  audit: (projectId: string) => ["audit", projectId],
  moves: (projectId: string) => ["moves", projectId],
} as const;

export function useProjects() {
  const api = useApi();
  return useQuery({ queryKey: keys.projects, queryFn: () => api.projects.list() });
}
export function useVersions(projectId: string) {
  const api = useApi();
  return useQuery({ queryKey: keys.versions(projectId), queryFn: () => api.workflows.versions(projectId) });
}
export function useDefaultWorkflow() {
  const api = useApi();
  return useQuery({ queryKey: keys.defaultWorkflow, queryFn: () => api.workflows.getDefault() });
}
export function useActors(projectId: string) {
  const api = useApi();
  return useQuery({ queryKey: keys.actors(projectId), queryFn: () => api.actors.get(projectId) });
}
export function useDrift(projectId: string) {
  const api = useApi();
  // It reads the Connector, so it is slower than the rest.
  return useQuery({ queryKey: keys.drift(projectId), queryFn: () => api.activations.drift(projectId), refetchInterval: 30_000 });
}
export function useStatuses(projectId: string) {
  const api = useApi();
  // It reads the Connector, like the drift. While it loads or fails there is no list: never an empty one.
  return useQuery({ queryKey: keys.statuses(projectId), queryFn: () => api.projects.statuses(projectId), refetchInterval: 30_000 });
}
export function useStoryStatuses(projectId: string) {
  const api = useApi();
  return useQuery({ queryKey: keys.storyStatuses(projectId), queryFn: () => api.projects.storyStatuses(projectId), refetchInterval: 30_000 });
}
export function useSystem() {
  const api = useApi();
  return useQuery({ queryKey: keys.system, queryFn: () => api.system.status() });
}
export function useAgents(staleTime = 30_000) {
  const api = useApi();
  // The first-run guide and the screens both read it: the second one mounting must not fetch again.
  return useQuery({ queryKey: keys.agents, queryFn: () => api.agents.list(), staleTime });
}
export function useTemplate() {
  const api = useApi();
  return useQuery({ queryKey: keys.template, queryFn: () => api.template.get() });
}
export function useLibrary() {
  const api = useApi();
  return useQuery({ queryKey: keys.library, queryFn: () => api.library.get() });
}
export function useBuild() {
  const api = useApi();
  return useQuery({ queryKey: ["system", "build"], queryFn: () => api.system.build() });
}

/** The published versions of each of these projects, newest first: empty until they arrive. */
export function useReleasedByProject<P extends { id: string }>(projects: readonly P[]) {
  const api = useApi();
  const versions = useQueries({ queries: projects.map((p) => ({ queryKey: keys.versions(p.id), queryFn: () => api.workflows.versions(p.id) })) });
  return projects.map((project, i) => ({ project, versions: released(versions[i].data ?? []) }));
}
