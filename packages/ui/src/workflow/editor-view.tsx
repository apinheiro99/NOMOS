import { validateWorkflow, type ActorDirectory, type Pill, type Project, type Target, type WorkflowVersion } from "@nomos/shared";
import { useEffect, useMemo, useReducer, useRef, useState, type KeyboardEvent } from "react";
import { useApi, useStatuses, useStoryStatuses, useVersions } from "../api/context.ts";
import { ConfirmDialog } from "../components/dialog.tsx";
import { SaveProblem } from "../components/save-status.tsx";
import { useSaving } from "../components/saving.tsx";
import { Icon } from "../components/icons.tsx";
import { HeldBanner } from "../components/rules.tsx";
import { useToast } from "../components/toast.tsx";
import { Badge, Button, ToggleButton, messageOf } from "../components/ui.tsx";
import { newId } from "../new-id.ts";
import { WorkflowCanvas } from "./canvas/workflow-canvas.tsx";
import { DraftSaver, type SaveStatus } from "./draft-saver.ts";
import { editorReducer, freeSpot, startHistory, touches, type Edit } from "./editor.ts";
import { Inspector } from "./inspector.tsx";
import { Palette, PaletteSide, droppedTool, type Placeable, type Soon } from "./palette.tsx";
import { usePickedState } from "./pick-state.ts";
import { PlannedBoard } from "./planned-board.tsx";
import { SimulationPanel } from "./simulation-panel.tsx";
import { Compare, FLOWS, VersionBar, releaseOf, versionName } from "./version-bar.tsx";
import "./workflow.css";


const isNewer = (a: WorkflowVersion, b: WorkflowVersion) => a.number > b.number || (a.number === b.number && (a.revision > b.revision || a.status !== b.status));

// Unsaved edits of the version in force: kept while moving between screens, gone on refresh.
const buffers = new Map<string, { number: number; revision: number; document: WorkflowVersion["document"] }>();

type Props = {
  project: Project;
  version: WorkflowVersion;
  directory: ActorDirectory;
  /** The server stored a new revision (or a new draft). */
  onSaved: (version: WorkflowVersion) => void | Promise<void>;
  onReload: () => void;
  /** The tab open: kept by the page, so it survives opening another version. */
  flow: Flow;
  onFlow: (flow: Flow) => void;
  onOpen: (number: number) => void;
};

const FLOW_TABS = { ...FLOWS, versions: "Compare" };
export type Flow = keyof typeof FLOW_TABS;

export function EditorView({ project, version: opened, directory, onSaved, onReload, flow, onFlow, onOpen }: Props) {
  const api = useApi();
  const toast = useToast();
  const versions = useVersions(project.id).data ?? [opened];
  const statuses = useStatuses(project.id);
  const storyStatuses = useStoryStatuses(project.id);
  // The version in force is changed only between Edit on and Edit off.
  const bufferKey = project.id;
  const [buffer] = useState(() => {
    const kept = buffers.get(bufferKey);
    return kept && kept.number === opened.number && opened.number === project.activeVersion ? kept : null;
  });
  const [editing, setEditing] = useState(buffer !== null);
  const [refused, setRefused] = useState<{ message: string; stale: boolean } | null>(null);
  const [base, setBase] = useState(buffer?.revision ?? opened.revision);
  const [history, dispatch] = useReducer(editorReducer, buffer?.document ?? opened.document, startHistory);
  const document = history.present;
  const [selection, setSelection] = useState<Target | null>(null);
  const [tab, setTab] = useState<"problems" | "simulation">("problems");
  const [deleting, setDeleting] = useState<string | null>(null);
  const [save, setSave] = useState<{ status: SaveStatus; version: WorkflowVersion }>({ status: "saved", version: opened });
  useSaving(save.status === "saving");
  const saver = useRef<DraftSaver | null>(null);
  const saved = useRef(onSaved);
  useEffect(() => { saved.current = onSaved; });

  useEffect(() => {
    const current = new DraftSaver({
      api: api.workflows, projectId: project.id, version: opened,
      onChange: (status, version) => {
        setSave({ status, version });
        if (status === "saved") void saved.current(version);
      },
    });
    saver.current = current;
    const online = () => void current.flush();
    addEventListener("online", online);
    return () => { removeEventListener("online", online); current.dispose(); };
    // One saver per opened version: it follows the revisions by itself from there.
    // `opened` changes identity on every save, and must not restart it.
  }, [api, project.id]);

  const inForce = save.version.number === project.activeVersion;
  const locked = inForce && !editing;
  // Read by the keyboard shortcuts, which are set up once.
  const lockedNow = useRef(locked);
  useEffect(() => { lockedNow.current = locked; });
  useEffect(() => { if (!inForce) saver.current?.push(document); }, [document, inForce]);
  useEffect(() => {
    if (editing) buffers.set(bufferKey, { number: save.version.number, revision: base, document });
  }, [editing, document, base, bufferKey, save.version.number]);
  const taken = useRef<WorkflowVersion | null>(null);
  useEffect(() => {
    // The person's own activation also changes `opened`, while its dialog is still open: the view is replaced there.
    if (editing || save.status !== "saved" || !isNewer(opened, save.version) || taken.current === opened || window.document.querySelector("dialog[open]")) return;
    taken.current = opened;
    onReload();
    toast("Updated with a change made elsewhere");
  }, [editing, opened, save, onReload, toast]);
  useEffect(() => {
    // On the window: an undo can remove the focused control, and the next one must still work.
    const shortcuts = (e: globalThis.KeyboardEvent) => {
      const typing = e.target instanceof HTMLInputElement && e.target.type === "text";
      const key = e.key.toLowerCase();
      if (!(e.ctrlKey || e.metaKey) || (key !== "z" && key !== "y") || typing || lockedNow.current || window.document.querySelector("dialog[open]")) return;
      e.preventDefault();
      dispatch({ type: key === "y" || e.shiftKey ? "redo" : "undo" });
    };
    addEventListener("keydown", shortcuts);
    return () => removeEventListener("keydown", shortcuts);
  }, []);
  useEffect(() => {
    if (save.status === "saved") return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [save.status]);

  const problems = useMemo(() => validateWorkflow(document, {
    capabilities: project.capabilities,
    // Without the list the mapping cannot be checked, so it is not reported: the editor still edits.
    statuses: statuses.data ? statuses.data.map((s) => s.id) : document.states.filter((s) => s.itemType !== "story").flatMap((s) => (s.connectorStatus ? [s.connectorStatus] : [])),
    storyStatuses: storyStatuses.data ? storyStatuses.data.map((s) => s.id) : document.states.filter((s) => s.itemType === "story").flatMap((s) => (s.connectorStatus ? [s.connectorStatus] : [])),
    actors: directory.actors.map((a) => a.id),
  }), [document, project, directory, statuses.data, storyStatuses.data]);
  const broken = useMemo(() => new Set(problems.flatMap((p) => (p.severity === "error" && p.target ? [p.target.id] : []))), [problems]);
  // After an undo the selected item may not exist anymore.
  const selected = selection && (selection.type === "state" ? document.states : document.transitions).some((x) => x.id === selection.id) ? selection : null;

  const own = new Set(document.states.filter((s) => s.itemType === flow).map((s) => s.id));
  /** What the canvas and the panel show: the States and Transitions of the open flow. */
  const visible = { ...document, states: document.states.filter((s) => own.has(s.id)), transitions: document.transitions.filter((t) => own.has(t.from)) };
  const edit = (e: Edit) => {
    if (!locked) { setRefused(null); return dispatch(e); }
    if (e.type !== "move-states") toast("Switch Edit on to change the version in force");
  };
  const addState = (at: { x: number; y: number }) => {
    const id = newId();
    edit({ type: "add-state", itemType: flow === "story" ? "story" : "task", id, ...at });
    setSelection({ type: "state", id });
  };
  const connect = (from: string, to: string) => {
    const existing = document.transitions.find((t) => t.from === from && t.to === to);
    if (existing) toast("This Transition already exists");
    const id = existing?.id ?? newId();
    if (from === to) return toast("A State cannot move to itself");
    edit({ type: "connect", id, from, to });
    setSelection({ type: "transition", id });
  };
  const addPill = (pill: Pill, transitionId: string) => {
    edit({ type: "add-pill", transitionId, kind: pill.kind, use: { id: newId(), pill: pill.id, version: pill.version, params: {} } });
    setSelection({ type: "transition", id: transitionId });
  };
  // A rule clicked with no Transition selected is held until one is clicked.
  const [held, setHeld] = useState<Placeable | null>(null);
  const [planned, setPlanned] = useState<{ key: string; transitionId: string; item: Soon }[]>([]);
  const place = (pill: Placeable, transitionId: string) => {
    const transition = document.transitions.find((t) => t.id === transitionId);
    if (!transition) return toast(`Drop ${pill.name} on a Transition`);
    if ("soon" in pill) {
      setPlanned((all) => [...all, { key: newId(), transitionId, item: pill }]);
      return setSelection({ type: "transition", id: transitionId });
    }
    if (pill.item && document.states.find((s) => s.id === transition.from)?.itemType !== pill.item) return toast(`${pill.name} belongs to Stories`);
    addPill(pill, transitionId);
  };
  const addPillToSelected = (pill: Placeable) => { if (selected?.type === "transition") place(pill, selected.id); else setHeld(pill); };
  useEffect(() => { if (held && selected?.type === "transition") { place(held, selected.id); setHeld(null); } });
  // Planned rules are only shown: the canvas counts them, the document never holds them.
  const marks = (transitionId: string, guard: boolean) => planned.filter((p) => p.transitionId === transitionId && guard === (p.item.slot === "guard")).map((p) => ({ id: p.key, pill: p.item.name, version: 1, params: {} }));
  const drawn = { ...visible, transitions: visible.transitions.map((t) => ({ ...t, guards: [...t.guards, ...marks(t.id, true)], effects: [...t.effects, ...marks(t.id, false)] })) };
  const requestDelete = () => {
    if (locked) return toast("Switch Edit on to change the version in force");
    if (selected?.type === "transition") edit({ type: "remove-transition", id: selected.id });
    else if (selected) setDeleting(selected.id);
  };
  // A problem may be in another flow: its tab opens first.
  const show = (target: Target) => {
    const stateId = target.type === "state" ? target.id : document.transitions.find((t) => t.id === target.id)?.from;
    onFlow(document.states.find((s) => s.id === stateId)?.itemType ?? "task");
    setSelection(target);
  };
  usePickedState((id) => show({ type: "state", id }));
  const errors = problems.filter((p) => p.severity === "error").length;
  const name = versionName(project, releaseOf(save.version, versions));
  const release = `v${releaseOf(save.version, versions)}`;
  const close = () => { buffers.delete(bufferKey); setEditing(false); setRefused(null); };
  const toggle = async () => {
    if (!editing) { setBase(save.version.revision); return setEditing(true); }
    if (JSON.stringify(document) === JSON.stringify(save.version.document)) return close();
    if (errors > 0) {
      setTab("problems");
      return setRefused({ message: `Not saved: fix the ${errors === 1 ? "error" : `${errors} errors`} under Problems. ${release} stays in force as it was.`, stale: false });
    }
    try {
      const version = await api.workflows.saveInForce(project.id, save.version.number, document, base);
      close();
      setSave({ status: "saved", version });
      await onSaved(version);
      toast(`${name} is in force with your changes`);
    } catch (error) {
      setRefused({ message: `Not saved. ${messageOf(error)}`, stale: true });
    }
  };
  return (
    <div className={`editor ${flow === "versions" ? "listing" : ""} ${flow === "epic" || flow === "issue" ? "no-drawer" : ""}`}>
      <div className="stack">
      <div className="flowbar">
        <Tabs label="Flows" panel={undefined} current={flow} onChange={(f) => { onFlow(f); setSelection(null); setHeld(null); }} tabs={FLOW_TABS} />
        <div className="history">
          {inForce && <ToggleButton pressed={editing} onClick={() => void toggle()}>Edit</ToggleButton>}
          {inForce && editing && <Button weight="tertiary" onClick={() => { close(); onReload(); }}>Cancel</Button>}
          <Button className="icon-button" weight="tertiary" aria-label="Undo" title="Undo" disabled={locked || history.past.length === 0} onClick={() => dispatch({ type: "undo" })}><Icon name="undo" /></Button>
          <Button className="icon-button" weight="tertiary" aria-label="Redo" title="Redo" disabled={locked || history.future.length === 0} onClick={() => dispatch({ type: "redo" })}><Icon name="redo" /></Button>
          <Button onClick={() => setTab("simulation")}>Simulate</Button>
          <SaveProblem status={save.status} />
          <span className="sr-only">{versionName(project, releaseOf(save.version, versions))}</span>
        </div>
        <VersionBar project={project} current={save.version} document={document} saved={save.status === "saved" && !editing} onOpen={onOpen} />
      </div>
        {editing && inForce && !refused && (
          <div className="banner quiet" role="status">
            <Icon name="warning" />
            <div>Editing {release}. Nothing changes in force until you switch Edit off.</div>
          </div>
        )}
        {refused && (
          <div className="banner" role="alert">
            <Icon name="warning" />
            <div>{refused.message}</div>
            {refused.stale && <Button weight="destructive" onClick={() => { close(); onReload(); }}>Discard mine and reload</Button>}
          </div>
        )}
        {statuses.isError && (
          <div className="banner" role="alert">
            <Icon name="warning" />
            <div>Taiga did not answer, so its statuses are not shown and the mapping is not checked. You can keep editing; putting a version in force waits for Taiga.</div>
          </div>
        )}
        {save.status === "conflict" && (
          <div className="banner" role="alert">
            <Icon name="warning" />
            <div>Someone else changed this draft or deleted it. Your work is still here and nothing was overwritten.</div>
            <Button onClick={() => void saver.current?.keepAsNewDraft().catch((e: unknown) => toast(messageOf(e)))}>Keep mine as a new draft</Button>
            <Button weight="destructive" onClick={onReload}>Discard mine and reload</Button>
          </div>
        )}
      </div>

      {flow === "versions" ? <Compare project={project} current={save.version} document={document} /> : flow === "epic" || flow === "issue" ? (
        <PlannedBoard key={flow} document={document} type={flow} />
      ) : <>
      <div className="workbench">
        <fieldset className="lock" disabled={locked}>
        <PaletteSide>
        <Palette capabilities={project.capabilities} stories={flow === "story"} onAddState={() => addState(freeSpot(visible))} onAddPill={addPillToSelected} />
        </PaletteSide>
        </fieldset>
        <div className="stage">
        {held && <HeldBanner kind={held.kind} name={held.name} onCancel={() => setHeld(null)} />}
        <WorkflowCanvas key={flow}
          document={drawn} selected={selected} broken={broken} onSelect={setSelection} onMove={(moves) => edit({ type: "move-states", moves })} onConnect={connect} onDelete={requestDelete}
          onDropTool={(data, at, transitionId) => {
            const tool = droppedTool(data);
            if (tool?.kind === "state") addState(at);
            else if (tool && transitionId) place(tool.pill, transitionId);
            else if (tool) toast(`Drop ${tool.pill.name} on a Transition`);
          }}
        />
        </div>
        <fieldset className="lock" disabled={locked}><Inspector document={visible} project={project} statuses={statuses.data} actors={directory.actors} selected={selected} onSelect={setSelection} onEdit={edit} onConnect={connect} onAddPill={addPillToSelected} onDelete={requestDelete} planned={planned} onDropPlanned={(key) => setPlanned((all) => all.filter((p) => p.key !== key))} /></fieldset>
      </div>

      <section className="drawer" aria-label="Checks">
        <Tabs label="Checks" panel="checks-panel" current={tab} onChange={setTab} tabs={{ problems: `Problems (${problems.length})`, simulation: "Simulation" }} />
        <div role="tabpanel" id="checks-panel" aria-label={tab === "problems" ? "Problems" : "Simulation"} tabIndex={0}>
          {tab === "simulation" ? <SimulationPanel document={document} directory={directory} /> : problems.length === 0 ? <p className="muted">No problems. This workflow can be put in force.</p> : (
            <ul className="problems">
              {problems.map((p, i) => (
                <li key={i} className="row">
                  <Badge tone={p.severity === "error" ? "bad" : "warn"}>{p.severity === "error" ? "Error" : "Warning"}</Badge>
                  {p.target ? <Button weight="tertiary" onClick={() => show(p.target!)}>{p.message}</Button> : <span>{p.message}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
        {errors > 0 && <p className="sr-only" role="status">{errors} {errors === 1 ? "error blocks" : "errors block"} activation</p>}
      </section>
      </>}

      {deleting && (
        <ConfirmDialog title={`Delete ${document.states.find((s) => s.id === deleting)?.name}?`} action="Delete State" onConfirm={() => { edit({ type: "remove-state", id: deleting }); setDeleting(null); }} onClose={() => setDeleting(null)}>
          <DeletePreview names={document.transitions.filter((t) => touches(t, deleting)).map((t) => `${document.states.find((s) => s.id === t.from)?.name} → ${document.states.find((s) => s.id === t.to)?.name}`)} />
        </ConfirmDialog>
      )}
    </div>
  );
}

const DeletePreview = ({ names }: { names: string[] }) => (
  <>
    <p>{names.length === 0 ? "Nothing else is affected." : "These Transitions go with it, with their Guards and Effects:"}</p>
    {names.length > 0 && <ul className="list">{names.map((n) => <li key={n}>{n}</li>)}</ul>}
    <p className="muted">You can undo this.</p>
  </>
);

function Tabs<T extends string>({ label, panel, current, onChange, tabs }: { label: string; panel: string | undefined; current: T; onChange: (tab: T) => void; tabs: Record<T, string> }) {
  const ids = Object.keys(tabs) as T[];
  const move = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (step === 0) return;
    const next = (ids.indexOf(current) + step + ids.length) % ids.length;
    onChange(ids[next]);
    (e.currentTarget.children[next] as HTMLElement).focus();
  };
  return (
    <div className="tabs" role="tablist" aria-label={label} onKeyDown={move}>
      {ids.map((id) => <button key={id} type="button" role="tab" aria-selected={id === current} aria-controls={panel} tabIndex={id === current ? 0 : -1} onClick={() => onChange(id)}>{tabs[id]}</button>)}
    </div>
  );
}
