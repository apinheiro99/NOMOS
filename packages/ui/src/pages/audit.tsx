import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { AuditEvent, type AuditFilter, type Project } from "@nomos/shared";
import { useState, type FormEvent } from "react";
import { keys, useApi } from "../api/context.ts";
import { Result } from "../components/result.tsx";
import { useToast } from "../components/toast.tsx";
import { Badge, Button, EmptyState, ErrorState, Field, Panel, Skeleton, When, messageOf, type Tone } from "../components/ui.tsx";
import { newId } from "../new-id.ts";

const TYPE = { transition: "Transitions", activation: "Activations", configuration: "Configuration" } as const;
const RESULT = { allow: "Allowed", deny: "Denied", uncertain: "Uncertain" } as const;
const STEP = { pass: ["ok", "Pass"], fail: ["bad", "Fail"], done: ["ok", "Done"], uncertain: ["warn", "Uncertain"] } as const satisfies Record<string, readonly [Tone, string]>;

export function Audit({ project }: { project: Project }) {
  const api = useApi();
  const [filter, setFilter] = useState<Pick<AuditFilter, "type" | "result">>({});
  const events = useInfiniteQuery({
    queryKey: [...keys.audit(project.id), filter],
    queryFn: ({ pageParam }) => api.audit.list(project.id, { ...filter, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
  const items = events.data?.pages.flatMap((p) => p.items) ?? [];
  const filtered = Boolean(filter.type || filter.result);

  return (
    <>
      <div className="panel grid" role="search" aria-label="Filter decisions">
        <Field label="Type">{(c) => (
          <select {...c} value={filter.type ?? ""} onChange={(e) => setFilter({ ...filter, type: AuditEvent.shape.type.safeParse(e.target.value).data })}>
            <option value="">All</option>{AuditEvent.shape.type.options.map((t) => <option key={t} value={t}>{TYPE[t]}</option>)}
          </select>
        )}</Field>
        <Field label="Result">{(c) => (
          <select {...c} value={filter.result ?? ""} onChange={(e) => setFilter({ ...filter, result: AuditEvent.shape.result.safeParse(e.target.value).data })}>
            <option value="">All</option>{AuditEvent.shape.result.options.map((r) => <option key={r} value={r}>{RESULT[r]}</option>)}
          </select>
        )}</Field>
      </div>
      {events.isPending ? <Skeleton /> : events.isError && items.length === 0 ? <ErrorState error={events.error} retry={() => void events.refetch()} /> : items.length === 0 ? (
        <EmptyState title={filtered ? "Nothing matches this filter" : "No decisions yet"} action={filtered && <Button onClick={() => setFilter({})}>Clear filter</Button>}>
          {filtered ? "Try another type or result." : "Every governed move, activation and configuration change is recorded here."}
        </EmptyState>
      ) : (
        <Panel title="Decisions">
          <ul className="events" aria-label="Decisions">{items.map((e) => <li key={e.id}><Event project={project} event={e} /></li>)}</ul>
          {events.hasNextPage && <Button disabled={events.isFetchingNextPage} onClick={() => void events.fetchNextPage()}>{events.isFetchingNextPage ? "Loading…" : "Load more"}</Button>}
        </Panel>
      )}
    </>
  );
}

function Event({ project, event }: { project: Project; event: AuditEvent }) {
  return (
    <details>
      <summary><div>{event.summary}<div className="muted small">{event.actor} · <When at={event.at} /></div></div><Result event={event} /></summary>
      <div className="stack">
        <dl className="facts small">
          <dt>Workflow version</dt><dd>{event.workflowVersion ? `v${event.workflowVersion}` : "None"}</dd>
          <dt>Request</dt><dd>{event.requestId}</dd>
        </dl>
        <ol className="list">
          {event.steps.map((s, i) => <li key={i}><div>{s.name}<div className="muted small">{s.detail}</div></div><Badge tone={STEP[s.outcome][0]}>{STEP[s.outcome][1]}</Badge></li>)}
        </ol>
        {event.resolution ? <p>Settled as <strong>{event.resolution.outcome}</strong> on <When at={event.resolution.at} />: {event.resolution.note}</p> : event.result === "uncertain" && <Settle project={project} event={event} />}
      </div>
    </details>
  );
}

/** NOMOS never repeats an uncertain effect by itself: a person checks the Connector and tells what happened. */
function Settle({ project, event }: { project: Project; event: AuditEvent }) {
  const api = useApi();
  const queries = useQueryClient();
  const toast = useToast();
  const [key] = useState(newId);
  const [note, setNote] = useState("");
  const [outcome, setOutcome] = useState<"succeeded" | "failed" | "">("");
  const [submitted, setSubmitted] = useState(false);
  const settle = useMutation({
    mutationFn: (choice: "succeeded" | "failed") => api.audit.resolve(project.id, event.id, choice, note.trim(), key),
    onSuccess: async () => {
      await queries.invalidateQueries({ queryKey: keys.audit(project.id) });
      toast("Effect settled");
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (outcome && note.trim()) settle.mutate(outcome);
  };
  return (
    <form className="stack" onSubmit={submit} noValidate aria-label="Settle uncertain effect">
      <p>Check the work item in Taiga and record what really happened.</p>
      <Field label="What happened" error={submitted && !outcome ? "Choose what happened" : undefined}>{(c) => (
        <select {...c} value={outcome} onChange={(e) => setOutcome(e.target.value as typeof outcome)}><option value="">Choose…</option><option value="succeeded">The effect was applied</option><option value="failed">The effect was not applied</option></select>
      )}</Field>
      <Field label="How you know" error={submitted && !note.trim() ? "Describe the evidence" : undefined}>{(c) => <input {...c} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
      {settle.isError && <p role="alert">{messageOf(settle.error)}</p>}
      <div><Button type="submit" disabled={settle.isPending}>Settle</Button></div>
    </form>
  );
}
