import { useQueries, useQueryClient } from "@tanstack/react-query";
import { bump, bindStates, findPill, released, type Project, type WorkflowDocument, type WorkflowVersion } from "@nomos/shared";
import { useState } from "react";
import { keys, useApi, useProjects, useStatuses, useStoryStatuses, useVersions } from "../api/context.ts";
import { ActivationDialog } from "../components/activation.tsx";
import { useToast } from "../components/toast.tsx";
import { Field, Panel, messageOf } from "../components/ui.tsx";
import { PublishBar, VersionStrip } from "../components/versioning.tsx";
import { navigate } from "../router.ts";

/** The number of a version, or of the published one it started from. `null`: nothing was published yet. */
export function releaseOf(version: WorkflowVersion, list: readonly WorkflowVersion[]): string | null {
  for (let v: WorkflowVersion | undefined = version; v; v = list.find((x) => x.number === v!.basedOn)) if (v.release) return v.release;
  return released(list)[0]?.release ?? null;
}
export const versionName = (project: Project, release: string | null) => (release ? `${project.name} v${release}` : `${project.name}, not published yet`);

const shape = (d: WorkflowDocument) => JSON.stringify([d.states.map((s) => s.id), d.transitions.map((t) => [t.id, t.guards, t.effects])]);

type Props = {
  project: Project;
  /** The version open, as last saved. */
  current: WorkflowVersion;
  document: WorkflowDocument;
  saved: boolean;
  /** A version was published or put in force: open it. */
  onOpen: (number: number) => void;
};

export function VersionBar({ project, current, document, saved, onOpen }: Props) {
  const api = useApi();
  const queries = useQueryClient();
  const toast = useToast();
  const versions = useVersions(project.id).data ?? [current];
  const list = released(versions);
  const latest = list[0]?.release ?? "0.0.0";
  const base = releaseOf(current, versions);
  const others = (useProjects().data ?? []).filter((p) => p.id !== project.id);
  const theirs = useQueries({ queries: others.map((p) => ({ queryKey: keys.versions(p.id), queryFn: () => api.workflows.versions(p.id) })) });
  const statuses = useStatuses(project.id).data;
  const storyStatuses = useStoryStatuses(project.id).data;
  const [choosing, setChoosing] = useState<WorkflowVersion | null>(null);
  const [busy, setBusy] = useState(false);
  const publish = async (release: string, source?: WorkflowDocument) => {
    setBusy(true);
    let cloned: number | null = null;
    try {
      const draft = !source && current.status === "draft" ? current : await api.workflows.createDraft(project.id, source ?? document, current.number);
      if (source) cloned = draft.number;
      const published = await api.workflows.publish(project.id, draft.number, release, draft.revision);
      await Promise.all([keys.versions(project.id), keys.audit(project.id)].map((queryKey) => queries.invalidateQueries({ queryKey })));
      toast(`${versionName(project, release)} published`);
      onOpen(published.number);
    } catch (error) {
      if (cloned === null) return toast(messageOf(error));
      // The clone stays as a draft, open to be fixed.
      toast(`Cloned as draft v${cloned}, not published. ${messageOf(error)}`);
      await queries.invalidateQueries({ queryKey: keys.versions(project.id) });
      onOpen(cloned);
    } finally {
      setBusy(false);
    }
  };
  const suggested = !list[0] ? "major" : shape(document) === shape(list.find((v) => v.release === base)!.document) ? "patch" : "minor";
  const inForce = list.find((v) => v.number === project.activeVersion);
  return (
    <div className="versionbar">
      <VersionStrip versions={list.map((v) => v.release)} current={base ?? ""} onPick={(r) => navigate("workflow", project.id, list.find((v) => v.release === r)!.number)} />
      <PublishBar latest={latest} suggested={suggested} disabled={busy || !saved} onPublish={(r) => void publish(r)} />
      <select className="level" aria-label="Clone from another project" value="" disabled={busy || !saved || !statuses || !storyStatuses} onChange={(e) => {
        const [i, n] = e.target.value.split(":").map(Number);
        const source = theirs[i].data!.find((v) => v.number === n)!;
        // The Connector statuses of another project are not ours: the States are tied again by name.
        void publish(bump(latest, list[0] ? "minor" : "major"), bindStates(source.document, statuses, storyStatuses));
      }}>
        <option value="" disabled>Clone from…</option>
        {others.map((p, i) => <optgroup key={p.id} label={p.name}>{released(theirs[i].data ?? []).map((v) => <option key={v.number} value={`${i}:${v.number}`}>{p.name} v{v.release}</option>)}</optgroup>)}
      </select>
      <label>In force<select className="level" value={inForce?.number ?? ""} onChange={(e) => setChoosing(list.find((v) => v.number === Number(e.target.value))!)}>
        {!inForce && <option value="" disabled>None</option>}
        {list.map((v) => <option key={v.number} value={v.number}>v{v.release}</option>)}
      </select></label>
      {choosing && <ActivationDialog project={project} version={choosing.number} label={versionName(project, choosing.release)} onClose={() => setChoosing(null)} onActivated={() => onOpen(choosing.number)} />}
    </div>
  );
}

const FLOWS = { task: "Tasks", story: "Stories", epic: "Epics", issue: "Issues" } as const;
/** One line per State, Transition and rule of one flow. */
const lines = (d: WorkflowDocument, type: string) => {
  const name = new Map(d.states.map((s) => [s.id, s.name]));
  const own = new Set(d.states.filter((s) => s.itemType === type).map((s) => s.id));
  return [...[...own].map((id) => `State ${name.get(id)}`), ...d.transitions.filter((t) => own.has(t.from)).flatMap((t) => {
    const move = `${name.get(t.from)} → ${name.get(t.to)}`;
    return [move, ...[...t.guards, ...t.effects].map((u) => `${move}: ${findPill(u.pill, u.version)?.name ?? u.pill} ${Object.values(u.params).join(" ")}`.trim())];
  })];
};

export function Compare({ project, current, document }: { project: Project; current: WorkflowVersion; document: WorkflowDocument }) {
  const versions = useVersions(project.id).data ?? [current];
  const list = released(versions);
  const title = releaseOf(current, versions);
  const [chosen, setChosen] = useState<number | null>(null);
  const before = list.find((v) => v.number === chosen) ?? list.find((v) => v.number !== current.number) ?? list[0];
  if (!before) return <Panel title="What changed"><p className="muted">Nothing was published yet.</p></Panel>;
  return (
    <Panel title={`What changed up to v${title}`}>
      <Field label="Compare with">{(c) => <select {...c} className="level" value={before.number} onChange={(e) => setChosen(Number(e.target.value))}>{list.map((v) => <option key={v.number} value={v.number}>v{v.release}</option>)}</select>}</Field>
      <div className="cols">
        {Object.entries(FLOWS).map(([type, label]) => {
          const a = lines(before.document, type), b = lines(document, type);
          const added = b.filter((l) => !a.includes(l)), gone = a.filter((l) => !b.includes(l));
          return (
            <div key={type} className="diff stack">
              <h3 className="small muted">{label}</h3>
              {added.map((l, i) => <div key={`a${i}`} className="new">+ {l}</div>)}
              {gone.map((l, i) => <div key={`g${i}`} className="gone">− {l}</div>)}
              {added.length + gone.length === 0 && <p className="muted small">No change.</p>}
            </div>
          );
        })}
      </div>
    </Panel>
  );
}
