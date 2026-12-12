import { useMutation, useQueryClient } from "@tanstack/react-query";
import { diffWorkflows, hasErrors, validateWorkflow, type Project, type WorkflowVersion } from "@nomos/shared";
import { useState } from "react";
import { keys, useActors, useApi, useVersions } from "../api/context.ts";
import { ActivateButton, ChangeList } from "../components/activation.tsx";
import { useToast } from "../components/toast.tsx";
import { Badge, Button, Field, Loaded, Panel, When, messageOf } from "../components/ui.tsx";
import { hrefTo } from "../router.ts";
import { currentDraft } from "../workflow/current-draft.ts";

const TONE = { draft: "accent", active: "ok", archived: "neutral" } as const;

export function Versions({ project }: { project: Project }) {
  const api = useApi();
  const queries = useQueryClient();
  const toast = useToast();
  const versions = useVersions(project.id);
  const actors = useActors(project.id);
  const restore = useMutation({
    mutationFn: (v: WorkflowVersion) => api.workflows.createDraft(project.id, v.document, v.number),
    onSuccess: async (created, from) => {
      await queries.invalidateQueries({ queryKey: keys.versions(project.id) });
      toast(`Draft v${created.number} created from v${from.number}`);
    },
    onError: (error) => toast(messageOf(error)),
  });
  const canActivate = (v: WorkflowVersion) => actors.data && !hasErrors(validateWorkflow(v.document, {
    capabilities: project.capabilities, statuses: project.statuses.map((s) => s.id), actors: actors.data.actors.map((a) => a.id),
  }));

  return (
    <Loaded query={versions}>{(list) => {
      const draft = currentDraft(list);
      return (
        <>
          <Panel title="Versions">
            <ul className="list" aria-label="Versions">
              {list.map((v) => (
                <li key={v.number}>
                  <div>
                    <strong>v{v.number}</strong>{v.basedOn && <span className="muted"> from v{v.basedOn}</span>}
                    <div className="muted small">{v.author} · {v.activatedAt ? <>activated <When at={v.activatedAt} /></> : <>saved <When at={v.updatedAt} /></>}</div>
                  </div>
                  <Badge tone={TONE[v.status]}>{v.status}</Badge>
                  {v === draft ? (
                    <>
                      <a className="button tertiary" href={hrefTo("workflow", project.id)}>Edit</a>
                      {canActivate(v) ? <ActivateButton project={project} version={v.number} /> : <span className="muted small">Fix its problems to activate</span>}
                    </>
                  ) : <Button weight="tertiary" disabled={restore.isPending} onClick={() => restore.mutate(v)}>Restore as new draft<span className="sr-only"> from v{v.number}</span></Button>}
                </li>
              ))}
            </ul>
          </Panel>
          {list.length > 1 && <Compare list={list} />}
        </>
      );
    }}</Loaded>
  );
}

function Compare({ list }: { list: readonly WorkflowVersion[] }) {
  const [chosen, setChosen] = useState<{ from?: number; to?: number }>({});
  const find = (number: number | undefined, fallback: WorkflowVersion) => list.find((v) => v.number === number) ?? fallback;
  const to = find(chosen.to, list[0]);
  const from = find(chosen.from, list.find((v) => v.status === "active" && v !== list[0]) ?? list[1]);
  const options = list.map((v) => <option key={v.number} value={v.number}>v{v.number} ({v.status})</option>);
  return (
    <Panel title="Compare">
      <div className="stack">
        <div className="grid">
          <Field label="From">{(c) => <select {...c} value={from.number} onChange={(e) => setChosen({ ...chosen, from: Number(e.target.value) })}>{options}</select>}</Field>
          <Field label="To">{(c) => <select {...c} value={to.number} onChange={(e) => setChosen({ ...chosen, to: Number(e.target.value) })}>{options}</select>}</Field>
        </div>
        <ChangeList changes={diffWorkflows(from.document, to.document)} />
      </div>
    </Panel>
  );
}
