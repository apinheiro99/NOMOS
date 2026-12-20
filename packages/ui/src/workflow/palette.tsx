import { PILLS, isAssign, type Pill } from "@nomos/shared";
import { useState, type DragEvent, type ReactNode } from "react";
import { Icon } from "../components/icons.tsx";

const FORMAT = "application/x-nomos-tool";
/** Rules planned in the architecture and not built yet. */
export type Soon = { id: string; name: string; kind: "guard" | "effect" | "git"; /** Where it will sit on a Transition. */ slot: "guard" | "effect"; soon: true };
const soon = (kind: Soon["kind"], name: string, slot: Soon["slot"] = kind === "guard" ? "guard" : "effect"): Soon => ({ id: `soon:${name}`, name, kind, slot, soon: true });
export const SOON: readonly Soon[] = [
  soon("effect", "Notify Actor"), soon("effect", "Create Continuation"),
  soon("git", "Require Merge Context", "guard"), soon("git", "Require CI Passing", "guard"), soon("git", "Create Branch"), soon("git", "Commit"), soon("git", "Push"), soon("git", "Merge"), soon("git", "Delete Branch"),
];
export type Placeable = Pill | Soon;
export type Tool = { kind: "state" } | { kind: "pill"; pill: Placeable };

const dragTool = (value: string) => (event: DragEvent) => {
  event.dataTransfer.setData(FORMAT, value);
  event.dataTransfer.effectAllowed = "copy";
};

/** Reads what the palette put in a drag; anything else dragged into the page is ignored. */
export function droppedTool(data: DataTransfer): Tool | null {
  const value = data.getData(FORMAT);
  if (value === "state") return { kind: "state" };
  const pill = PILLS.find((p) => p.id === value) ?? SOON.find((p) => p.id === value);
  return pill ? { kind: "pill", pill } : null;
}

const WIDTH = { min: 264, max: 420, key: "nomos.palette-width" };

/** The palette with its right edge draggable; the width is remembered in this browser. */
export function PaletteSide({ children }: { children: ReactNode }) {
  const [width, setWidth] = useState(() => Math.max(WIDTH.min, Number(localStorage.getItem(WIDTH.key))));
  const resize = (value: number) => {
    const next = Math.min(WIDTH.max, Math.max(WIDTH.min, value));
    setWidth(next);
    localStorage.setItem(WIDTH.key, String(next));
  };
  return (
    <div className="palette-side" style={{ width }}>
      {children}
      <div
        className="resizer" role="separator" aria-orientation="vertical" aria-label="Palette width" tabIndex={0}
        aria-valuenow={width} aria-valuemin={WIDTH.min} aria-valuemax={WIDTH.max}
        onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); }}
        onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) resize(e.clientX - e.currentTarget.parentElement!.getBoundingClientRect().left); }}
        onKeyDown={(e) => { if (e.key === "ArrowLeft") resize(width - 16); if (e.key === "ArrowRight") resize(width + 16); }}
      />
    </div>
  );
}

/** `stories`: the workflow has States for Stories, so the pills of Stories are offered. */
type Props = { capabilities: readonly string[]; stories: boolean; onAddState: () => void; onAddPill: (pill: Placeable) => void };

export function Palette({ capabilities, stories, onAddState, onAddPill }: Props) {
  const [open, setOpen] = useState<string[]>(() => (localStorage.getItem("nomos.palette-open") ?? "").split(","));
  const remember = (kind: string, is: boolean) => setOpen((all) => {
    const next = [...all.filter((k) => k !== kind), ...(is ? [kind] : [])];
    localStorage.setItem("nomos.palette-open", next.join(","));
    return next;
  });
  return (
    <section className="palette stack" aria-label="Palette">
      <p className="muted small">Drag onto the canvas, or click.</p>
      <h2 className="small muted">States</h2>
      <button type="button" className="tool" draggable onDragStart={dragTool("state")} onClick={onAddState}><Icon name="state" />State</button>
      {(["guard", "effect", "git"] as const).map((kind) => (
        <details key={kind} className="stack" open={open.includes(kind)} onToggle={(e) => remember(kind, e.currentTarget.open)}>
          <summary className="small muted">{{ guard: "Require", effect: "Effects", git: "Git" }[kind]}</summary>
          <div className="stack">
            {PILLS.filter((p) => p.kind === kind && !isAssign(p.id) && (p.item === undefined || stories)).map((pill) => {
              const supported = capabilities.includes(pill.requires);
              return <button key={pill.id} type="button" className={`tool ${kind}`} title={supported ? pill.description : `Not available: the Connector does not support ${pill.requires}.`} disabled={!supported} draggable={supported} onDragStart={dragTool(pill.id)} onClick={() => onAddPill(pill)}><Icon name={pill.kind} /><span>{pill.name}</span></button>;
            })}
            {SOON.filter((p) => p.kind === kind).map((p) => (
              <button key={p.id} type="button" className={`tool ${kind} soon`} title="Soon. You can place it, but it does not run yet." draggable onDragStart={dragTool(p.id)} onClick={() => onAddPill(p)}><Icon name={kind === "git" ? "versions" : kind} /><span>{p.name}</span></button>
            ))}
          </div>
        </details>
      ))}
    </section>
  );
}
