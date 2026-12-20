import { Release, bump, compareReleases } from "@nomos/shared";
import { useId, useState, type ReactNode } from "react";
import { Badge, Button } from "./ui.tsx";

type Control = { "aria-describedby"?: string };
type StripProps = { versions: string[]; current: string; onPick: (v: string) => void; wrap?: (v: string, button: (control: Control) => ReactNode) => ReactNode };

/** The two newest as buttons, the older ones in a list. `versions` comes newest first. */
export function VersionStrip({ versions, current, onPick, wrap }: StripProps) {
  const older = versions.slice(2);
  return (
    <div className="row strip">
      {versions.slice(0, 2).map((v, i) => {
        const button = (control: Control) => <Button key={v} {...control} weight={v === current ? "secondary" : "tertiary"} aria-current={v === current ? "true" : undefined} onClick={() => onPick(v)}>{v}{i === 0 && <Badge tone="ok">latest</Badge>}</Button>;
        return wrap ? wrap(v, button) : button({});
      })}
      {older.length > 0 && <select className="level" aria-label="Older versions" value={older.includes(current) ? current : ""} onChange={(e) => onPick(e.target.value)}><option value="" disabled hidden>+{older.length}</option>{older.map((v) => <option key={v}>{v}</option>)}</select>}
    </div>
  );
}

/** The next number: from the kind of change (suggested, the person may switch) or typed by hand, never lower than the latest. */
export function PublishBar({ latest, suggested, disabled, onPublish, children, menu }: { latest: string; suggested: string; disabled?: boolean; onPublish: (version: string) => void; children?: ReactNode; /** Given, the choices go into a menu beside the button, together with this: for a crowded bar. */ menu?: ReactNode }) {
  const [level, setLevel] = useState<string | null>(null);
  const [typed, setTyped] = useState<string | null>(null);
  const next = typed ?? bump(latest, level ?? suggested);
  const valid = Release.safeParse(next).success && compareReleases(next, latest) > 0;
  const id = useId();
  const options = <>
      {typed === null
        ? <select className="level" aria-label="Kind of change" value={level ?? suggested} onChange={(e) => setLevel(e.target.value)}><option value="patch">Wording only</option><option value="minor">Headings or rules changed</option><option value="major">Breaks old texts</option></select>
        : <input className="level" aria-label="Version number" value={typed} onChange={(e) => setTyped(e.target.value)} />}
      <label className="check"><input type="checkbox" checked={typed !== null} onChange={(e) => setTyped(e.target.checked ? next : null)} />Type the number</label>
      {!valid && <span className="error">Use a number above {latest}</span>}
  </>;
  return (
    <div className="row">
      <Button weight="primary" disabled={disabled || !valid} onClick={() => { onPublish(next); setLevel(null); setTyped(null); }}>Publish {next}</Button>
      {menu === undefined ? options : <>
        <Button className="icon-button" popoverTarget={id} aria-label="Publish options" title="Publish options">⋯</Button>
        <div id={id} popover="auto" className="menu">{options}{menu}</div>
      </>}
      {children}
    </div>
  );
}
