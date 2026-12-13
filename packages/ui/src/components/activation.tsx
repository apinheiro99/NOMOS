import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Change, Project } from "@nomos/shared";
import { useState } from "react";
import { keys, useApi } from "../api/context.ts";
import { newId } from "../new-id.ts";
import { Dialog } from "./dialog.tsx";
import { useToast } from "./toast.tsx";
import { Badge, Button, Loaded, messageOf } from "./ui.tsx";

const TONE = { added: "ok", removed: "bad", changed: "accent" } as const;

export const ChangeList = ({ changes }: { changes: readonly Change[] }) => (
  changes.length === 0 ? <p className="muted">No difference in behavior.</p> : (
    <ul className="list">
      {changes.map((c, i) => <li key={i}><div><strong>{c.subject}</strong><div className="muted small">{c.detail}</div></div><Badge tone={TONE[c.kind]}>{c.kind}</Badge></li>)}
    </ul>
  )
);

type Props = { project: Project; version: number; disabled?: boolean; onActivated?: () => void };

/** Nothing is activated without showing first what changes and what will be written in the Connector. */
export function ActivateButton({ project, version, disabled, onActivated }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button weight="primary" disabled={disabled} onClick={() => setOpen(true)}>Activate</Button>
      {open && <ActivationDialog project={project} version={version} onClose={() => setOpen(false)} onActivated={onActivated} />}
    </>
  );
}

function ActivationDialog({ project, version, onClose, onActivated }: Props & { onClose: () => void }) {
  const api = useApi();
  const queries = useQueryClient();
  const toast = useToast();
  // One key per opened dialog: pressing twice or retrying after a timeout activates once.
  const [key] = useState(newId);
  const plan = useQuery({ queryKey: ["activations", project.id, "plan", version, key], queryFn: () => api.activations.plan(project.id, version), gcTime: 0 });
  const activate = useMutation({
    mutationFn: (p: { version: number; revision: number }) => api.activations.activate(project.id, p, key),
    onSuccess: async () => {
      await Promise.all([keys.projects, keys.versions(project.id), keys.drift(project.id), keys.statuses(project.id), keys.storyStatuses(project.id), keys.audit(project.id)].map((queryKey) => queries.invalidateQueries({ queryKey })));
      toast(`Workflow v${version} is active`);
      onClose();
      onActivated?.();
    },
  });
  return (
    <Dialog title={`Activate v${version}`} onClose={onClose}>
      <Loaded query={plan}>{(p) => (
        <div className="body">
          <p className="muted">{p.replaces ? `Replaces v${p.replaces}. Work already in progress finishes in the version it started.` : "This is the first active version of the project."}</p>
          <section><h3>What changes</h3><ChangeList changes={p.changes} /></section>
          <section>
            <h3>What is written in the Connector</h3>
            {p.connectorWrites.length === 0 ? <p className="muted">Nothing.</p> : <ol className="list">{p.connectorWrites.map((w) => <li key={w}>{w}</li>)}</ol>}
          </section>
          {activate.isError && <p role="alert">{messageOf(activate.error)}</p>}
          <footer>
            <Button onClick={onClose}>Cancel</Button>
            <Button weight="primary" disabled={activate.isPending} onClick={() => activate.mutate(p)}>{activate.isPending ? "Activating…" : `Activate v${version}`}</Button>
          </footer>
        </div>
      )}</Loaded>
    </Dialog>
  );
}
