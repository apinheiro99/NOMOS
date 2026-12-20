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
        <strong>Taiga changed and no longer matches the workflow in force</strong>
        <ul>{drift.differences.map((d) => <li key={d}>{d}</li>)}</ul>
        <p className="small">Until you fix this, this workflow cannot move cards. You can still read everything.</p>
        <p className="muted small">To fix it: in Workflow, change the State to match Taiga, publish, and choose the new version in “In force”.</p>
      </div>
      <LinkButton href={hrefTo("workflow", project.id)}>Review versions</LinkButton>
    </section>
  );
}
