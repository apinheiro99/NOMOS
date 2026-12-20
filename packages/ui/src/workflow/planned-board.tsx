import type { Target } from "@nomos/shared";
import { useEffect, useState, type DragEvent } from "react";
import { Icon } from "../components/icons.tsx";
import { Button } from "../components/ui.tsx";
import { WorkflowCanvas } from "./canvas/workflow-canvas.tsx";
import { PaletteSide } from "./palette.tsx";
import { planned } from "./planned-flows.ts";
import type { WorkflowDocument } from "@nomos/shared";

// The menu and rules of the flows NOMOS does not govern yet: shown only, nothing is saved.
type Kind = "guard" | "effect";
const RULES: Record<"epic" | "issue", Record<Kind, string[]>> = {
  epic: { guard: ["Template", "All Stories closed"], effect: ["Set Blocked", "Notify Actor"] },
  issue: { guard: ["Template"], effect: ["Set Blocked", "Notify Actor", "Promote to Story", "Promote to Task"] },
};
const FORMAT = "application/x-nomos-planned";

export function PlannedBoard({ document, type }: { document: WorkflowDocument; type: "epic" | "issue" }) {
  const base = planned(document, type);
  const [selected, setSelected] = useState<Target | null>(null);
  const [held, setHeld] = useState<{ name: string; kind: Kind } | null>(null);
  const [uses, setUses] = useState<{ key: number; at: string; name: string; kind: Kind }[]>([]);
  const put = (rule: { name: string; kind: Kind }, at: string) => { setUses((all) => [...all, { ...rule, at, key: all.length + Math.random() }]); setSelected({ type: "transition", id: at }); setHeld(null); };
  const rules = (at: string, kind: Kind) => uses.filter((u) => u.at === at && u.kind === kind).map((u) => ({ id: String(u.key), pill: u.name, version: 1, params: {} }));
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
          <button type="button" className="tool soon"><Icon name="state" /><span>State</span></button>
          {(["guard", "effect"] as const).map((kind) => (
            <details key={kind} className="stack" open>
              <summary className="small muted">{kind === "guard" ? "Require" : "Effects"}</summary>
              <div className="stack">{RULES[type][kind].map((n) => (
                <button key={n} type="button" className={`tool ${kind} soon`} draggable onDragStart={(e: DragEvent) => e.dataTransfer.setData(FORMAT, `${kind}:${n}`)} onClick={() => choose({ name: n, kind })}><Icon name={kind} /><span>{n}</span></button>
              ))}</div>
            </details>
          ))}
        </section>
      </PaletteSide>
      <div className="stage">
        {held && <div className={`held ${held.kind}`} role="status"><Icon name={held.kind} /><span>Click a Transition to add <strong>{held.name}</strong></span><button type="button" className="held-close" aria-label="Cancel" onClick={() => setHeld(null)}>×</button></div>}
        <WorkflowCanvas document={flow} selected={selected} broken={new Set()} onMove={() => {}} onConnect={() => {}} onDelete={() => {}}
          onSelect={setSelected}
          onDropTool={(data, _at, id) => { const [kind, n] = data.getData(FORMAT).split(":"); if (id && n) put({ kind: kind as Kind, name: n }, id); }} />
      </div>
      <section className="inspector stack" aria-label="Inspector">
        {transition ? <>
          <h2>Transition</h2>
          <p>{name(transition.from)} → {name(transition.to)}</p>
          {uses.filter((u) => u.at === transition.id).map((u) => <div key={u.key} className={`pill-card ${u.kind}`}><div className="row spread"><strong className="row"><Icon name={u.kind} />{u.name}</strong><Button weight="tertiary" onClick={() => setUses((all) => all.filter((x) => x !== u))}>Remove</Button></div></div>)}
        </> : <p className="muted">Choose a Transition to see its rules.</p>}
      </section>
    </div>
  );
}
