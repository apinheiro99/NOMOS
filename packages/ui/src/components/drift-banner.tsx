import type { Project } from "@nomos/shared";
import { useStatuses, useStoryStatuses, useVersions } from "../api/context.ts";
import { hrefTo } from "../router.ts";
import { pickState } from "../workflow/pick-state.ts";
import { Icon } from "./icons.tsx";
import { LinkButton } from "./ui.tsx";

/** What changed in Taiga under the version in force. States are linked to columns by id: a new name breaks nothing, a column that is gone does. */
export function DriftBanner({ project }: { project: Project }) {
  const versions = useVersions(project.id).data;
  const tasks = useStatuses(project.id).data;
  const stories = useStoryStatuses(project.id).data;
  const states = versions?.find((v) => v.status === "active")?.document.states ?? [];
  const linked = states.flatMap((state) => {
    const columns = state.itemType === "story" ? stories : tasks;
    // While Taiga has not answered, nothing is reported.
    return columns && state.connectorStatus ? [{ state, column: columns.find((c) => c.id === state.connectorStatus) }] : [];
  });
  const gone = linked.filter((l) => !l.column);
  const renamed = linked.flatMap(({ state, column }) => (column && column.name !== state.name ? [`${state.name} is linked to the column ${column.name}`] : []));
  if (gone.length === 0 && renamed.length === 0) return null;
  return (
    <section className={gone.length > 0 ? "banner" : "banner quiet"} aria-label="Connector drift">
      {gone.length > 0 && <Icon name="warning" size={22} />}
      <div>
        {gone.map(({ state }) => <div key={state.id}><strong>The column linked to {state.name} no longer exists in Taiga</strong></div>)}
        {gone.length > 0 && <>
          <p className="small">Cards cannot be moved until this is fixed. You can still read everything.</p>
          <p className="muted small">To fix it: choose another column, publish, and put the version in force.</p>
        </>}
        {renamed.map((line) => <p key={line} className="muted small">{line}</p>)}
      </div>
      {gone.map(({ state }) => <LinkButton key={state.id} href={hrefTo("workflow", project.id)} onClick={() => pickState(state.id)}>Fix {state.name}</LinkButton>)}
    </section>
  );
}
