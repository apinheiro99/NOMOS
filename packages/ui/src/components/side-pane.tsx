import { useState, type ReactNode } from "react";

type Props = { label: string; storageKey: string; min: number; max: number; initial?: number; className?: string; children: ReactNode };

/** A column with its right edge draggable; the width is remembered in this browser. */
export function SidePane({ label, storageKey, min, max, initial = min, className = "", children }: Props) {
  const [width, setWidth] = useState(() => Math.min(max, Math.max(min, Number(localStorage.getItem(storageKey) ?? initial))));
  const resize = (value: number) => {
    const next = Math.min(max, Math.max(min, value));
    setWidth(next);
    localStorage.setItem(storageKey, String(next));
  };
  return (
    <div className={`side-pane ${className}`} style={{ width }}>
      {children}
      <div
        className="resizer" role="separator" aria-orientation="vertical" aria-label={label} tabIndex={0}
        aria-valuenow={width} aria-valuemin={min} aria-valuemax={max}
        onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); }}
        onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) resize(e.clientX - e.currentTarget.parentElement!.getBoundingClientRect().left); }}
        onKeyDown={(e) => { if (e.key === "ArrowLeft") resize(width - 16); if (e.key === "ArrowRight") resize(width + 16); }}
      />
    </div>
  );
}
