import { Release, bump, compareReleases } from "@nomos/shared";
import { useState } from "react";
import { Badge, Button } from "./ui.tsx";

/** How many use it, quietly; nothing when nobody does. */
export const Uses = ({ count }: { count?: number }) => (count ? <span className="muted small" title={`Used by ${count}`}> · {count} in use</span> : null);

/** The three newest as buttons, every version in the list. `versions` comes newest first. */
export function VersionStrip({ versions, current, onPick, uses }: { versions: string[]; current: string; onPick: (v: string) => void; uses?: (v: string) => number }) {
  return (
    <div className="row">
      {versions.slice(0, 3).map((v, i) => <Button key={v} weight={v === current ? "secondary" : "tertiary"} onClick={() => onPick(v)}>{v}{i === 0 && <Badge tone="ok">latest</Badge>}<Uses count={uses?.(v)} /></Button>)}
      {versions.length > 3 && <select className="level" aria-label="All versions" value={versions.indexOf(current) > 2 ? current : ""} onChange={(e) => onPick(e.target.value)}><option value="" disabled>All {versions.length}</option>{versions.map((v) => <option key={v} value={v}>{uses?.(v) ? `${v} (used by ${uses(v)})` : v}</option>)}</select>}
    </div>
  );
}

/** The next number: from the kind of change (suggested, the person may switch) or typed by hand, never lower than the latest. */
export function PublishBar({ latest, suggested, disabled, onPublish }: { latest: string; suggested: string; disabled?: boolean; onPublish: (version: string) => void }) {
  const [level, setLevel] = useState<string | null>(null);
  const [typed, setTyped] = useState<string | null>(null);
  const next = typed ?? bump(latest, level ?? suggested);
  const valid = Release.safeParse(next).success && compareReleases(next, latest) > 0;
  return (
    <div className="row">
      <Button weight="primary" disabled={disabled || !valid} onClick={() => { onPublish(next); setLevel(null); setTyped(null); }}>Publish {next}</Button>
      {typed === null
        ? <select className="level" aria-label="Kind of change" value={level ?? suggested} onChange={(e) => setLevel(e.target.value)}><option value="patch">Wording only</option><option value="minor">Headings or rules changed</option><option value="major">Breaks old texts</option></select>
        : <input className="level" aria-label="Version number" value={typed} onChange={(e) => setTyped(e.target.value)} />}
      <label className="check"><input type="checkbox" checked={typed !== null} onChange={(e) => setTyped(e.target.checked ? next : null)} />Type the number</label>
      {!valid && <span className="error">Use a number above {latest}</span>}
    </div>
  );
}
