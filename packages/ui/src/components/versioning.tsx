import { Release, bump, compareReleases } from "@nomos/shared";
import { useState, type ReactNode } from "react";
import { Badge, Button } from "./ui.tsx";

type StripProps = { versions: string[]; current: string; onPick: (v: string) => void; /** How many are buttons. */ shown: number; tip?: (v: string) => string };

/** The newest as buttons, the older ones in a list. `versions` comes newest first. */
export function VersionStrip({ versions, current, onPick, shown, tip }: StripProps) {
  const older = versions.slice(shown);
  return (
    <div className="row strip">
      {versions.slice(0, shown).map((v, i) => <Button key={v} title={tip?.(v)} weight="tertiary" aria-current={v === current ? "true" : undefined} onClick={() => onPick(v)}>{v}{i === 0 && <Badge tone="ok">latest</Badge>}</Button>)}
      {older.length > 0 && <select className="level" aria-label="Older versions" value={older.includes(current) ? current : ""} onChange={(e) => onPick(e.target.value)}><option value="" disabled hidden>+{older.length}</option>{older.map((v) => <option key={v}>{v}</option>)}</select>}
    </div>
  );
}

export type Level = "patch" | "minor" | "major";
/** What the person chose by hand. Empty: the number is the proposed one. */
type Choice = { level?: Level; version?: string };

/**
 * The next number: from the kind of change (suggested, the person may switch) or typed by hand, never lower than the latest.
 * `proposed` is the number NOMOS calculated, empty until it answers; without it the screen bumps `latest` itself.
 */
export function PublishBar({ latest, suggested, proposed, level: chosen, onLevel, disabled, onPublish, children }: { latest: string; suggested: Level; proposed?: string; level?: Level | null; onLevel?: (level: Level | null) => void; disabled?: boolean; onPublish: (version: string, choice: Choice) => void; children?: ReactNode }) {
  const [own, setOwn] = useState<Level | null>(null);
  const level = chosen ?? own;
  const setLevel = onLevel ?? setOwn;
  const [typed, setTyped] = useState<string | null>(null);
  const next = typed ?? proposed ?? bump(latest, level ?? suggested);
  const valid = Release.safeParse(next).success && compareReleases(next, latest) > 0;
  return (
    <div className="row">
      <Button weight="primary" disabled={disabled || !valid} onClick={() => { onPublish(next, { ...(level && { level }), ...(typed !== null && { version: typed }) }); setLevel(null); setTyped(null); }}>Publish {next}</Button>
      {typed === null
        ? <select className="level" aria-label="Kind of change" value={level ?? suggested} onChange={(e) => (e.target.value === "typed" ? setTyped(next) : setLevel(e.target.value as Level))}><option value="patch">Wording only</option><option value="minor">Headings or rules changed</option><option value="major">Breaks old texts</option><option value="typed">Type the number…</option></select>
        : <><input className="level" aria-label="Version number" autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} /><Button className="icon-button" weight="tertiary" aria-label="Back to the suggested number" title="Back to the suggested number" onClick={() => setTyped(null)}>×</Button></>}
      {!valid && next !== "" && <span className="error">Use a number above {latest}</span>}
      {children}
    </div>
  );
}
