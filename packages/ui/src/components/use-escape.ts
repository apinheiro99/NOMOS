import { useEffect, useEffectEvent } from "react";

/** Esc anywhere in the page gives up what is going on. */
export function useEscape(onEscape: () => void) {
  const escape = useEffectEvent((e: KeyboardEvent) => { if (e.key === "Escape") onEscape(); });
  useEffect(() => {
    const listen = (e: KeyboardEvent) => escape(e);
    addEventListener("keydown", listen);
    return () => removeEventListener("keydown", listen);
  }, []);
}
