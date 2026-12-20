import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Actor, ExecutionType, ItemType, NewAgentToken, type ActorDirectory, type AgentToken, type Project } from "@nomos/shared";
import { useState, type FormEvent } from "react";
import { keys, useActors, useAgents, useApi, useSystem } from "../api/context.ts";
import { isConflict } from "../api/nomos-api.ts";
import { PermissionPills } from "../components/permission-pills.tsx";
import { ConfirmDialog, Dialog } from "../components/dialog.tsx";
import { useToast } from "../components/toast.tsx";
import { ActorOptions, Button, Field, Loaded, Panel, When, messageOf, DeleteButton } from "../components/ui.tsx";
import { newId } from "../new-id.ts";
import { CreatedToken, LoginDialog, RevokeDialog, TokenDialog } from "./agents.tsx";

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
      <Field label="Epics">{(c) => <select {...c}><option value="">Nobody</option><option>Anyone</option><ActorOptions actors={actors} /></select>}</Field>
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
  const agents = useAgents().data ?? [];
  const connectorAccount = useSystem().data?.connector.username ?? null;
  const [adding, setAdding] = useState<"choose" | "new" | null>(null);
  const [renaming, setRenaming] = useState<AgentToken | null>(null);
  const [logging, setLogging] = useState<AgentToken | null>(null);
  const [revoking, setRevoking] = useState<AgentToken | null>(null);
  const tokenOf = (a: Actor) => (a.kind === "agent" ? agents.find((x) => x.name.toLowerCase() === a.name.toLowerCase()) : undefined);
  const available = agents.filter((x) => !directory.actors.some((a) => a.name.toLowerCase() === x.name.toLowerCase()));
  const join = (agent: { name: string; account?: string | null }) => {
    setAdding(null);
    setEditing({ id: newId(), name: agent.name, kind: "agent", account: agent.account ?? connectorAccount ?? agent.name, permissions: ["read", "execute"] });
  };
  const giveToken = useMutation({ mutationFn: (name: string) => api.agents.create(name), onSuccess: () => queries.invalidateQueries({ queryKey: keys.agents }), onError: (error) => toast(messageOf(error)) });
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
      <Panel title="People and agents" actions={<div className="row">
        <Button onClick={() => setEditing({ id: newId(), name: "", kind: "person", account: "", permissions: ["read", "execute"] })}>+ Person</Button>
        <Button weight="primary" onClick={() => setAdding("choose")}>+ Agent</Button>
      </div>}>
        {(["agent", "person"] as const).map((kind) => (
          <div key={kind}>
            <h3 className="small muted">{kind === "agent" ? "Agents" : "People"}</h3>
            <ul className="actors">
              {directory.actors.filter((a) => a.kind === kind).map((a) => {
                const token = tokenOf(a);
                return (
                  <li key={a.id}>
                    <div><strong>{a.name}</strong><div className="muted small">{a.kind === "person" ? `Person · account ${a.account}` : <>Agent · account {token?.account ?? a.account} · {token ? <>token created <When at={token.createdAt} /></> : "no token"}</>}</div></div>
                    <PermissionPills of={a.name} value={a.permissions} disabled={save.isPending} onChange={(permissions) => put({ ...a, permissions })} />
                    <div className="actions">
                      {a.kind === "person" && <Button weight="tertiary" aria-label={`Edit ${a.name}`} onClick={() => setEditing(a)}>Edit</Button>}
                      {token && <>
                        {api.agents.rename && <Button weight="tertiary" aria-label={`Rename ${a.name}`} onClick={() => setRenaming(token)}>Rename</Button>}
                        <Button weight="tertiary" aria-label={`Login of ${a.name}`} onClick={() => setLogging(token)}>Login</Button>
                        <Button weight="tertiary" aria-label={`Revoke token of ${a.name}`} onClick={() => setRevoking(token)}>Revoke token</Button>
                      </>}
                      {!token && a.kind === "agent" && <Button weight="tertiary" aria-label={`New token for ${a.name}`} disabled={giveToken.isPending} onClick={() => giveToken.mutate(a.name)}>New token</Button>}
                      <DeleteButton label={`Remove ${a.name}`} title={`Remove ${a.name} from this project`} onClick={() => setRemoving(a)} />
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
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
                  <ActorOptions actors={directory.actors} />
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
                  <ActorOptions actors={directory.actors} />
                </select>
              )}</Field>
            ))}
          </div>
        </div>
      </Panel>
      {editing && <ActorDialog actor={editing} saving={save.isPending} onSave={put} onClose={() => setEditing(null)} />}
      {adding === "choose" && (
        <Dialog title="Add an agent" onClose={() => setAdding(null)}>
          <div className="body">
            {available.length === 0 ? <p className="muted">Every agent already takes part in this project.</p> : (
              <ul className="list" aria-label="Agents not in this project">
                {available.map((x) => <li key={x.id}><strong>{x.name}</strong><Button aria-label={`Add ${x.name}`} onClick={() => join(x)}>Add</Button></li>)}
              </ul>
            )}
            <footer><Button onClick={() => setAdding(null)}>Cancel</Button><Button weight="primary" onClick={() => setAdding("new")}>New agent</Button></footer>
          </div>
        </Dialog>
      )}
      {adding === "new" && <TokenDialog onClose={(created) => (created ? join({ name: created.name }) : setAdding(null))} />}
      {/* Shown once, then gone: the token of an agent that had none. */}
      {giveToken.data && <CreatedToken {...giveToken.data} onClose={giveToken.reset} />}
      {renaming && <RenameDialog agent={renaming} onClose={() => setRenaming(null)} />}
      {logging && <LoginDialog agent={logging} onClose={() => setLogging(null)} />}
      {revoking && <RevokeDialog agent={revoking} onClose={() => setRevoking(null)} />}
      {removing && (
        <ConfirmDialog title={`Remove ${removing.name}?`} action="Remove actor" disabled={save.isPending} onConfirm={() => remove(removing.id)} onClose={() => setRemoving(null)}>
          <p>Only from this project{tokenOf(removing) ? ": the agent and its token stay" : ""}. They stop being a default actor here. Transitions that assign work to them show up as a problem in the editor. Past decisions stay in Audit.</p>
        </ConfirmDialog>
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
  return (
    <Dialog title={actor.kind === "agent" ? `${actor.name} in this project` : actor.name ? `Edit ${actor.name}` : "Add person"} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        {actor.kind === "person" && <>
          <Field label="Name" error={missing(form.name, "Give the actor a name")}>{(c) => <input {...c} autoFocus maxLength={60} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />}</Field>
          <Field label="Account in Taiga" error={missing(form.account, "Enter the account this actor uses in Taiga")}>{(c) => <input {...c} maxLength={60} value={form.account} onChange={(e) => setForm({ ...form, account: e.target.value })} />}</Field>
        </>}
        <fieldset className="fieldset">
          <legend>Permissions</legend>
          <PermissionPills of={form.name} value={form.permissions} onChange={(permissions) => setForm({ ...form, permissions })} />
        </fieldset>
        <footer><Button onClick={onClose}>Cancel</Button><Button type="submit" weight="primary" disabled={saving}>Save actor</Button></footer>
      </form>
    </Dialog>
  );
}

function RenameDialog({ agent, onClose }: { agent: AgentToken; onClose: () => void }) {
  const api = useApi();
  const queries = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState(agent.name);
  const rename = useMutation({
    mutationFn: () => api.agents.rename!(agent.id, name),
    onSuccess: async () => { await queries.invalidateQueries(); toast("Agent renamed"); onClose(); },
  });
  return (
    <Dialog title={`Rename ${agent.name}`} onClose={onClose}>
      <form noValidate onSubmit={(e) => { e.preventDefault(); if (NewAgentToken.safeParse({ name }).success) rename.mutate(); }}>
        <Field label="Name">{(c) => <input {...c} autoFocus maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
        <p>The new name applies to all projects.</p>
        {rename.isError && <p role="alert">{messageOf(rename.error)}</p>}
        <footer><Button onClick={onClose}>Cancel</Button><Button type="submit" weight="primary" disabled={rename.isPending}>Rename</Button></footer>
      </form>
    </Dialog>
  );
}
