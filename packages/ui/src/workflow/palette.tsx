import { PILLS, type Pill } from "@nomos/shared";
import type { DragEvent } from "react";
import { Icon } from "../components/icons.tsx";
import { Button } from "../components/ui.tsx";

const FORMAT = "application/x-nomos-tool";
export type Tool = { kind: "state" } | { kind: "pill"; pill: Pill };

const dragTool = (value: string) => (event: DragEvent) => {
  event.dataTransfer.setData(FORMAT, value);
  event.dataTransfer.effectAllowed = "copy";
};

/** Reads what the palette put in a drag; anything else dragged into the page is ignored. */
export function droppedTool(data: DataTransfer): Tool | null {
  const value = data.getData(FORMAT);
  if (value === "state") return { kind: "state" };
  const pill = PILLS.find((p) => p.id === value);
  return pill ? { kind: "pill", pill } : null;
}

/** `stories`: the workflow has States for Stories, so the pills of Stories are offered. */
type Props = { capabilities: readonly string[]; stories: boolean; canAddPill: boolean; onAddState: () => void; onAddPill: (pill: Pill) => void };

export function Palette({ capabilities, stories, canAddPill, onAddState, onAddPill }: Props) {
  return (
    <section className="palette stack" aria-label="Palette">
      <h2 className="small muted">States</h2>
      <div className="tool" draggable onDragStart={dragTool("state")}><Icon name="state" />State</div>
      <Button onClick={onAddState}><Icon name="plus" size={16} />Add State</Button>
      {(["guard", "effect"] as const).map((kind) => (
        <div key={kind} className="stack">
          <h2 className="small muted">{kind === "guard" ? "Guards" : "Effects"}</h2>
          {PILLS.filter((p) => p.kind === kind && (p.item === undefined || stories)).map((pill) => {
            const supported = capabilities.includes(pill.requires);
            return (
              <details key={pill.id}>
                <summary className={`tool ${kind}`} draggable={supported} onDragStart={dragTool(pill.id)}><Icon name={kind} />{pill.name}</summary>
                <div className="stack small">
                  <p className="muted">{pill.description}</p>
                  {!supported && <p>Not available: the Connector does not support <code>{pill.requires}</code>.</p>}
                  <Button disabled={!supported || !canAddPill} onClick={() => onAddPill(pill)}>Add to Transition</Button>
                  {supported && !canAddPill && <p className="muted">Select a Transition first.</p>}
                </div>
              </details>
            );
          })}
        </div>
      ))}
    </section>
  );
}
