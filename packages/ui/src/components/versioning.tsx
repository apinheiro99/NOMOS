import { Release, bump, compareReleases } from "@nomos/shared";
import { useState, type ReactNode } from "react";
import { Badge, Button } from "./ui.tsx";

type StripProps = { versions: string[]; current: string; onPick: (v: string) => void; /** How many are buttons. */ shown: number; tip?: (v: string) => string };

/** The newest as buttons, the older ones in a list. `versions` comes newest first. */
export function VersionStrip({ versions, current, onPick, shown, tip }: StripProps) {
  const older = versions.slice(shown);
  return (
    <div className="row strip">
      {versions.slice(0, shown).map((v, i) => <Button key={v} title={tip?.(v)} weight={v === current ? "secondary" : "tertiary"} aria-current={v === current ? "true" : undefined} onClick={() => onPick(v)}>{v}{i === 0 && <Badge tone="ok">latest</Badge>}</Button>)}
      {older.length > 0 && <select className="level" aria-label="Older versions" value={older.includes(current) ? current : ""} onChange={(e) => onPick(e.target.value)}><option value="" disabled hidden>+{older.length}</option>{older.map((v) => <option key={v}>{v}</option>)}</select>}
    </div>
  );
}

/** The next number: from the kind of change (suggested, the person may switch) or typed by hand, never lower than the latest. */
export function PublishBar({ latest, suggested, disabled, onPublish, children }: { latest: string; suggested: string; disabled?: boolean; onPublish: (version: string) => void; children?: ReactNode }) {
  const [level, setLevel] = useState<string | null>(null);
  const [typed, setTyped] = useState<string | null>(null);
  const next = typed ?? bump(latest, level ?? suggested);
  const valid = Release.safeParse(next).success && compareReleases(next, latest) > 0;
  return (
    <div className="row">
      <Button weight="primary" disabled={disabled || !valid} onClick={() => { onPublish(next); setLevel(null); setTyped(null); }}>Publish {next}</Button>
      {typed === null
        ? <select className="level" aria-label="Kind of change" value={level ?? suggested} onChange={(e) => (e.target.value === "typed" ? setTyped(next) : setLevel(e.target.value))}><option value="patch">Wording only</option><option value="minor">Headings or rules changed</option><option value="major">Breaks old texts</option><option value="typed">Type the number…</option></select>
        : <><input className="level" aria-label="Version number" autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} /><Button className="icon-button" weight="tertiary" aria-label="Back to the suggested number" title="Back to the suggested number" onClick={() => setTyped(null)}>×</Button></>}
      {!valid && <span className="error">Use a number above {latest}</span>}
      {children}
    </div>
  );
}
