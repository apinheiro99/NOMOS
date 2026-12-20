import type { ProjectTemplate, Target, WorkflowDocument } from "@nomos/shared";
import { useEffect, useState, type DragEvent } from "react";
import { useTemplate } from "../api/context.ts";
import { newId } from "../new-id.ts";
import { HeldBanner, PillCard, ToolButton } from "../components/rules.tsx";
import { WorkflowCanvas } from "./canvas/workflow-canvas.tsx";
import { PaletteSide } from "./palette.tsx";
import { planned } from "./planned-flows.ts";

// The menu and rules of the flows NOMOS does not govern yet: shown only, nothing is saved.
type Kind = "guard" | "effect";
const RULES: Record<"epic" | "issue", Record<Kind, string[]>> = {
  epic: { guard: ["Template", "All Stories closed"], effect: ["Set Blocked", "Notify Actor"] },
  issue: { guard: ["Template"], effect: ["Set Blocked", "Notify Actor", "Promote to Story", "Promote to Task"] },
};
const FORMAT = "application/x-nomos-planned";

type Props = { document: WorkflowDocument; type: "epic" | "issue" };

export function PlannedBoard(props: Props) {
  const template = useTemplate().data?.template;
  return template ? <Board {...props} template={template} /> : null;
}

function Board({ document, type, template }: Props & { template: ProjectTemplate }) {
  const base = planned(document, type, template);
  const [selected, setSelected] = useState<Target | null>(null);
  const [held, setHeld] = useState<{ name: string; kind: Kind } | null>(null);
  const [uses, setUses] = useState<{ key: string; at: string; name: string; kind: Kind }[]>([]);
  const put = (rule: { name: string; kind: Kind }, at: string) => { setUses((all) => [...all, { ...rule, at, key: newId() }]); setSelected({ type: "transition", id: at }); setHeld(null); };
  const rules = (at: string, kind: Kind) => uses.filter((u) => u.at === at && u.kind === kind).map((u) => ({ id: u.key, pill: u.name, version: 1, params: {} }));
  const flow = { ...base, transitions: base.transitions.map((t) => ({ ...t, guards: rules(t.id, "guard"), effects: rules(t.id, "effect") })) };
  const choose = (rule: { name: string; kind: Kind }) => (selected?.type === "transition" ? put(rule, selected.id) : setHeld(rule));
  useEffect(() => { if (held && selected?.type === "transition") put(held, selected.id); });
  const transition = selected?.type === "transition" ? flow.transitions.find((t) => t.id === selected.id) : undefined;
  const name = (id: string) => flow.states.find((s) => s.id === id)?.name;
  return (
    <div className="workbench">
      <PaletteSide>
        <section className="palette stack" aria-label="Palette">
          <p className="note-soon small">Soon: today the statuses come from Taiga and no rule runs.</p>
          <ToolButton soon>State</ToolButton>
          {(["guard", "effect"] as const).map((kind) => (
            <details key={kind} className="stack" open>
              <summary className="small muted">{kind === "guard" ? "Require" : "Effects"}</summary>
              <div className="stack">{RULES[type][kind].map((n) => (
                <ToolButton key={n} kind={kind} soon draggable onDragStart={(e: DragEvent) => e.dataTransfer.setData(FORMAT, `${kind}:${n}`)} onClick={() => choose({ name: n, kind })}>{n}</ToolButton>
              ))}</div>
            </details>
          ))}
        </section>
      </PaletteSide>
      <div className="stage">
        {held && <HeldBanner kind={held.kind} name={held.name} onCancel={() => setHeld(null)} />}
        <WorkflowCanvas document={flow} selected={selected} broken={new Set()} onMove={() => {}} onConnect={() => {}} onDelete={() => {}}
          onSelect={setSelected}
          onDropTool={(data, _at, id) => { const [kind, n] = data.getData(FORMAT).split(":"); if (id && n) put({ kind: kind as Kind, name: n }, id); }} />
      </div>
      <section className="inspector stack" aria-label="Inspector">
        {transition ? <>
          <h2>Transition</h2>
          <p>{name(transition.from)} → {name(transition.to)}</p>
          {uses.filter((u) => u.at === transition.id).map((u) => <PillCard key={u.key} kind={u.kind} name={u.name} onRemove={() => setUses((all) => all.filter((x) => x !== u))} />)}
        </> : <p className="muted">Choose a Transition to see its rules.</p>}
      </section>
    </div>
  );
}
