import { ItemType, simulate, type ActorDirectory, type SimulationInput, type WorkflowDocument } from "@nomos/shared";
import { useState } from "react";
import { Badge, Button, Field } from "../components/ui.tsx";

const OUTCOME = { pass: "Pass", fail: "Fail", planned: "Would run" } as const;

/** Tries a transition without writing anything. After the first run the answer follows every change in the drawing. */
export function SimulationPanel({ document, directory }: { document: WorkflowDocument; directory: ActorDirectory }) {
  const initial = document.states.find((s) => s.initial) ?? document.states[0];
  const [input, setInput] = useState<SimulationInput>(() => ({
    stateId: initial?.id ?? "", toId: document.transitions.find((t) => t.from === initial?.id)?.to ?? "", actorId: directory.actors.find((a) => a.permissions.includes("execute"))?.id ?? "", itemType: "task", ownerId: null,
  }));
  const [ran, setRan] = useState<SimulationInput | null>(null);
  if (document.states.length < 2) return <p className="muted">Draw at least two States to simulate a move.</p>;

  const exists = (id: string) => document.states.some((s) => s.id === id);
  const current = { ...input, stateId: exists(input.stateId) ? input.stateId : document.states[0].id, toId: exists(input.toId) ? input.toId : document.states[1].id };
  const result = ran && simulate(document, directory, ran);
  const set = (patch: Partial<SimulationInput>) => { setInput({ ...current, ...patch }); setRan(null); };
  const states = document.states.map((s) => <option key={s.id} value={s.id}>{s.name}</option>);
  const actors = directory.actors.map((a) => <option key={a.id} value={a.id}>{a.name}</option>);

  return (
    <div className="simulation">
      <form className="row" onSubmit={(e) => { e.preventDefault(); setRan(current); }}>
        <Field label="Current State">{(c) => <select {...c} value={current.stateId} onChange={(e) => set({ stateId: e.target.value })}>{states}</select>}</Field>
        <Field label="Move to">{(c) => <select {...c} value={current.toId} onChange={(e) => set({ toId: e.target.value })}>{states}</select>}</Field>
        <Field label="Asked by">{(c) => <select {...c} value={current.actorId} onChange={(e) => set({ actorId: e.target.value })}>{actors}</select>}</Field>
        <Field label="Item type">{(c) => <select {...c} value={current.itemType} onChange={(e) => set({ itemType: ItemType.parse(e.target.value) })}>{ItemType.options.map((t) => <option key={t}>{t}</option>)}</select>}</Field>
        <Field label="Owner">{(c) => <select {...c} value={current.ownerId ?? ""} onChange={(e) => set({ ownerId: e.target.value || null })}><option value="">No owner</option>{actors}</select>}</Field>
        <Button type="submit">Run simulation</Button>
      </form>
      <div role="status" aria-label="Simulation result">
        {result ? (
          <>
            <p className="row"><Badge tone={result.decision === "ALLOW" ? "ok" : "bad"}>{result.decision}</Badge>{result.reason}</p>
            <ol className="list">{result.steps.map((s, i) => <li key={i}><span>{s.name}: <span className="muted">{s.detail}</span></span><Badge tone={s.outcome === "fail" ? "bad" : s.outcome === "pass" ? "ok" : "accent"}>{OUTCOME[s.outcome]}</Badge></li>)}</ol>
          </>
        ) : <p className="muted">Nothing is written. Choose a move and run it.</p>}
      </div>
    </div>
  );
}
