import { useEffect, useEffectEvent, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Icon, type IconName } from "./icons.tsx";
import { DeleteButton } from "./ui.tsx";

export type RuleKind = "guard" | "effect" | "git";
const iconOf = (kind: RuleKind): IconName => (kind === "git" ? "versions" : kind);

type ToolProps = ButtonHTMLAttributes<HTMLButtonElement> & { kind?: RuleKind; icon?: IconName; soon?: boolean; children: ReactNode };
/** One pill: an item of a palette, or a switch when it has `aria-pressed`. No kind: a State, unless an icon is given. */
export const ToolButton = ({ kind, icon = kind ? iconOf(kind) : "state", soon = false, children, ...props }: ToolProps) => (
  <button type="button" className={["tool", kind, soon && "soon"].filter(Boolean).join(" ")} {...props}><Icon name={icon} /><span>{children}</span></button>
);

/** A rule clicked with no Transition selected, waiting for one. Escape or × gives it up. */
export function HeldBanner({ kind, name, onCancel }: { kind: RuleKind; name: string; onCancel: () => void }) {
  const escape = useEffectEvent((e: KeyboardEvent) => { if (e.key === "Escape") onCancel(); });
  useEffect(() => {
    const listen = (e: KeyboardEvent) => escape(e);
    addEventListener("keydown", listen);
    return () => removeEventListener("keydown", listen);
  }, []);
  return (
    <div className={`held ${kind}`} role="status">
      <Icon name={iconOf(kind)} />
      <span>Click a Transition to add <strong>{name}</strong></span>
      <button type="button" className="held-close" aria-label="Cancel" title="Cancel (Esc)" onClick={onCancel}>×</button>
    </div>
  );
}

/** One rule of a Transition, in the inspector. */
export const PillCard = ({ kind, name, onRemove, children }: { kind: RuleKind; name: string; onRemove: () => void; children?: ReactNode }) => (
  <div className={`pill-card stack ${kind}`}>
    <div className="row spread"><strong className="row"><Icon name={iconOf(kind)} />{name}</strong><DeleteButton label={`Remove ${name}`} onClick={onRemove} /></div>
    {children}
  </div>
);
