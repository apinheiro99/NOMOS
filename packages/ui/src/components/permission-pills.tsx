import { Permission } from "@nomos/shared";
import { ToolButton } from "./rules.tsx";
import { SidePopover } from "./users-popover.tsx";

const PILL = {
  read: { label: "Read", does: "Consult the project: its cards, workflows and decisions. Turning it off turns Execute and Administrator off too." },
  execute: { label: "Execute", does: "Move cards through the workflow. It comes with Read. Turning it off turns Administrator off too." },
  administrator: { label: "Administrator", does: "Change the workflow, the actors and the settings. It comes with Read and Execute." },
} as const satisfies Record<Permission, { label: string; does: string }>;

/** Each permission includes the ones before it. */
const toggled = (now: readonly Permission[], p: Permission): Permission[] => {
  const at = Permission.options.indexOf(p);
  return now.includes(p) ? Permission.options.slice(0, at).filter((x) => now.includes(x)) : Permission.options.slice(0, at + 1);
};

export const PermissionPills = ({ of, value, disabled, onChange }: { of: string; value: readonly Permission[]; disabled?: boolean; onChange: (next: Permission[]) => void }) => (
  <div className="permissions" role="group" aria-label={`Permissions of ${of || "the new actor"}`}>
    {Permission.options.map((p) => (
      <SidePopover key={p} beside=".permissions" content={<span>{PILL[p].does}</span>}>{(control) => (
        <ToolButton {...control} icon={value.includes(p) ? "check" : "plus"} aria-pressed={value.includes(p)} disabled={disabled} onClick={() => onChange(toggled(value, p))}>{PILL[p].label}</ToolButton>
      )}</SidePopover>
    ))}
  </div>
);
