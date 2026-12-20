import type { Project } from "@nomos/shared";
import { useDrift } from "../api/context.ts";
import { hrefTo } from "../router.ts";
import { Icon } from "./icons.tsx";
import { LinkButton } from "./ui.tsx";

/** The Connector was changed outside NOMOS. Shown on every screen of the project, because it stops the work. */
export function DriftBanner({ project }: { project: Project }) {
  const { data: drift } = useDrift(project.id);
  if (!drift) return null;
  return (
    <section className="banner" aria-label="Connector drift">
      <Icon name="warning" size={22} />
      <div>
        <strong>The Connector no longer matches the active workflow</strong>
        <ul>{drift.differences.map((d) => <li key={d}>{d}</li>)}</ul>
        <p className="muted small">Governed moves are blocked until a version is activated again. Reading still works.</p>
      </div>
      <LinkButton href={hrefTo("workflow", project.id)}>Review versions</LinkButton>
    </section>
  );
}
