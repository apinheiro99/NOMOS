import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ExecutionType, type Actor, type ActorDirectory, type AgentToken, type Project } from "@nomos/shared";
import { useState } from "react";
import { keys, useActors, useAgents, useApi } from "../api/context.ts";
import { isConflict } from "../api/nomos-api.ts";
import { PermissionPills } from "../components/permission-pills.tsx";
import { ConfirmDialog } from "../components/dialog.tsx";
import { useToast } from "../components/toast.tsx";
import { ActorOptions, Button, Field, Loaded, Panel, When, messageOf, DeleteButton } from "../components/ui.tsx";
import { newId } from "../new-id.ts";
import { NewActorDialog } from "./agents.tsx";

const EXECUTION = {
  Implementation: "code and tests",
  Investigation: "research, audit or design",
  Documentation: "writes documents",
  Operation: "runs, deploys or configures",
} as const satisfies Record<ExecutionType, string>;
const CREATED = { epic: "Epics", story: "Stories", task: "Tasks", issue: "Issues" } as const satisfies Record<keyof ActorDirectory["defaults"], string>;

export function Actors({ project }: { project: Project }) {
  return <Loaded query={useActors(project.id)}>{(directory) => <Directory project={project} directory={directory} />}</Loaded>;
}

function Directory({ project, directory }: { project: Project; directory: ActorDirectory }) {
  const api = useApi();
  const queries = useQueryClient();
  const toast = useToast();
  const [removing, setRemoving] = useState<Actor | null>(null);
  const [adding, setAdding] = useState(false);
  const agents = useAgents().data ?? [];
  const tokenOf = (a: Actor) => (a.kind === "agent" ? agents.find((x) => x.name.toLowerCase() === a.account.toLowerCase()) ?? agents.find((x) => x.name.toLowerCase() === a.name.toLowerCase()) : undefined);
  const lastProject = (token: AgentToken) => !token.projects?.some((id) => id !== project.id);
  /** An agent leaves this project; from the last one, its token is revoked in the same request. */
  const leave = useMutation({
    mutationFn: ({ agent, actor }: { agent: AgentToken; actor: Actor }) => api.agents.leave(agent.id, { projectId: project.id, actorId: actor.id, revision: directory.revision, revoke: lastProject(agent) }),
    onSuccess: () => setRemoving(null),
    onError: (error) => { if (isConflict(error)) void queries.invalidateQueries({ queryKey: keys.actors(project.id) }); toast(messageOf(error)); },
    onSettled: () => Promise.all([keys.actors(project.id), keys.agents, keys.audit(project.id)].map((queryKey) => queries.invalidateQueries({ queryKey }))),
  });
  const save = useMutation({
    mutationFn: (next: ActorDirectory) => api.actors.save(project.id, next),
    onSuccess: async (saved) => {
      await queries.cancelQueries({ queryKey: keys.actors(project.id) });
      queries.setQueryData(keys.actors(project.id), saved);
      void queries.invalidateQueries({ queryKey: keys.audit(project.id) });
      void queries.invalidateQueries({ queryKey: keys.agents });
      setRemoving(null);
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
  /** A new actor takes part with every permission off. */
  const join = (kind: Actor["kind"], account: string) => put({ id: newId(), name: account, kind, account, permissions: [] });
  const remove = (actor: Actor) => {
    const { id } = actor;
    const token = tokenOf(actor);
    if (token) return leave.mutate({ agent: token, actor });
    const without = (value: string | null) => (value === id ? null : value);
    const { story, task, issue, epic } = directory.defaults;
    save.mutate({
      ...directory, actors: directory.actors.filter((a) => a.id !== id), defaults: { story: without(story), task: without(task), issue: without(issue), epic: without(epic) },
      executionDefaults: Object.fromEntries(ExecutionType.options.map((t) => [t, without(directory.executionDefaults[t])])) as ActorDirectory["executionDefaults"],
    });
  };

  return (
    <>
      <Panel title="Actors" actions={<Button weight="primary" onClick={() => setAdding(true)}>+ Actor</Button>}>
        <ul className="actors">
          {directory.actors.map((a) => {
            const token = tokenOf(a);
            return (
              <li key={a.id}>
                <div><strong>{a.name}</strong><div className="muted small">{a.kind === "person" ? "Person" : "Agent"}{a.account.toLowerCase() !== a.name.toLowerCase() && ` · account ${a.account}`}{a.kind === "agent" && <> · {token ? <>token created <When at={token.createdAt} /></> : "no token"}</>}</div></div>
                <PermissionPills of={a.name} value={a.permissions} disabled={save.isPending} onChange={(permissions) => put({ ...a, permissions })} />
                <DeleteButton label={`Remove ${a.name}`} onClick={() => setRemoving(a)} />
              </li>
            );
          })}
        </ul>
      </Panel>
      <Panel title="Who creates each type of item">
        <div className="stack">
          <p className="muted">Who creates the item is its first assignee. "Assign to: project default" uses it too.</p>
          <div className="cols">
            {(Object.keys(CREATED) as (keyof typeof CREATED)[]).map((type) => (
              <Field key={type} label={CREATED[type]}>{(c) => (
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
      {adding && <NewActorDialog taken={directory.actors.map((a) => a.account)} onPerson={(account) => join("person", account)} join={{ projectId: project.id, revision: directory.revision }} onAgent={(account, created) => (created ? void queries.invalidateQueries({ queryKey: keys.actors(project.id) }) : join("agent", account))} onClose={() => setAdding(false)} />}
      {removing && <RemoveDialog actor={removing} token={tokenOf(removing)} last={lastProject} disabled={save.isPending || leave.isPending} onConfirm={() => remove(removing)} onClose={() => setRemoving(null)} />}
    </>
  );
}

function RemoveDialog({ actor, token, last, ...props }: { actor: Actor; token?: AgentToken; last: (token: AgentToken) => boolean; disabled: boolean; onConfirm: () => void; onClose: () => void }) {
  const revokes = token !== undefined && last(token);
  return (
    <ConfirmDialog title={`Remove ${actor.name}?`} action={revokes ? "Remove and revoke token" : "Remove actor"} {...props}>
      <p>
        {!token ? "Only from this project." : revokes ? <><strong>This is the last project of {actor.name}.</strong> Removing it also revokes its token: to use it again you will have to add it and create a new token.</> : `${actor.name} leaves only this project. The token and the other projects stay as they are.`}
        {" "}They stop being a default actor here. Transitions that assign work to them show up as a problem in the editor. Past decisions stay in Audit.
      </p>
    </ConfirmDialog>
  );
}
