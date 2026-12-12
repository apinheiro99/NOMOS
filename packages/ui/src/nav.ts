import type { Project } from "@nomos/shared";
import type { ComponentType } from "react";
import type { Resource } from "./api/create-api.ts";
import type { IconName } from "./components/icons.tsx";
import { Overview } from "./pages/overview.tsx";
import { ComingNext } from "./pages/coming-next.tsx";
import { Workflow } from "./pages/workflow.tsx";
import { System } from "./pages/system.tsx";

type Common = { id: string; label: string; subtitle: string; icon: IconName; resources: readonly Resource[] };
/** The one list behind the menu, the routes and the page headers. */
export type NavItem = Common & ({ scope: "project"; page: ComponentType<{ project: Project }> } | { scope: "global"; page: ComponentType });

export const NAV: readonly NavItem[] = [
  { id: "overview", label: "Overview", subtitle: "Health, active version and what needs attention", icon: "overview", resources: ["projects", "workflows", "audit"], scope: "project", page: Overview },
  { id: "projects", label: "Projects", subtitle: "Create projects and connect them to a Connector", icon: "projects", resources: ["projects"], scope: "global", page: ComingNext },
  { id: "workflow", label: "Workflow", subtitle: "Draw how work moves and which rules apply", icon: "workflow", resources: ["workflows"], scope: "project", page: Workflow },
  { id: "actors", label: "Actors", subtitle: "People, agents and what each one may do", icon: "actors", resources: ["actors"], scope: "project", page: ComingNext },
  { id: "versions", label: "Versions", subtitle: "Compare, restore and activate workflow versions", icon: "versions", resources: ["workflows", "activations"], scope: "project", page: ComingNext },
  { id: "audit", label: "Audit", subtitle: "Decisions, evidence and uncertain effects", icon: "audit", resources: ["audit"], scope: "project", page: ComingNext },
  { id: "system", label: "System", subtitle: "Build, database and Connector health", icon: "system", resources: ["system"], scope: "global", page: System },
];
