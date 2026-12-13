import { useMutation, useQueryClient } from "@tanstack/react-query";
import { diffWorkflows, hasErrors, validateWorkflow, type Project, type WorkflowVersion } from "@nomos/shared";
import { useState } from "react";
import { keys, useActors, useApi, useDefaultWorkflow, useStatuses, useStoryStatuses, useVersions } from "../api/context.ts";
import { ActivateButton, ChangeList } from "../components/activation.tsx";
import { useToast } from "../components/toast.tsx";
import { Dialog } from "../components/dialog.tsx";
import { Badge, Button, Field, Loaded, Panel, When, messageOf } from "../components/ui.tsx";
import { hrefTo, navigate } from "../router.ts";

const TONE = { draft: "accent", active: "ok", archived: "neutral" } as const;

const limitOf = ({ document: { settings: { maxActiveTasks: max } } }: WorkflowVersion) => (max === null ? "no limit of active cards" : `up to ${max} active ${max === 1 ? "card" : "cards"}`);
const titleOf = (v: WorkflowVersion) => (v.name ? `v${v.number} ${v.name}` : `v${v.number}`);

export function Versions({ project }: { project: Project }) {
  const api = useApi();
  const queries = useQueryClient();
  const toast = useToast();
  const versions = useVersions(project.id);
  const actors = useActors(project.id);
  const statuses = useStatuses(project.id);
  const chosen = useDefaultWorkflow();
  const choose = useMutation({
    mutationFn: (number: number | null) => (number === null ? api.workflows.clearDefault() : api.workflows.setDefault(project.id, number)),
    onSuccess: async (now) => {
      await Promise.all([keys.defaultWorkflow, keys.audit(project.id)].map((queryKey) => queries.invalidateQueries({ queryKey })));
      toast(now ? `New projects are born with v${now.number}` : "New projects are born with the workflow of NOMOS");
    },
    onError: (error) => toast(messageOf(error)),
  });
  const isDefault = (v: WorkflowVersion) => chosen.data?.projectId === project.id && chosen.data.number === v.number;
  const storyStatuses = useStoryStatuses(project.id);
  const [changing, setChanging] = useState<{ what: "name" | "delete"; version: WorkflowVersion } | null>(null);
  const edit = useMutation({
    mutationFn: (v: WorkflowVersion) => api.workflows.createDraft(project.id, v.document, v.number),
    onSuccess: async (created, from) => {
      await queries.invalidateQueries({ queryKey: keys.versions(project.id) });
      toast(`Draft v${created.number} created from v${from.number}`);
      navigate("workflow", project.id, created.number);
    },
    onError: (error) => toast(messageOf(error)),
  });
  const canActivate = (v: WorkflowVersion) => actors.data && statuses.data && storyStatuses.data && !hasErrors(validateWorkflow(v.document, {
    capabilities: project.capabilities, statuses: statuses.data.map((s) => s.id), storyStatuses: storyStatuses.data.map((s) => s.id), actors: actors.data.actors.map((a) => a.id),
  }));

  return (
    <Loaded query={versions}>{(list) => (
      <>
        <Panel title="Versions">
          <ul className="list" aria-label="Versions">
            {list.map((v) => (
              <li key={v.number}>
                <div>
                  <strong>{titleOf(v)}</strong>{v.basedOn && <span className="muted"> from v{v.basedOn}</span>}
                  <div className="muted small">{v.author} · {v.activatedAt ? <>activated <When at={v.activatedAt} /></> : <>saved <When at={v.updatedAt} /></>} · {limitOf(v)}</div>
                </div>
                <Badge tone={TONE[v.status]}>{v.status}</Badge>
                {isDefault(v) && <Badge tone="accent">default for new projects</Badge>}
                {v.status !== "draft" && (
                  <Button weight="tertiary" disabled={choose.isPending} onClick={() => choose.mutate(isDefault(v) ? null : v.number)}>{isDefault(v) ? "Stop using as default" : "Set as default"}<span className="sr-only"> v{v.number}</span></Button>
                )}
                {v.status === "draft" ? (
                  <>
                    <a className="button tertiary" href={hrefTo("workflow", project.id, v.number)}>Edit<span className="sr-only"> v{v.number}</span></a>
                    {canActivate(v) ? <ActivateButton project={project} version={v.number} /> : <span className="muted small">Fix its problems to activate</span>}
                  </>
                ) : <Button weight="tertiary" disabled={edit.isPending} onClick={() => edit.mutate(v)}>Edit as new draft<span className="sr-only"> from v{v.number}</span></Button>}
                <Button weight="tertiary" onClick={() => setChanging({ what: "name", version: v })}>Rename<span className="sr-only"> v{v.number}</span></Button>
                {v.status === "draft" && list.length > 1 && <Button weight="tertiary" onClick={() => setChanging({ what: "delete", version: v })}>Delete<span className="sr-only"> v{v.number}</span></Button>}
              </li>
            ))}
          </ul>
        </Panel>
        {list.length > 1 && <Compare list={list} />}
        {changing?.what === "name" && <RenameDialog project={project} version={changing.version} onClose={() => setChanging(null)} />}
        {changing?.what === "delete" && <DeleteDialog project={project} version={changing.version} onClose={() => setChanging(null)} />}
      </>
    )}</Loaded>
  );
}

type ChangeProps = { project: Project; version: WorkflowVersion; onClose: () => void };

/** Runs the change, reads what it touched again and closes. */
function useChange({ project, onClose }: ChangeProps, run: () => Promise<WorkflowVersion>, done: (v: WorkflowVersion) => string) {
  const queries = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: run,
    onSuccess: async (v) => {
      await Promise.all([keys.versions(project.id), keys.audit(project.id)].map((queryKey) => queries.invalidateQueries({ queryKey })));
      toast(done(v));
      onClose();
    },
  });
}

function RenameDialog(props: ChangeProps) {
  const { project, version, onClose } = props;
  const api = useApi();
  const [name, setName] = useState(version.name ?? "");
  const rename = useChange(props, () => api.workflows.rename(project.id, version.number, name), (v) => (v.name ? `v${v.number} is now ${v.name}` : `v${v.number} has no name`));
  return (
    <Dialog title={`Rename v${version.number}`} onClose={onClose}>
      <form className="body" onSubmit={(e) => { e.preventDefault(); rename.mutate(); }}>
        <Field label="Name">{(c) => <input {...c} value={name} maxLength={60} placeholder="No name" onChange={(e) => setName(e.target.value)} />}</Field>
        {rename.isError && <p role="alert">{messageOf(rename.error)}</p>}
        <footer>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" weight="primary" disabled={rename.isPending}>Save name</Button>
        </footer>
      </form>
    </Dialog>
  );
}

function DeleteDialog(props: ChangeProps) {
  const { project, version, onClose } = props;
  const api = useApi();
  const remove = useChange(props, () => api.workflows.deleteDraft(project.id, version.number), (v) => `Draft v${v.number} deleted`);
  return (
    <Dialog title={`Delete draft ${titleOf(version)}?`} onClose={onClose}>
      <div className="body">
        <p>The draft is gone for good and its number is not used again. The version in force does not change.</p>
        {remove.isError && <p role="alert">{messageOf(remove.error)}</p>}
        <footer>
          <Button onClick={onClose}>Cancel</Button>
          <Button weight="primary" disabled={remove.isPending} onClick={() => remove.mutate()}>Delete draft</Button>
        </footer>
      </div>
    </Dialog>
  );
}

function Compare({ list }: { list: readonly WorkflowVersion[] }) {
  const [chosen, setChosen] = useState<{ from?: number; to?: number }>({});
  const find = (number: number | undefined, fallback: WorkflowVersion) => list.find((v) => v.number === number) ?? fallback;
  const to = find(chosen.to, list[0]);
  const from = find(chosen.from, list.find((v) => v.status === "active" && v !== list[0]) ?? list[1]);
  const options = list.map((v) => <option key={v.number} value={v.number}>{titleOf(v)} ({v.status})</option>);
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
