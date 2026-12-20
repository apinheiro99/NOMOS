import { useQueryClient } from "@tanstack/react-query";
import { bump, bindStates, diffWorkflows, released, type Project, type WorkflowDocument, type WorkflowVersion } from "@nomos/shared";
import { useState } from "react";
import { keys, useApi, useDefaultWorkflow, useProjects, useReleasedByProject, useStatuses, useStoryStatuses, useVersions } from "../api/context.ts";
import { ActivationDialog } from "../components/activation.tsx";
import { ConfirmDialog } from "../components/dialog.tsx";
import { useToast } from "../components/toast.tsx";
import { Button, Field, Panel, messageOf } from "../components/ui.tsx";
import { PublishBar, VersionStrip } from "../components/versioning.tsx";
import { navigate } from "../router.ts";

/** The number of a version, or of the published one it started from. `null`: nothing was published yet. */
export function releaseOf(version: WorkflowVersion, list: readonly WorkflowVersion[]): string | null {
  for (let v: WorkflowVersion | undefined = version; v; v = list.find((x) => x.number === v!.basedOn)) if (v.release) return v.release;
  return released(list)[0]?.release ?? null;
}
export const versionName = (project: Project, release: string | null) => (release ? `${project.name} v${release}` : `${project.name}, not published yet`);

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
  const theirs = useReleasedByProject(others);
  const statuses = useStatuses(project.id).data;
  const storyStatuses = useStoryStatuses(project.id).data;
  const [choosing, setChoosing] = useState<WorkflowVersion | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<WorkflowVersion | null>(null);
  const byDefault = useDefaultWorkflow().data;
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
  const suggested = !list[0] ? "major" : diffWorkflows(list.find((v) => v.release === base)!.document, document).length === 0 ? "patch" : "minor";
  const inForce = list.find((v) => v.number === project.activeVersion);
  const shown = list.find((v) => v.release === base);
  const kept = !shown ? null
    : shown.number === project.activeVersion ? "It is in force: put another version in force to delete it."
    : byDefault?.projectId === project.id && byDefault.number === shown.number ? "It is the default for new projects: choose another default on the Template page to delete it."
    : versions.length === 1 ? "It is the only version of the project." : null;
  const remove = async (version: WorkflowVersion) => {
    setDeleting(null);
    setBusy(true);
    try {
      await api.workflows.deleteVersion(project.id, version.number);
      await Promise.all([keys.versions(project.id), keys.audit(project.id)].map((queryKey) => queries.invalidateQueries({ queryKey })));
      toast(`${versionName(project, version.release)} deleted`);
      const left = versions.filter((v) => v.number !== version.number);
      onOpen((left.find((v) => v.number === current.number) ?? left.find((v) => v.number === project.activeVersion) ?? left[0]).number);
    } catch (error) {
      toast(messageOf(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="versionbar">
      <VersionStrip versions={list.map((v) => v.release)} current={base ?? ""} onPick={(r) => navigate("workflow", project.id, list.find((v) => v.release === r)!.number)} />
      <PublishBar latest={latest} suggested={suggested} disabled={busy || !saved} onPublish={(r) => void publish(r)} />
      <select className="level" aria-label="Clone from another project" value="" disabled={busy || !saved || !statuses || !storyStatuses} onChange={(e) => {
        const [i, n] = e.target.value.split(":").map(Number);
        const source = theirs[i].versions.find((v) => v.number === n)!;
        // The Connector statuses of another project are not ours: the States are tied again by name.
        void publish(bump(latest, list[0] ? "minor" : "major"), bindStates(source.document, statuses, storyStatuses));
      }}>
        <option value="" disabled>Clone from…</option>
        {theirs.map(({ project: p, versions }, i) => <optgroup key={p.id} label={p.name}>{versions.map((v) => <option key={v.number} value={`${i}:${v.number}`}>{p.name} v{v.release}</option>)}</optgroup>)}
      </select>
      <label>In force<select className="level" value={inForce?.number ?? ""} onChange={(e) => setChoosing(list.find((v) => v.number === Number(e.target.value))!)}>
        {!inForce && <option value="" disabled>None</option>}
        {list.map((v) => <option key={v.number} value={v.number}>v{v.release}</option>)}
      </select></label>
      {shown && <Button weight="destructive" disabled={busy || !saved || kept !== null} onClick={() => setDeleting(shown)}>Delete v{shown.release}</Button>}
      {kept && <span className="muted small">{kept}</span>}
      {deleting && (
        <ConfirmDialog title={`Delete ${versionName(project, deleting.release)}?`} action="Delete version" onConfirm={() => void remove(deleting)} onClose={() => setDeleting(null)}>
          <p>This version will be deleted for good. The audit history stays, and projects created from it keep their copy.</p>
        </ConfirmDialog>
      )}
      {choosing && <ActivationDialog project={project} version={choosing.number} label={versionName(project, choosing.release)} onClose={() => setChoosing(null)} onActivated={() => onOpen(choosing.number)} />}
    </div>
  );
}

export const FLOWS = { task: "Tasks", story: "Stories", epic: "Epics", issue: "Issues" } as const;
export function Compare({ project, current, document }: { project: Project; current: WorkflowVersion; document: WorkflowDocument }) {
  const versions = useVersions(project.id).data ?? [current];
  const list = released(versions);
  const title = releaseOf(current, versions);
  const [chosen, setChosen] = useState<number | null>(null);
  const before = list.find((v) => v.number === chosen) ?? list.find((v) => v.number !== current.number) ?? list[0];
  if (!before) return <Panel title="What changed"><p className="muted">Nothing was published yet.</p></Panel>;
  const changes = diffWorkflows(before.document, document);
  const whole = changes.filter((c) => !c.itemType);
  return (
    <Panel title={`What changed up to v${title}`}>
      <Field label="Compare with">{(c) => <select {...c} className="level" value={before.number} onChange={(e) => setChosen(Number(e.target.value))}>{list.map((v) => <option key={v.number} value={v.number}>v{v.release}</option>)}</select>}</Field>
      <div className="cols">
        {[...Object.entries(FLOWS).map(([type, label]) => ({ label, own: changes.filter((c) => c.itemType === type) })), ...(whole.length ? [{ label: "Artifacts and settings", own: whole }] : [])].map(({ label, own }) => (
          <div key={label} className="diff stack">
            <h3 className="small muted">{label}</h3>
            {own.map((c, i) => <div key={i}><div className={c.kind === "added" ? "new" : c.kind === "removed" ? "gone" : undefined}>{c.kind === "added" ? "+" : c.kind === "removed" ? "−" : "~"} {c.subject}</div><div className="muted small">{c.detail}</div></div>)}
            {own.length === 0 && <p className="muted small">No change.</p>}
          </div>
        ))}
      </div>
    </Panel>
  );
}
