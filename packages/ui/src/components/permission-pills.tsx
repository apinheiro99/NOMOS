import { Permission } from "@nomos/shared";
import { useState } from "react";
import { createPortal } from "react-dom";
import { ToolButton } from "./rules.tsx";

/** The element of the page header where a pill is described. */
export const HINT = "page-hint";

const PILL = {
  read: { label: "Read", does: "See cards, workflows and decisions. Off also turns off the other two." },
  execute: { label: "Execute", does: "Move cards. Includes Read; off also turns off Administrator." },
  administrator: { label: "Administrator", does: "Change workflow, actors and settings. Includes Read and Execute." },
} as const satisfies Record<Permission, { label: string; does: string }>;

/** Each permission includes the ones before it. */
const toggled = (now: readonly Permission[], p: Permission): Permission[] => {
  const at = Permission.options.indexOf(p);
  return now.includes(p) ? Permission.options.slice(0, at).filter((x) => now.includes(x)) : Permission.options.slice(0, at + 1);
};

export function PermissionPills({ of, value, disabled, onChange }: { of: string; value: readonly Permission[]; disabled?: boolean; onChange: (next: Permission[]) => void }) {
  const [shown, setShown] = useState<Permission | null>(null);
  const place = shown && document.getElementById(HINT);
  return (
    <div className="permissions" role="group" aria-label={`Permissions of ${of}`} onMouseLeave={() => setShown(null)} onBlur={() => setShown(null)}>
      {Permission.options.map((p) => (
        <ToolButton key={p} aria-describedby={shown === p ? HINT : undefined} onMouseEnter={() => setShown(p)} onFocus={() => setShown(p)} icon={value.includes(p) ? "check" : "plus"} aria-pressed={value.includes(p)} disabled={disabled} onClick={() => onChange(toggled(value, p))}>{PILL[p].label}</ToolButton>
      ))}
      {place && createPortal(<><strong>{PILL[shown].label}</strong>: {PILL[shown].does}</>, place)}
    </div>
  );
}
