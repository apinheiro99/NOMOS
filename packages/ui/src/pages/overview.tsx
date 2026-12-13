import { useQuery } from "@tanstack/react-query";
import type { Project } from "@nomos/shared";
import { keys, useApi, useDrift, useSystem, useVersions } from "../api/context.ts";
import { Result } from "../components/result.tsx";
import { Badge, LinkButton, Loaded, Panel, When } from "../components/ui.tsx";
import { hrefTo } from "../router.ts";
import { MoveTask } from "../components/move-task.tsx";
import { currentDraft } from "../workflow/current-draft.ts";

export function Overview({ project }: { project: Project }) {
  const api = useApi();
  const versions = useVersions(project.id);
  const system = useSystem();
  const drift = useDrift(project.id);
  const recent = useQuery({ queryKey: [...keys.audit(project.id), "recent"], queryFn: () => api.audit.list(project.id, { limit: 5 }) });
  const uncertain = useQuery({ queryKey: [...keys.audit(project.id), "uncertain"], queryFn: () => api.audit.list(project.id, { result: "uncertain", limit: 100 }) });
  const pending = uncertain.data?.items.filter((e) => !e.resolution).length ?? 0;

  return (
    <div className="overview">
      <div className="grid">
        <Loaded query={versions}>{(list) => {
          const active = list.find((v) => v.status === "active");
          const draft = currentDraft(list);
          return (
            <Panel title="Workflow" actions={<LinkButton weight="tertiary" href={hrefTo("workflow", project.id)}>Open editor</LinkButton>}>
              <p className="stat">{active ? `v${active.number} active` : "No active version"}</p>
              <p className="muted">{draft ? `Draft v${draft.number} in progress` : "No draft in progress"}</p>
            </Panel>
          );
        }}</Loaded>
        <Loaded query={system}>{({ connector }) => (
          <Panel title="Connector" actions={<Badge tone={connector.status === "ok" ? "ok" : "bad"}>{connector.status === "ok" ? "Healthy" : "Needs attention"}</Badge>}>
            <p className="stat">{connector.name}</p>
            <p className="muted">Project {project.connectorProject}</p>
          </Panel>
        )}</Loaded>
        <Loaded query={uncertain}>{() => (
          <Panel title="Pending">
            <p className="stat">{pending + (drift.data ? 1 : 0)}</p>
            <p className="muted">{[pending > 0 && `${pending} uncertain ${pending === 1 ? "effect" : "effects"} to settle`, drift.data && "Connector drift"].filter(Boolean).join(" and ") || "Nothing needs you now"}</p>
          </Panel>
        )}</Loaded>
      </div>
      <MoveTask project={project} />
      <Loaded query={recent}>{({ items }) => (
        <Panel title="Latest decisions" actions={<LinkButton weight="tertiary" href={hrefTo("audit", project.id)}>See all</LinkButton>}>
          {items.length === 0 ? <p className="muted">No decisions yet. They appear here when someone moves work through NOMOS.</p> : (
            <ul className="list">
              {items.map((e) => (
                <li key={e.id}><div>{e.summary}<div className="muted small">{e.actor} · <When at={e.at} /></div></div><Result event={e} /></li>
              ))}
            </ul>
          )}
        </Panel>
      )}</Loaded>
    </div>
  );
}
