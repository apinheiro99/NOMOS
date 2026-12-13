import { DEFAULT_ACTOR, PILLS, findPill, type Actor, type ConnectorStatus, type Project, type Target, type Transition, type WorkflowDocument, type WorkflowState } from "@nomos/shared";
import { useState, type ReactNode } from "react";
import { Icon } from "../components/icons.tsx";
import { Button, Field } from "../components/ui.tsx";
import { ArtifactsEditor } from "./artifacts-editor.tsx";
import type { Edit } from "./editor.ts";
import type { Pill } from "@nomos/shared";

type Props = {
  document: WorkflowDocument;
  project: Project;
  /** Undefined while Taiga is being read, or when it did not answer. */
  statuses: readonly ConnectorStatus[] | undefined;
  actors: readonly Actor[];
  selected: Target | null;
  onSelect: (target: Target) => void;
  onEdit: (edit: Edit) => void;
  onConnect: (from: string, to: string) => void;
  onAddPill: (pill: Pill) => void;
  onDelete: () => void;
};

/** Everything that can be done by dragging can also be done here, with the keyboard. */
export function Inspector(props: Props) {
  const { document, selected } = props;
  const state = selected?.type === "state" && document.states.find((s) => s.id === selected.id);
  const transition = selected?.type === "transition" && document.transitions.find((t) => t.id === selected.id);
  return (
    <section className="inspector stack" aria-label="Inspector">
      {state ? <StateInspector key={state.id} {...props} state={state} /> : transition ? <TransitionInspector key={transition.id} {...props} transition={transition} /> : <FlowInspector {...props} />}
    </section>
  );
}

const nameOf = (document: WorkflowDocument, id: string) => document.states.find((s) => s.id === id)?.name ?? "?";

function FlowInspector({ document, onSelect, onEdit }: Props) {
  const { settings } = document;
  return (
    <>
      <h2>Flow settings</h2>
      <Field label="Active tasks at the same time">{(control) => (
        <select {...control} value={settings.maxActiveTasks ?? ""} onChange={(e) => onEdit({ type: "update-settings", patch: { maxActiveTasks: e.target.value ? Number(e.target.value) : null } })}>
          {[1, 2, 3, 4, 5, 10].map((n) => <option key={n} value={n}>{n}</option>)}
          <option value="">Unlimited</option>
        </select>
      )}</Field>
      <Field label="Next task">{(control) => (
        <select {...control} value={settings.taskSelection} onChange={(e) => onEdit({ type: "update-settings", patch: { taskSelection: e.target.value as "FIRST" | "LAST" } })}>
          <option value="FIRST">First in the Connector order</option>
          <option value="LAST">Last in the Connector order</option>
        </select>
      )}</Field>
      <p className="muted small">States marked as active count against the limit.</p>
      {document.states.length > 0 && <Outline title="States" items={document.states.map((s) => ({ id: s.id, label: s.name }))} onSelect={(id) => onSelect({ type: "state", id })} />}
      {document.transitions.length > 0 && <Outline title="Transitions" items={document.transitions.map((t) => ({ id: t.id, label: `${nameOf(document, t.from)} → ${nameOf(document, t.to)}` }))} onSelect={(id) => onSelect({ type: "transition", id })} />}
      <ArtifactsEditor document={document} onEdit={onEdit} />
      <CardSectionsField key={document.cardSections.join("\n")} sections={document.cardSections} onCommit={(sections) => onEdit({ type: "update-card-sections", sections })} />
    </>
  );
}

/** The sections of every card, one per line, committed when leaving the field. */
function CardSectionsField({ sections, onCommit }: { sections: string[]; onCommit: (sections: string[]) => void }) {
  const [value, setValue] = useState(sections.join("\n"));
  return (
    <Field label="Card sections, one per line">{(control) => (
      <textarea {...control} rows={9} value={value} onChange={(e) => setValue(e.target.value)} onBlur={() => onCommit(value.split("\n").map((line) => line.trim()).filter(Boolean))} />
    )}</Field>
  );
}

const Outline = ({ title, items, onSelect }: { title: string; items: { id: string; label: string }[]; onSelect: (id: string) => void }) => (
  <div>
    <h3 className="small muted">{title}</h3>
    <ul>{items.map((i) => <li key={i.id}><Button weight="tertiary" onClick={() => onSelect(i.id)}>{i.label}</Button></li>)}</ul>
  </div>
);

function StateInspector({ document, project, statuses, state, onEdit, onConnect, onSelect, onDelete }: Props & { state: WorkflowState }) {
  const update = (patch: Extract<Edit, { type: "update-state" }>["patch"]) => onEdit({ type: "update-state", id: state.id, patch });
  const outgoing = document.transitions.filter((t) => t.from === state.id);
  const free = document.states.filter((s) => s.id !== state.id && !outgoing.some((t) => t.to === s.id));
  const check = (label: string, key: "initial" | "terminal" | "active", disabled = false) => (
    <label className="check"><input type="checkbox" checked={state[key]} disabled={disabled} onChange={(e) => update({ [key]: e.target.checked })} />{label}</label>
  );
  return (
    <>
      <h2>State</h2>
      <NameField key={state.name} name={state.name} onCommit={(name) => update({ name })} />
      <Field label="Color">{(control) => <input {...control} type="color" value={state.color} onChange={(e) => update({ color: e.target.value })} />}</Field>
      <Field label={`Status in ${project.connector === "taiga" ? "Taiga" : project.connector}`}>{(control) => (
        <select {...control} value={state.connectorStatus ?? ""} onChange={(e) => update({ connectorStatus: e.target.value || null })}>
          <option value="">Create on activation</option>
          {state.connectorStatus && !statuses?.some((s) => s.id === state.connectorStatus) && <option value={state.connectorStatus}>{statuses ? "Missing status" : "Status not loaded"}</option>}
          {statuses?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      )}</Field>
      <fieldset className="fieldset">
        <legend>Role</legend>
        {check("Initial: work starts here", "initial", state.initial)}
        {check("Final: work ends here", "terminal")}
        {check("Active: counts against the limit", "active")}
      </fieldset>
      <Outline title={outgoing.length ? "Goes to" : "Goes nowhere yet"} items={outgoing.map((t) => ({ id: t.id, label: nameOf(document, t.to) }))} onSelect={(id) => onSelect({ type: "transition", id })} />
      <Chooser label="Connect to" action="Add Transition" options={free.map((s) => ({ value: s.id, label: s.name }))} onChoose={(to) => onConnect(state.id, to)} />
      <Button weight="destructive" onClick={onDelete}>Delete State</Button>
    </>
  );
}

/** Commits on Enter or when leaving the field, so a rename is one undo step. */
function NameField({ name, onCommit }: { name: string; onCommit: (name: string) => void }) {
  const [value, setValue] = useState(name);
  const commit = () => {
    const next = value.trim();
    if (next) onCommit(next);
    else setValue(name);
  };
  return (
    <Field label="Name" error={value.trim() ? undefined : "A State needs a name"}>{(control) => (
      <input {...control} value={value} maxLength={60} onChange={(e) => setValue(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") commit(); if (e.key === "Escape") setValue(name); }} />
    )}</Field>
  );
}

function Chooser({ label, action, options, onChoose }: { label: string; action: string; options: { value: string; label: string }[]; onChoose: (value: string) => void }) {
  const [value, setValue] = useState("");
  const chosen = options.some((o) => o.value === value) ? value : (options[0]?.value ?? "");
  if (options.length === 0) return null;
  return (
    <div className="stack">
      <Field label={label}>{(control) => (
        <select {...control} value={chosen} onChange={(e) => setValue(e.target.value)}>{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
      )}</Field>
      <Button onClick={() => onChoose(chosen)}>{action}</Button>
    </div>
  );
}

function TransitionInspector({ document, project, actors, transition, onEdit, onAddPill, onSelect, onDelete }: Props & { transition: Transition }) {
  return (
    <>
      <h2>Transition</h2>
      <p className="row">
        <Button weight="tertiary" onClick={() => onSelect({ type: "state", id: transition.from })}>{nameOf(document, transition.from)}</Button>→
        <Button weight="tertiary" onClick={() => onSelect({ type: "state", id: transition.to })}>{nameOf(document, transition.to)}</Button>
      </p>
      {(["guard", "effect"] as const).map((kind) => {
        const uses = kind === "guard" ? transition.guards : transition.effects;
        const kindOfItem = document.states.find((s) => s.id === transition.from)?.itemType;
        const addable = PILLS.filter((p) => p.kind === kind && project.capabilities.includes(p.requires) && (p.item === undefined || p.item === kindOfItem) && !uses.some((u) => u.pill === p.id));
        return (
          <div key={kind} className="stack">
            <h3 className={kind}>{kind === "guard" ? "Guards" : "Effects"}</h3>
            <p className="muted small">{kind === "guard" ? "All must pass before the move." : "Run after the move is allowed."}</p>
            {uses.map((use) => {
              const pill = findPill(use.pill, use.version);
              return (
                <PillCard key={use.id} kind={kind} name={pill?.name ?? use.pill} onRemove={() => onEdit({ type: "remove-pill", transitionId: transition.id, id: use.id })}>
                  {pill?.params.map((param) => (
                    <Field key={param.name} label={param.label} error={use.params[param.name] ? undefined : `Choose ${param.kind === "actor" ? "an actor" : param.kind === "choice" ? "a value" : "an artifact"}`}>{(control) => (
                      <select {...control} value={use.params[param.name] ?? ""} onChange={(e) => onEdit({ type: "update-pill", transitionId: transition.id, id: use.id, params: { ...use.params, [param.name]: e.target.value } })}>
                        {!use.params[param.name] && <option value="">Choose…</option>}
                        {param.kind === "actor" ? <>
                          <option value={DEFAULT_ACTOR}>Project default</option>
                          {actors.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                        </> : param.kind === "choice" ? param.options?.map((o) => <option key={o} value={o}>{o}</option>) : document.artifacts.map((a) => <option key={a.id} value={a.id}>{a.name} {a.version}</option>)}
                      </select>
                    )}</Field>
                  ))}
                </PillCard>
              );
            })}
            {addable.map((pill) => <Button key={pill.id} onClick={() => onAddPill(pill)}><Icon name="plus" size={16} />Add {pill.name}</Button>)}
          </div>
        );
      })}
      <Button weight="destructive" onClick={onDelete}>Delete Transition</Button>
    </>
  );
}

const PillCard = ({ kind, name, onRemove, children }: { kind: "guard" | "effect"; name: string; onRemove: () => void; children?: ReactNode }) => (
  <div className={`pill-card stack ${kind}`}>
    <div className="row spread"><strong className="row"><Icon name={kind} />{name}</strong><Button weight="tertiary" aria-label={`Remove ${name}`} onClick={onRemove}>Remove</Button></div>
    {children}
  </div>
);
