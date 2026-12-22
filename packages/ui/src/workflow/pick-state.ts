import { useEffect, useRef } from "react";

/** A State asked for from outside the editor, such as by the warning on top: kept until an editor takes it. */
let wanted: string | null = null;
const ASKED = "nomos:pick-state";

export function pickState(id: string) {
  wanted = id;
  // After the address changed, so that the editor of the address answers.
  setTimeout(() => dispatchEvent(new Event(ASKED)));
}

export function usePickedState(open: (id: string) => void) {
  const latest = useRef(open);
  useEffect(() => { latest.current = open; });
  useEffect(() => {
    const take = () => { if (wanted) latest.current(wanted); wanted = null; };
    take();
    addEventListener(ASKED, take);
    return () => removeEventListener(ASKED, take);
  }, []);
}
