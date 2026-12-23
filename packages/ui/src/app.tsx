import { useEffect, useRef, type ReactNode } from "react";
import type { Project } from "@nomos/shared";
import { useLive } from "./api/live.ts";
import { useBuild, useProjects } from "./api/context.ts";
import type { Resource } from "./api/create-api.ts";
import { Backdrop } from "./components/brand.tsx";
import { HINT } from "./components/permission-pills.tsx";
import { DriftBanner } from "./components/drift-banner.tsx";
import { Icon } from "./components/icons.tsx";
import { FirstRunGate } from "./pages/first-run.tsx";
import { Badge, EmptyState, LinkButton, Loaded } from "./components/ui.tsx";
import { NAV, type NavItem } from "./nav.ts";
import { hrefTo, navigate, useRoute } from "./router.ts";
import { SavingPill } from "./components/saving.tsx";

/** `demo`: resources answered by example data. Their screens carry a badge. */
export function App({ demo }: { demo: ReadonlySet<Resource> }) {
  useLive();
  const route = useRoute();
  const projects = useProjects();
  const item = NAV.find((n) => n.id === route.page) ?? NAV[0];
  const project = projects.data?.find((p) => p.id === route.projectId) ?? projects.data?.[0];
  const main = useRef<HTMLElement>(null);

  useEffect(() => { document.title = `${item.label} · NOMOS`; }, [item]);

  return (
    <div className="shell">
      <a className="sr-only" href="#main" onClick={(e) => { e.preventDefault(); main.current?.focus(); }}>Skip to content</a>
      <Backdrop />
      <Sidebar current={item} project={project} projects={projects.data ?? []} />
      <div className="main">
        <header className="page-header">
          <span className="page-icon"><Icon name={item.icon} size={24} /></span>
          <div><h1>{item.label}{item.scope === "project" && project && <span className="of">{project.name}</span>}</h1><p className="muted">{item.subtitle}</p></div>
          {/* One fixed place for what the control under the pointer does: nothing floats over the page. */}
          <div id={HINT} className="hint muted small" />
          <SavingPill />
          {item.resources.some((r) => demo.has(r)) && <Badge tone="warn">Demo data</Badge>}
        </header>
        <main id="main" ref={main} tabIndex={-1}>
          <Setup demo={demo}>
            {item.scope === "global" ? <item.page /> : <Loaded query={projects}>{() => <ProjectPage item={item} project={project} />}</Loaded>}
          </Setup>
        </main>
      </div>
    </div>
  );
}

/** Example data is always "configured": the first-run guide is only for a real installation. */
function Setup({ demo, children }: { demo: ReadonlySet<Resource>; children: ReactNode }) {
  return demo.has("system") ? children : <FirstRunGate>{children}</FirstRunGate>;
}

function ProjectPage({ item, project }: { item: Extract<NavItem, { scope: "project" }>; project: Project | undefined }) {
  if (!project) return <EmptyState title="No projects yet" action={<LinkButton weight="primary" href={hrefTo("projects")}>Go to Projects</LinkButton>}>Create a project to start governing its workflow.</EmptyState>;
  // The key resets the page state when the project changes.
  return <><DriftBanner project={project} /><item.page key={project.id} project={project} /></>;
}

function Sidebar({ current, project, projects }: { current: NavItem; project: Project | undefined; projects: readonly Project[] }) {
  const build = useBuild();
  return (
    <aside className="sidebar">
      <div className="brand"><img src="/favicon.svg" width="32" height="32" alt="" />NOMOS</div>
      <nav aria-label="Main">
        {project && (
          <select className="project" aria-label="Project" value={project.id} onChange={(e) => navigate(current.id, e.target.value)}>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        )}
        <ul>
          {NAV.map((n) => <li key={n.id}><a href={hrefTo(n.id, project?.id)} aria-current={n === current ? "page" : undefined} className={n.soon ? "soon" : undefined} title={n.soon ? "Soon" : undefined}><Icon name={n.icon} />{n.label}</a></li>)}
        </ul>
      </nav>
      <p className="build muted small" aria-label="Server version">{build.data?.release ?? build.data?.build ?? "Version unknown"}</p>
    </aside>
  );
}
