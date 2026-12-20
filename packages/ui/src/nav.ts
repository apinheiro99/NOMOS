import type { Project } from "@nomos/shared";
import type { ComponentType } from "react";
import type { Resource } from "./api/create-api.ts";
import type { IconName } from "./components/icons.tsx";
import { Actors } from "./pages/actors.tsx";
import { Audit } from "./pages/audit.tsx";
import { Overview } from "./pages/overview.tsx";
import { Versions } from "./pages/versions.tsx";
import { Workflow } from "./pages/workflow.tsx";
import { Projects } from "./pages/projects.tsx";
import { Templates } from "./pages/templates.tsx";
import { Pills } from "./pages/pills.tsx";
import { Config } from "./pages/config.tsx";

type Common = { soon?: boolean; id: string; label: string; subtitle: string; icon: IconName; resources: readonly Resource[] };
/** The one list behind the menu, the routes and the page headers. */
export type NavItem = Common & ({ scope: "project"; page: ComponentType<{ project: Project }> } | { scope: "global"; page: ComponentType });

export const NAV: readonly NavItem[] = [
  { id: "overview", label: "Overview", subtitle: "Health, active version and what needs attention", icon: "overview", resources: ["projects", "workflows", "audit", "executions"], scope: "project", page: Overview },
  { id: "projects", label: "Projects", subtitle: "Create projects and connect them to a Connector", icon: "projects", resources: ["projects"], scope: "global", page: Projects },
  { id: "workflow", label: "Workflow", subtitle: "Draw how work moves and which rules apply", icon: "workflow", resources: ["workflows"], scope: "project", page: Workflow },
  { id: "actors", label: "Actors", subtitle: "People, agents and what each one may do", icon: "actors", resources: ["actors"], scope: "project", page: Actors },
  { id: "versions", label: "Versions", subtitle: "Compare, restore and activate workflow versions", icon: "versions", resources: ["workflows", "activations"], scope: "project", page: Versions },
  { id: "audit", label: "Audit", subtitle: "Decisions, evidence and uncertain effects", icon: "audit", resources: ["audit"], scope: "project", page: Audit },
  { id: "templates", label: "Templates", subtitle: "The texts agents fill in, and their versions", icon: "templates", resources: ["library"], scope: "global", page: Templates },
  { id: "pills", label: "Pills", subtitle: "Every Guard and Effect, what it needs and its version", icon: "pills", resources: [], scope: "global", page: Pills, soon: true },
  { id: "config", label: "Config", subtitle: "Connect NOMOS to your tools and check its health", icon: "system", resources: ["system"], scope: "global", page: Config },
];
