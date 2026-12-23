import { useIsMutating } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";

/** Writes that are not a mutation of the query client, such as a change still waiting to be sent. */
const pending = new Set<string>();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); };

/** Shows the pill while `active`. Mutations show it by themselves. */
export function useSaving(active: boolean) {
  const id = useId();
  useEffect(() => {
    if (!active) return;
    pending.add(id);
    listeners.forEach((l) => l());
    return () => { pending.delete(id); listeners.forEach((l) => l()); };
  }, [active, id]);
}

/** Long enough to be noticed: most writes end at once. */
const SHOWN_MS = 900;

/** The one sign that something is being saved, in the same place on every screen. */
export function SavingPill() {
  const mutating = useIsMutating() > 0;
  const waiting = useSyncExternalStore(subscribe, () => pending.size > 0);
  const busy = mutating || waiting;
  const [held, setHeld] = useState(false);
  const since = useRef(0);
  useEffect(() => {
    if (busy) { since.current = Date.now(); setHeld(true); return; }
    const timer = setTimeout(() => setHeld(false), Math.max(0, SHOWN_MS - (Date.now() - since.current)));
    return () => clearTimeout(timer);
  }, [busy]);
  const on = busy || held;
  // The words stay while it fades out; a reader of the screen is told only what is true now.
  return (
    <span className="saving" data-on={on}>
      <span role="status" aria-label="Save status">{on ? "Saving…" : ""}</span>
    </span>
  );
}
