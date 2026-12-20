import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Actor, ExecutionType, ItemType, Permission, type ActorDirectory, type Project } from "@nomos/shared";
import { useState, type FormEvent } from "react";
import { keys, useActors, useApi } from "../api/context.ts";
import { isConflict } from "../api/nomos-api.ts";
import { Dialog } from "../components/dialog.tsx";
import { useToast } from "../components/toast.tsx";
import { Badge, Button, Field, Loaded, Panel, messageOf } from "../components/ui.tsx";
import { newId } from "../new-id.ts";

const PERMISSION = {
  read: "Read: see projects, workflows and decisions",
  execute: "Execute: ask for governed moves",
  administrator: "Administrator: change actors, change and activate workflows",
} as const satisfies Record<Permission, string>;
const EXECUTION = {
  Implementation: "code and tests",
  Investigation: "research, audit or design",
  Documentation: "writes documents",
  Operation: "runs, deploys or configures",
} as const satisfies Record<ExecutionType, string>;
const ITEM = { story: "Stories", task: "Tasks", issue: "Issues" } as const satisfies Record<ItemType, string>;

/** Epics have no default actor yet: shown as not working, nothing is saved. */
function EpicDefault({ actors }: { actors: Actor[] }) {
  return (
    <div className="soon-field" title="Soon">
      <Field label="Epics">{(c) => <select {...c}><option value="">Nobody</option><option>Anyone</option>{actors.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>}</Field>
    </div>
  );
}

export function Actors({ project }: { project: Project }) {
  return <Loaded query={useActors(project.id)}>{(directory) => <Directory project={project} directory={directory} />}</Loaded>;
}

function Directory({ project, directory }: { project: Project; directory: ActorDirectory }) {
  const api = useApi();
  const queries = useQueryClient();
  const toast = useToast();
  const [editing, setEditing] = useState<Actor | null>(null);
  const [removing, setRemoving] = useState<Actor | null>(null);
  const save = useMutation({
    mutationFn: (next: ActorDirectory) => api.actors.save(project.id, next),
    onSuccess: async (saved) => {
      await queries.cancelQueries({ queryKey: keys.actors(project.id) });
      queries.setQueryData(keys.actors(project.id), saved);
      void queries.invalidateQueries({ queryKey: keys.audit(project.id) });
      setEditing(null);
      setRemoving(null);
      toast("Actors saved");
    },
    onError: (error) => {
      // Show the current list at once: whoever edits next starts from the truth.
      if (isConflict(error)) void queries.invalidateQueries({ queryKey: keys.actors(project.id) });
      toast(messageOf(error));
    },
  });
  const put = (actor: Actor) => save.mutate({
    ...directory,
    actors: directory.actors.some((a) => a.id === actor.id) ? directory.actors.map((a) => (a.id === actor.id ? actor : a)) : [...directory.actors, actor],
  });
  const remove = (id: string) => {
    const without = (value: string | null) => (value === id ? null : value);
    const { story, task, issue } = directory.defaults;
    save.mutate({
      ...directory, actors: directory.actors.filter((a) => a.id !== id), defaults: { story: without(story), task: without(task), issue: without(issue) },
      executionDefaults: Object.fromEntries(ExecutionType.options.map((t) => [t, without(directory.executionDefaults[t])])) as ActorDirectory["executionDefaults"],
    });
  };

  return (
    <>
      <Panel title="People and agents" actions={<Button weight="primary" onClick={() => setEditing({ id: newId(), name: "", kind: "agent", account: "", permissions: ["read", "execute"] })}>+ Actor</Button>}>
        <ul className="list">
          {directory.actors.map((a) => (
            <li key={a.id}>
              <div><strong>{a.name}</strong><div className="muted small">{a.kind === "agent" ? "Agent" : "Person"} · account {a.account}</div></div>
              {Permission.options.filter((p) => a.permissions.includes(p)).map((p) => <Badge key={p} tone={p === "administrator" ? "accent" : "neutral"}>{p}</Badge>)}
              <Button weight="tertiary" aria-label={`Edit ${a.name}`} onClick={() => setEditing(a)}>Edit</Button>
              <Button weight="tertiary" aria-label={`Remove ${a.name}`} onClick={() => setRemoving(a)}>Remove</Button>
            </li>
          ))}
        </ul>
      </Panel>
      <Panel title="Who creates each type of item">
        <div className="stack">
          <p className="muted">Who creates the item is its first assignee. "Assign to: project default" uses it too.</p>
          <div className="cols">
            <EpicDefault actors={directory.actors} />
            {ItemType.options.map((type) => (
              <Field key={type} label={ITEM[type]}>{(c) => (
                <select {...c} disabled={save.isPending} value={directory.defaults[type] ?? ""} onChange={(e) => save.mutate({ ...directory, defaults: { ...directory.defaults, [type]: e.target.value || null } })}>
                  <option value="">Nobody</option>
                  <option className="soon-option" disabled>Anyone (soon)</option>
                  {directory.actors.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              )}</Field>
            ))}
          </div>
        </div>
      </Panel>
      <Panel title="Who does a Task, by Execution Type">
        <div className="stack">
          <p className="muted">Nobody here: the Task goes to the actor of Tasks above.</p>
          <div className="cols">
            {ExecutionType.options.map((type) => (
              <Field key={type} label={`${type}: ${EXECUTION[type]}`}>{(c) => (
                <select {...c} disabled={save.isPending} value={directory.executionDefaults[type] ?? ""} onChange={(e) => save.mutate({ ...directory, executionDefaults: { ...directory.executionDefaults, [type]: e.target.value || null } })}>
                  <option value="">Nobody</option>
                  {directory.actors.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              )}</Field>
            ))}
          </div>
        </div>
      </Panel>
      {editing && <ActorDialog actor={editing} saving={save.isPending} onSave={put} onClose={() => setEditing(null)} />}
      {removing && (
        <Dialog title={`Remove ${removing.name}?`} onClose={() => setRemoving(null)}>
          <div className="body">
            <p>They stop being a default actor. Transitions that assign work to them show up as a problem in the editor. Past decisions stay in Audit.</p>
            <footer>
              <Button autoFocus onClick={() => setRemoving(null)}>Cancel</Button>
              <Button weight="destructive" disabled={save.isPending} onClick={() => remove(removing.id)}>Remove actor</Button>
            </footer>
          </div>
        </Dialog>
      )}
    </>
  );
}

function ActorDialog({ actor, saving, onSave, onClose }: { actor: Actor; saving: boolean; onSave: (actor: Actor) => void; onClose: () => void }) {
  const [form, setForm] = useState(actor);
  const [submitted, setSubmitted] = useState(false);
  const missing = (value: string, message: string) => (submitted && !value.trim() ? message : undefined);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    const parsed = Actor.safeParse(form);
    if (parsed.success) onSave(parsed.data);
  };
  const toggle = (p: Permission, on: boolean) => setForm({ ...form, permissions: Permission.options.filter((x) => (x === p ? on : form.permissions.includes(x))) });
  return (
    <Dialog title={actor.name ? `Edit ${actor.name}` : "Add actor"} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <Field label="Name" error={missing(form.name, "Give the actor a name")}>{(c) => <input {...c} autoFocus maxLength={60} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />}</Field>
        <Field label="Type">{(c) => <select {...c} value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as Actor["kind"] })}><option value="person">Person</option><option value="agent">Agent</option></select>}</Field>
        <Field label="Account in Taiga" error={missing(form.account, "Enter the account this actor uses in Taiga")}>{(c) => <input {...c} maxLength={60} value={form.account} onChange={(e) => setForm({ ...form, account: e.target.value })} />}</Field>
        <fieldset className="fieldset">
          <legend>Permissions</legend>
          {Permission.options.map((p) => <label key={p} className="check"><input type="checkbox" checked={form.permissions.includes(p)} onChange={(e) => toggle(p, e.target.checked)} />{PERMISSION[p]}</label>)}
        </fieldset>
        <footer><Button onClick={onClose}>Cancel</Button><Button type="submit" weight="primary" disabled={saving}>Save actor</Button></footer>
      </form>
    </Dialog>
  );
}
