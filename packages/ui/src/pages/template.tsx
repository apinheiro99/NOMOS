import { useMutation, useQueryClient } from "@tanstack/react-query";
import { DEFAULT_ACTOR, ProjectTemplate, type StoredTemplate } from "@nomos/shared";
import { useState, type FormEvent } from "react";
import { keys, useApi, useTemplate } from "../api/context.ts";
import { isConflict } from "../api/nomos-api.ts";
import { useToast } from "../components/toast.tsx";
import { Button, Field, Loaded, Panel, messageOf } from "../components/ui.tsx";
import { newId } from "../new-id.ts";

const LISTS = {
  taskStatuses: "Task statuses", storyStatuses: "Story statuses", epicStatuses: "Epic statuses", issueStatuses: "Issue statuses",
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
            <p className="muted">Every new project is born like this. Changing it never changes a project that exists.</p>
            <ul className="chips" aria-label="Task statuses">
              {stored.template.taskStatuses.map((s) => <li key={s.id}><span className="swatch" style={{ background: s.color }} />{s.name}</li>)}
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
  const [list, setList] = useState<ListName>("taskStatuses");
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
  const put = (next: Item[]) => {
    const ids = new Set(next.map((i) => i.id));
    const inside = (t: { from: string; to: string }) => ids.has(t.from) && ids.has(t.to);
    const transitions = list === "taskStatuses" ? form.transitions.filter(inside) : form.transitions;
    const storyTransitions = list === "storyStatuses" ? form.storyTransitions.filter(inside) : form.storyTransitions;
    setForm({ ...form, [list]: next, transitions, storyTransitions } as ProjectTemplate);
  };
  const change = (id: string, patch: Partial<Item>) => put(items.map((i) => (i.id === id ? { ...i, ...patch } : i)));
  const add = () => put([...items, { ...items[0], id: newId(), name: "", ...(list === "taskStatuses" ? { active: false, x: 40, y: 560 } : list === "storyStatuses" ? { active: false, x: 40, y: 1080 } : {}), ...("closed" in items[0] ? { closed: false } : {}) }]);
  const name = (id: string) => form.taskStatuses.find((s) => s.id === id)?.name ?? id;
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
      <div className="row"><Button onClick={add}>Add to {LISTS[list].toLowerCase()}</Button></div>
      <fieldset className="fieldset">
        <legend>Card sections</legend>
        <p className="muted small">Every card is written with these sections, in this order. Agents read them before creating a card.</p>
        <ul className="list" aria-label="Card sections">
          {form.cardSections.map((section, i) => (
            <li key={i}>
              <input aria-label={`Card section ${i + 1}`} maxLength={60} value={section} onChange={(e) => setForm({ ...form, cardSections: form.cardSections.map((x, j) => (j === i ? e.target.value : x)) })} />
              <Button weight="tertiary" aria-label={`Remove card section ${section || i + 1}`} disabled={form.cardSections.length === 1} onClick={() => setForm({ ...form, cardSections: form.cardSections.filter((_, j) => j !== i) })}>Remove</Button>
            </li>
          ))}
        </ul>
        <div className="row"><Button onClick={() => setForm({ ...form, cardSections: [...form.cardSections, ""] })}>Add card section</Button></div>
      </fieldset>
      <fieldset className="fieldset">
        <legend>Account in Taiga of each actor</legend>
        <p className="muted small">An actor with an account becomes a member of every new project. Leave it empty to use the account NOMOS connects with.</p>
        <div className="grid">
          {form.actors.map((a) => (
            <Field key={a.id} label={a.name}>{(c) => <input {...c} autoComplete="off" maxLength={60} value={a.account ?? ""} onChange={(e) => setForm({ ...form, actors: form.actors.map((x) => (x.id === a.id ? { ...x, account: e.target.value || null } : x)) })} />}</Field>
          ))}
        </div>
      </fieldset>
      <fieldset className="fieldset">
        <legend>Who receives the card</legend>
        <p className="muted small">The move gives the card to this actor. Nobody changes keeps who has it.</p>
        <div className="grid">
          {form.transitions.map((t, i) => (
            <Field key={`${t.from}-${t.to}`} label={`${name(t.from)} → ${name(t.to)}`}>{(c) => (
              <select {...c} value={t.receiver ?? ""} onChange={(e) => setForm({ ...form, transitions: form.transitions.map((x, j) => (j === i ? { ...x, receiver: e.target.value || null } : x)) })}>
                <option value="">Nobody changes</option>
                <option value={DEFAULT_ACTOR}>Project default</option>
                {form.actors.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            )}</Field>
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
