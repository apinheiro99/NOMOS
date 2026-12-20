import { useId, useState, type SyntheticEvent } from "react";

/** A short note on hover and on keyboard focus. Fixed to the window, so a scrolling list does not cut it. */
export function useTip() {
  const id = useId();
  const [tip, setTip] = useState<{ key: string; text: string; left: number; top: number } | null>(null);
  const hide = () => setTip(null);
  return {
    about: (key: string, text: string) => {
      const show = (e: SyntheticEvent<HTMLElement>) => {
        const box = e.currentTarget.getBoundingClientRect();
        setTip({ key, text, left: Math.min(box.left, window.innerWidth - 336), top: box.bottom + 4 });
      };
      return { onMouseEnter: show, onFocus: show, onMouseLeave: hide, onBlur: hide, onMouseDown: hide, "aria-describedby": tip?.key === key ? id : undefined };
    },
    node: tip && <div id={id} role="tooltip" className="tip" style={{ left: tip.left, top: tip.top }}>{tip.text}</div>,
  };
}

const CAP = 6;
export const usersText = (users: readonly string[]) =>
  users.length === 0 ? "Not used" : [`Used by ${users.length}:`, ...users.slice(0, CAP), ...(users.length > CAP ? [`and ${users.length - CAP} more`] : [])].join("\n");
