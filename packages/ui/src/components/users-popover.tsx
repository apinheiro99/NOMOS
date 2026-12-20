import { useId, useRef, useState, type ReactNode, type SyntheticEvent } from "react";

const WIDTH = 300;
const HEIGHT = 300;

/** Who uses something, in a box to the side of it: on hover and on keyboard focus. It stays while the pointer or the focus is in it. */
export function UsersPopover({ users, name, children }: { users: readonly string[]; name?: string; children: (control: { "aria-describedby"?: string }) => ReactNode }) {
  const id = useId();
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const hide = () => { clearTimeout(timer.current); setAt(null); };
  // A pause before closing: the pointer crosses the gap between the item and the box.
  const leave = () => { clearTimeout(timer.current); timer.current = setTimeout(() => setAt(null), 150); };
  const show = (e: SyntheticEvent<HTMLElement>) => {
    clearTimeout(timer.current);
    const anchor = e.currentTarget.firstElementChild!;
    if (!anchor.contains(e.target as Node)) return;
    const box = anchor.getBoundingClientRect();
    const right = box.right + 8;
    setAt({ left: right + WIDTH <= window.innerWidth ? right : Math.max(8, box.left - WIDTH - 8), top: Math.max(8, Math.min(box.top, window.innerHeight - HEIGHT - 8)) });
  };
  return (
    <span className="anchor" onMouseOver={show} onFocus={show} onMouseLeave={leave} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) hide(); }} onKeyDown={(e) => { if (e.key === "Escape") hide(); }}>
      {children({ "aria-describedby": at ? id : undefined })}
      {at && (
        <div id={id} role="tooltip" className="users-popover" style={{ left: at.left, top: at.top, width: WIDTH, maxHeight: HEIGHT }}>
          {name && <div className="muted small">{name}</div>}
          <strong>{users.length === 0 ? "Not used" : `Used by ${users.length}`}</strong>
          {users.length > 0 && <ul tabIndex={0} aria-label="Users">{users.map((u) => <li key={u}>{u}</li>)}</ul>}
        </div>
      )}
    </span>
  );
}
