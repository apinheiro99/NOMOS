import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ItemTransitions, Project } from "@nomos/shared";
import { useState, type FormEvent } from "react";
import { keys, useApi } from "../api/context.ts";
import { newId } from "../new-id.ts";
import { Badge, Button, Field, Panel, Skeleton, messageOf } from "./ui.tsx";
import { useToast } from "./toast.tsx";

type Destination = ItemTransitions["transitions"][number];

/** A person moves a Task through the same governed path as an agent. Who the person is, the server decides. */
export function MoveTask({ project }: { project: Project }) {
  const api = useApi();
  const [typed, setTyped] = useState("");
  const [item, setItem] = useState<number | null>(null);
  const view = useQuery({ queryKey: [...keys.moves(project.id), item], queryFn: () => api.executions.transitions(project.id, item!), enabled: item !== null, retry: false });
  const open = (e: FormEvent) => {
    e.preventDefault();
    if (/^[1-9]\d{0,8}$/.test(typed.trim())) setItem(Number(typed.trim()));
  };
  return (
    <Panel title="Move a Task">
      <form className="stack" onSubmit={open} noValidate aria-label="Find a Task">
        <Field label="Task number" error={typed !== "" && !/^[1-9]\d{0,8}$/.test(typed.trim()) ? "Type the number of the Task, without #" : undefined}>{(c) => <input {...c} inputMode="numeric" value={typed} onChange={(e) => setTyped(e.target.value)} />}</Field>
        <div><Button type="submit">Show moves</Button></div>
      </form>
      {item !== null && (view.isPending ? <Skeleton /> : view.isError ? <p role="alert">{messageOf(view.error)}</p> : <Moves project={project} view={view.data} />)}
    </Panel>
  );
}

function Moves({ project, view }: { project: Project; view: ItemTransitions }) {
  // After an UNCERTAIN answer nothing more is sent for this Task: the next move reads the Connector, and a person settles it in Audit.
  const [uncertain, setUncertain] = useState(false);
  return (
    <div className="stack" aria-label={`Moves of Task #${view.item}`}>
      <p><strong>#{view.item}</strong> {view.subject} <Badge>{view.state}</Badge></p>
      {uncertain && <p role="alert">The Connector did not say whether the move happened. Do not repeat it: check the Task and settle it in Audit.</p>}
      {view.transitions.length === 0 && <p className="muted">This Task has nowhere to go.</p>}
      <ul className="list">{view.transitions.map((t) => <li key={t.to}><Destination project={project} view={view} t={t} locked={uncertain} onUncertain={() => setUncertain(true)} /></li>)}</ul>
    </div>
  );
}

function Destination({ project, view, t, locked, onUncertain }: { project: Project; view: ItemTransitions; t: Destination; locked: boolean; onUncertain: () => void }) {
  const api = useApi();
  const queries = useQueryClient();
  const toast = useToast();
  const [key] = useState(newId);
  const [sections, setSections] = useState<Record<string, string>>({});
  const run = useMutation({
    mutationFn: () => api.executions.execute(project.id, view.item, t.to, t.artifact && sections, key),
    onSuccess: async (answer) => {
      if (answer.decision === "UNCERTAIN") onUncertain();
      if (answer.decision === "ALLOW") toast(`Task #${view.item} moved to ${t.to}`);
      await queries.invalidateQueries({ queryKey: keys.moves(project.id) });
      await queries.invalidateQueries({ queryKey: keys.audit(project.id) });
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!locked && !final) run.mutate();
  };
  const answer = run.data;
  // A DENY wrote nothing, so the same form may try again; ALLOW and UNCERTAIN are final.
  const final = answer !== undefined && answer.decision !== "DENY";
  return (
    <form className="stack" onSubmit={submit} noValidate aria-label={`Move to ${t.to}`}>
      <div><strong>{t.to}</strong> <Badge tone={t.decision === "ALLOW" ? "ok" : "bad"}>{t.decision === "ALLOW" ? "Allowed" : "Denied"}</Badge><div className="muted small">{t.reason}</div></div>
      {t.decision === "ALLOW" && t.artifact && t.artifact.sections.map((s) => (
        <Field key={s} label={s}>{(c) => <textarea {...c} rows={3} value={sections[s] ?? ""} onChange={(e) => setSections({ ...sections, [s]: e.target.value })} />}</Field>
      ))}
      {run.isError && <p role="alert">{messageOf(run.error)}</p>}
      {answer && <p role="status"><Badge tone={answer.decision === "ALLOW" ? "ok" : answer.decision === "DENY" ? "bad" : "warn"}>{answer.decision}</Badge> {answer.reason}</p>}
      {t.decision === "ALLOW" && <div><Button type="submit" weight="primary" disabled={locked || run.isPending || final}>{`Move to ${t.to}`}</Button></div>}
    </form>
  );
}
