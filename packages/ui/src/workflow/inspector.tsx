import { PillCard } from "../components/rules.tsx";
import { DEFAULT_ACTOR, PILLS, findPill, headings, isAssign, latestVersions, compareReleases, type Actor, type PillUse, type ConnectorStatus, type Project, type Target, type Transition, type WorkflowDocument, type WorkflowState, type TemplateVersion } from "@nomos/shared";
import { newId } from "../new-id.ts";
import { useState } from "react";
import { ActorOptions, Button, Field, DeleteButton } from "../components/ui.tsx";
import { useLibrary } from "../api/context.ts";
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
  planned: { key: string; transitionId: string; item: { name: string; kind: "guard" | "effect" | "git"; slot: "guard" | "effect" } }[];
  onDropPlanned: (key: string) => void;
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
    </>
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
      <Field label={`Status in ${project.connector === "taiga" ? "Taiga" : project.connector}`} error={statuses && state.connectorStatus && !statuses.some((s) => s.id === state.connectorStatus) ? "This column no longer exists. Choose another." : undefined}>{(control) => (
        <select {...control} value={state.connectorStatus ?? ""} onChange={(e) => update({ connectorStatus: e.target.value || null })}>
          <option value="">Create on activation</option>
          {state.connectorStatus && !statuses?.some((s) => s.id === state.connectorStatus) && <option value={state.connectorStatus} hidden={Boolean(statuses)}>{statuses ? "" : "Status not loaded"}</option>}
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
      <Chooser label="Connect to" action="+ Transition" options={free.map((s) => ({ value: s.id, label: s.name }))} onChoose={(to) => onConnect(state.id, to)} />
      <div><DeleteButton label="Delete State" onClick={onDelete} /></div>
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

/** The effects that hand the card to somebody: chosen in the "Assign to" field, not in the palette. */

function TransitionInspector({ document, actors, transition, onEdit, onSelect, onDelete, planned, onDropPlanned }: Props & { transition: Transition }) {
  const library = useLibrary().data?.versions.filter((t) => t.type === "artifact") ?? [];
  /** The Transition NOMOS takes by itself leaves an active State for one that is not final: only there someone else can be chosen. */
  const stateOf = (id: string) => document.states.find((s) => s.id === id);
  const promotes = stateOf(transition.from)?.active === true && stateOf(transition.to)?.terminal === false;
  const choose = (use: PillUse, name: string, value: string) =>
    onEdit({ type: "update-pill", transitionId: transition.id, id: use.id, params: Object.fromEntries(Object.entries({ ...use.params, [name]: value }).filter(([, v]) => v !== "")) });
  return (
    <>
      <h2>Transition</h2>
      <p className="row">
        <Button weight="tertiary" onClick={() => onSelect({ type: "state", id: transition.from })}>{nameOf(document, transition.from)}</Button>→
        <Button weight="tertiary" onClick={() => onSelect({ type: "state", id: transition.to })}>{nameOf(document, transition.to)}</Button>
      </p>
      <AssignTo document={document} actors={actors} transition={transition} library={library} onEdit={onEdit} />
      {(["guard", "effect"] as const).map((kind) => {
        const uses = (kind === "guard" ? transition.guards : transition.effects).filter((u) => !isAssign(u.pill));
        const coming = planned.filter((p) => p.transitionId === transition.id && p.item.slot === kind);
        return (
          <div key={kind} className="stack">
            <h3 className={kind}>{kind === "guard" ? "Require" : "Effects"}</h3>
            <p className="muted small">{kind === "guard" ? "All must pass before the move." : "Run after the move is allowed."}</p>
            {uses.map((use) => {
              const pill = findPill(use.pill, use.version);
              return (
                <PillCard key={use.id} kind={kind} name={pill?.name ?? use.pill} onRemove={() => onEdit({ type: "remove-pill", transitionId: transition.id, id: use.id })}>
                  {pill?.params.filter((param) => !param.optional || promotes).map((param) => param.kind === "artifact" ? (
                    <TemplatePicker key={param.name} document={document} library={library} value={use.params[param.name] ?? ""} onEdit={onEdit} onPick={(id) => choose(use, param.name, id)} />
                  ) : (
                    <Field key={param.name} label={param.label} error={use.params[param.name] || param.optional ? undefined : `Choose ${param.kind === "actor" ? "an actor" : "a value"}`}>{(control) => (
                      <select {...control} value={use.params[param.name] ?? ""} onChange={(e) => choose(use, param.name, e.target.value)}>
                        {!use.params[param.name] && !param.optional && <option value="">Choose…</option>}
                        {param.kind === "actor" ? <>
                          <option value="">NOMOS</option>
                          <ActorOptions actors={actors} />
                        </> : param.kind === "choice" && param.options?.map((o) => <option key={o} value={o}>{o}</option>)}
                      </select>
                    )}</Field>
                  ))}
                </PillCard>
              );
            })}
            {coming.map((p) => (
              <PillCard key={p.key} kind={p.item.kind} name={p.item.name} onRemove={() => onDropPlanned(p.key)}><p className="muted small">Soon: it does not run yet and is not saved.</p></PillCard>
            ))}
            {uses.length + coming.length === 0 && <p className="muted small">None. Drag or click one on the left.</p>}
          </div>
        );
      })}
      <div><DeleteButton label="Delete Transition" onClick={onDelete} /></div>
    </>
  );
}

/** The template a rule names, and which of its versions. Each rule keeps its own; a template picked first comes at its newest version. */
function TemplatePicker({ document, library, value, onEdit, onPick }: { document: Props["document"]; library: TemplateVersion[]; value: string; onEdit: Props["onEdit"]; onPick: (artifactId: string) => void }) {
  const current = document.artifacts.find((a) => a.id === value);
  const newest = latestVersions(library).sort((a, b) => a.name.localeCompare(b.name));
  /** What the workflow holds that the library does not: it has one version, the one written here. */
  const local = document.artifacts.filter((a) => !newest.some((t) => t.id === a.templateId));
  const versions = library.filter((t) => t.id === current?.templateId).sort((a, b) => compareReleases(b.version, a.version));
  const attachTo = (template: TemplateVersion | undefined) => { if (template) onPick(attach(document, template, onEdit)); };
  return (
    <>
      <Field label="Template" error={value ? undefined : "Choose a template"}>{(control) => (
        <select {...control} value={versions.length > 0 ? current!.templateId : value} onChange={(e) => {
          const template = newest.find((t) => t.id === e.target.value);
          if (template) attachTo(template); else onPick(e.target.value);
        }}>
          {!value && <option value="">Choose…</option>}
          {newest.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          {local.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
      )}</Field>
      <Field label="Version">{(control) => (
        <select {...control} disabled={!current} value={current?.version ?? ""} onChange={(e) => attachTo(versions.find((t) => t.version === e.target.value))}>
          {!current && <option value="">Choose a template first</option>}
          {current && versions.length === 0 && <option value={current.version}>{current.version}</option>}
          {versions.map((t, i) => <option key={t.version} value={t.version}>{t.version}{i === 0 ? " (newest)" : ""}</option>)}
        </select>
      )}</Field>
    </>
  );
}

/** A published template enters the workflow by reference to that exact version; one entry per version in use. */
function attach(document: Props["document"], template: TemplateVersion, onEdit: Props["onEdit"]): string {
  const same = document.artifacts.filter((a) => a.templateId === template.id);
  const held = same.find((a) => a.version === template.version)
    // What was written only here gives way to the library template of the same name.
    ?? document.artifacts.find((a) => a.templateId === undefined && a.name.toLowerCase() === template.name.toLowerCase());
  const id = held?.id ?? newId();
  if (!held) {
    onEdit({ type: "add-artifact", id });
    // Whoever answered this template at another version answers the new entry too.
    for (const a of document.artifacts) if (same.some((s) => a.answers.includes(s.id))) onEdit({ type: "update-artifact", id: a.id, patch: { answers: [...a.answers, id] } });
  }
  onEdit({ type: "update-artifact", id, patch: { name: template.name, templateId: template.id, version: template.version, startsRound: template.startsRound, sections: headings(template.text), fieldRules: template.fieldRules, ...(!held && same[0] && { answers: same[0].answers }) } });
  return id;
}

function AssignTo({ document, actors, transition, library, onEdit }: Pick<Props, "document" | "actors" | "onEdit"> & { transition: Transition; library: TemplateVersion[] }) {
  const current = transition.effects.find((u) => isAssign(u.pill));
  const value = !current ? "keep" : current.pill === "assign-actor" ? `actor:${current.params.actor ?? ""}` : current.pill;
  const assign = (next: string) => {
    const id = next.startsWith("actor:") ? "assign-actor" : next;
    const params: Record<string, string> = id === "assign-actor" ? { actor: next.slice(6) } : { artifact: current?.params.artifact ?? "" };
    onEdit({ type: "set-assign", transitionId: transition.id, use: next === "keep" ? null : { id: newId(), pill: id, version: PILLS.find((p) => p.id === id)!.version, params } });
  };
  const pill = current && findPill(current.pill, current.version);
  return (
    <>
      <Field label="Assign to">{(control) => (
        <select {...control} value={value} onChange={(e) => assign(e.target.value)}>
          <option value="keep">Keep the assignee</option>
          <option value={`actor:${DEFAULT_ACTOR}`}>By Execution Type (Actors)</option>
          {actors.map((a) => <option key={a.id} value={`actor:${a.id}`}>{a.name}</option>)}
          <option value="assign-recipient">{PILLS.find((p) => p.id === "assign-recipient")!.name}</option>
          <option value="assign-author">{PILLS.find((p) => p.id === "assign-author")!.name}</option>
        </select>
      )}</Field>
      {current && pill?.params.some((p) => p.kind === "artifact") && (
        <TemplatePicker document={document} library={library} value={current.params.artifact ?? ""} onEdit={onEdit} onPick={(artifact) => onEdit({ type: "update-pill", transitionId: transition.id, id: current.id, params: { artifact } })} />
      )}
    </>
  );
}
