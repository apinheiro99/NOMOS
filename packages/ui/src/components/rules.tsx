import { useEffect, useEffectEvent, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Icon, type IconName } from "./icons.tsx";
import { Button } from "./ui.tsx";

export type RuleKind = "guard" | "effect" | "git";
const iconOf = (kind: RuleKind): IconName => (kind === "git" ? "versions" : kind);

type ToolProps = ButtonHTMLAttributes<HTMLButtonElement> & { kind?: RuleKind; soon?: boolean; children: ReactNode };
/** One item of a palette. No kind: a State. */
export const ToolButton = ({ kind, soon = false, children, ...props }: ToolProps) => (
  <button type="button" className={["tool", kind, soon && "soon"].filter(Boolean).join(" ")} {...props}><Icon name={kind ? iconOf(kind) : "state"} /><span>{children}</span></button>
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
    <div className="row spread"><strong className="row"><Icon name={iconOf(kind)} />{name}</strong><Button weight="tertiary" aria-label={`Remove ${name}`} onClick={onRemove}>Remove</Button></div>
    {children}
  </div>
);
