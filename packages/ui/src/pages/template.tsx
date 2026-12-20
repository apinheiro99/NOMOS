import { useMutation, useQueries, useQueryClient } from "@tanstack/react-query";
import { ProjectTemplate, released, type StoredTemplate } from "@nomos/shared";
import { useState, type FormEvent } from "react";
import { keys, useApi, useDefaultWorkflow, useProjects, useTemplate } from "../api/context.ts";
import { isConflict } from "../api/nomos-api.ts";
import { useToast } from "../components/toast.tsx";
import { Button, Field, Loaded, Panel, messageOf } from "../components/ui.tsx";
import { newId } from "../new-id.ts";

const LISTS = {
  epicStatuses: "Epic statuses", issueStatuses: "Issue statuses",
  issueTypes: "Issue types", priorities: "Priorities", severities: "Severities",
} as const;
type ListName = keyof typeof LISTS;
type Item = { id: string; name: string; color: string; closed?: boolean };
const MODULES = { backlog: "Backlog", kanban: "Kanban", epics: "Epics", issues: "Issues", wiki: "Wiki" } as const;

export function TemplatePanel() {
  const query = useTemplate();
  const [editing, setEditing] = useState(false);
  return (
    <Panel title="Project template" actions={!editing && query.data && <Button onClick={() => setEditing(true)}>Edit template</Button>}>
      <Loaded query={query}>{(stored) => editing
        ? <TemplateForm key={stored.revision} stored={stored} onDone={() => setEditing(false)} />
        : (
          <>
            <DefaultWorkflowField />
            <p className="muted">Every new project is born with these lists and actors. Its workflow is the one chosen above. Changing this never changes a project that exists.</p>
            <ul className="chips" aria-label="Actors">
              {stored.template.actors.map((a) => <li key={a.id}>{a.name}</li>)}
            </ul>
          </>
        )}</Loaded>
    </Panel>
  );
}

function TemplateForm({ stored, onDone }: { stored: StoredTemplate; onDone: () => void }) {
  const api = useApi();
  const queries = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState(stored.template);
  const [list, setList] = useState<ListName>("epicStatuses");
  const save = useMutation({
    mutationFn: (template: ProjectTemplate) => api.template.save({ revision: stored.revision, template }),
    onSuccess: (saved) => {
      queries.setQueryData(keys.template, saved);
      toast("Template saved");
      onDone();
    },
    onError: (error) => {
      if (isConflict(error)) void queries.invalidateQueries({ queryKey: keys.template });
      toast(messageOf(error));
    },
  });
  const parsed = ProjectTemplate.safeParse(form);
  const items: Item[] = form[list];
  const put = (next: Item[]) => setForm({ ...form, [list]: next } as ProjectTemplate);
  const change = (id: string, patch: Partial<Item>) => put(items.map((i) => (i.id === id ? { ...i, ...patch } : i)));
  const add = () => put([...items, { ...items[0], id: newId(), name: "", ...("closed" in items[0] ? { closed: false } : {}) }]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (parsed.success) save.mutate(parsed.data);
  };

  return (
    <form className="stack" onSubmit={submit} noValidate>
      <fieldset className="fieldset">
        <legend>Modules</legend>
        <div className="row">
          {Object.entries(MODULES).map(([id, label]) => (
            <label key={id} className="check"><input type="checkbox" checked={form.modules[id as keyof typeof MODULES]} onChange={(e) => setForm({ ...form, modules: { ...form.modules, [id]: e.target.checked } })} />{label}</label>
          ))}
        </div>
      </fieldset>
      <Field label="List">{(c) => <select {...c} value={list} onChange={(e) => setList(e.target.value as ListName)}>{Object.entries(LISTS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>}</Field>
      <ul className="list" aria-label={LISTS[list]}>
        {items.map((item, i) => (
          <li key={item.id}>
            <input aria-label={`Name ${i + 1}`} maxLength={60} value={item.name} onChange={(e) => change(item.id, { name: e.target.value })} />
            <input type="color" aria-label={`Color of ${item.name || i + 1}`} value={item.color} onChange={(e) => change(item.id, { color: e.target.value })} />
            {item.closed !== undefined && <label className="check"><input type="checkbox" checked={item.closed} onChange={(e) => change(item.id, { closed: e.target.checked })} />Closed<span className="sr-only"> {item.name}</span></label>}
            <Button weight="tertiary" aria-label={`Remove ${item.name || i + 1}`} disabled={items.length === 1} onClick={() => put(items.filter((x) => x.id !== item.id))}>Remove</Button>
          </li>
        ))}
      </ul>
      <div className="row"><Button onClick={add}>+ {LISTS[list]}</Button></div>
      <fieldset className="fieldset">
        <legend>Account in Taiga of each actor</legend>
        <p className="muted small">An actor with an account becomes a member of every new project. Leave it empty to use the account NOMOS connects with.</p>
        <div className="grid">
          {form.actors.map((a) => (
            <Field key={a.id} label={a.name}>{(c) => <input {...c} autoComplete="off" maxLength={60} value={a.account ?? ""} onChange={(e) => setForm({ ...form, actors: form.actors.map((x) => (x.id === a.id ? { ...x, account: e.target.value || null } : x)) })} />}</Field>
          ))}
        </div>
      </fieldset>
      {!parsed.success && <p role="alert">{parsed.error.issues[0].message}</p>}
      <div className="row">
        <Button type="submit" weight="primary" disabled={!parsed.success || save.isPending}>{save.isPending ? "Saving…" : "Save template"}</Button>
        <Button onClick={onDone}>Cancel</Button>
      </div>
    </form>
  );
}

/** The published version new projects are born with; none chosen, the one that ships with NOMOS. */
function DefaultWorkflowField() {
  const api = useApi();
  const queries = useQueryClient();
  const toast = useToast();
  const chosen = useDefaultWorkflow();
  const projects = useProjects().data ?? [];
  const versions = useQueries({ queries: projects.map((p) => ({ queryKey: keys.versions(p.id), queryFn: () => api.workflows.versions(p.id) })) });
  const choose = useMutation({
    mutationFn: (value: string) => { const [id, number] = value.split(":"); return value ? api.workflows.setDefault(id, Number(number)) : api.workflows.clearDefault(); },
    onSuccess: async () => {
      await queries.invalidateQueries({ queryKey: keys.defaultWorkflow });
      toast("Workflow of new projects saved");
    },
    onError: (error) => toast(messageOf(error)),
  });
  return (
    <Field label="Workflow of every new project">{(c) => (
      <select {...c} value={chosen.data ? `${chosen.data.projectId}:${chosen.data.number}` : ""} onChange={(e) => choose.mutate(e.target.value)}>
        <option value="">NOMOS default</option>
        {projects.map((p, i) => released(versions[i].data ?? []).map((v) => <option key={`${p.id}:${v.number}`} value={`${p.id}:${v.number}`}>{p.name} v{v.release}</option>))}
      </select>
    )}</Field>
  );
}
