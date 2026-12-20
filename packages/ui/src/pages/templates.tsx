import { headings, latestVersions, compareReleases, type CardTemplates, type TemplateDraft, type TemplateLibrary, type TemplateVersion } from "@nomos/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { keys, useApi, useLibrary } from "../api/context.ts";
import { LiveMarkdown } from "../components/live-markdown.tsx";
import { useToast } from "../components/toast.tsx";
import { Button, Field, Loaded, Panel, messageOf } from "../components/ui.tsx";
import { PublishBar, VersionStrip } from "../components/versioning.tsx";
import { newId } from "../new-id.ts";

const KINDS = { artifact: "Written when a card moves", description: "Card description" } as const;
/** Null: nothing checks the description of this type of item yet. */
const CARDS = [["epic", "Epics", null], ["story", "Stories", "story-description"], ["task", "Tasks", "task-description"], ["issue", "Issues", null]] as const;

export function Templates() {
  const query = useLibrary();
  return <Loaded query={query}>{(library) => <Library library={library} />}</Loaded>;
}

function Library({ library }: { library: TemplateLibrary }) {
  const api = useApi();
  const queries = useQueryClient();
  const toast = useToast();
  const change = useMutation({
    mutationFn: (write: () => Promise<TemplateLibrary>) => write(),
    onSuccess: (saved) => queries.setQueryData(keys.library, saved),
    onError: (error) => toast(messageOf(error)),
  });
  const [open, setOpen] = useState({ id: "implementation-blueprint", version: "" });
  const [reset, setReset] = useState(0);
  const [compare, setCompare] = useState("");
  const [draft, setDraft] = useState<{ name: string; text: string } | null>(null);
  const newest = latestVersions(library.versions);
  const id = newest.some((t) => t.id === open.id) ? open.id : newest[0].id;
  const versions = library.versions.filter((t) => t.id === id).sort((a, b) => compareReleases(b.version, a.version));
  const current = versions.find((t) => t.version === open.version) ?? versions[0];
  const older = versions.find((v) => v.version === compare);
  const shown = draft ?? current;
  const show = (id: string, version: string) => { setOpen({ id, version }); setDraft(null); setCompare(""); };
  const suggested = draft && headings(draft.text).join() !== headings(current.text).join() ? "minor" : "patch";
  const lines = shown.text.split("\n"), before = older?.text.split("\n") ?? [];
  const publish = (template: TemplateDraft) => change.mutate(() => api.library.publish(template), { onSuccess: () => show(template.id, template.version) });
  const free = (wanted: string) => {
    let name = wanted;
    for (let n = 2; newest.some((t) => t.name.toLowerCase() === name.toLowerCase()); n += 1) name = `${wanted} ${n}`;
    return name;
  };
  const create = (from: TemplateVersion, copy: boolean) => publish({ id: newId(), type: from.type, name: free(copy ? `${from.name} copy` : "New template"), version: "1.0.0", text: copy ? from.text : "**First heading**\nWhat to write here." });
  return (
    <>
      <div className="library">
        <Panel title="Library" actions={<Button weight="primary" onClick={() => create(current, false)}>+ Template</Button>}>
          {(["artifact", "description"] as const).map((type) => (
            <div key={type} className="stack">
              <h3 className="small muted">{KINDS[type]}</h3>
              <ul className="names">{newest.filter((t) => t.type === type).map((t) => (
                <li key={t.id}><button type="button" aria-current={t.id === current.id ? "true" : undefined} onClick={() => show(t.id, t.version)}><span>{t.name}</span> <span className="muted small">{t.version}</span></button></li>
              ))}</ul>
            </div>
          ))}
        </Panel>
        <Panel title={shown.name} actions={<Button onClick={() => create(current, true)}>Copy as new template</Button>}>
          <VersionStrip versions={versions.map((v) => v.version)} current={current.version} onPick={(v) => show(current.id, v)} />
          <div className="row">
            <Field label="Name">{(c) => <input {...c} value={shown.name} maxLength={60} onChange={(e) => setDraft({ name: e.target.value, text: shown.text })} />}</Field>
            {versions.length > 1 && <Field label="Compare with">{(c) => <select {...c} value={compare} onChange={(e) => setCompare(e.target.value)}><option value="">Nothing</option>{versions.filter((v) => v.version !== current.version).map((v) => <option key={v.version}>{v.version}</option>)}</select>}</Field>}
          </div>
          {older
            ? <div className="live diff">{before.filter((l) => l && !lines.includes(l)).map((l, i) => <div key={`r${i}`} className="gone">− {l}</div>)}{lines.map((l, i) => <div key={i} className={l && !before.includes(l) ? "new" : undefined}>{l || "\u00a0"}</div>)}</div>
            : <LiveMarkdown key={`${current.id}@${current.version}@${reset}`} value={shown.text} onChange={(text) => setDraft({ name: shown.name, text })} />}
          <div className="row">
            {current.type === "artifact" && <label className="check"><input type="checkbox" checked={current.startsRound} onChange={(e) => { const starts = e.target.checked; change.mutate(() => api.library.setStartsRound(current.id, starts)); }} />Starts a round of work</label>}
            <span className="muted small">{current.type === "artifact" ? "Used by Require → Template in workflows." : "Used as card description."}</span>
          </div>
          <PublishBar latest={versions[0].version} suggested={suggested} disabled={!draft || change.isPending} onPublish={(version) => publish({ id: current.id, type: current.type, name: shown.name, version, text: shown.text })} />
          {draft && <div className="row"><Button weight="tertiary" onClick={() => { setDraft(null); setReset(reset + 1); }}>Discard changes</Button></div>}
        </Panel>
      </div>
      <Panel title="Card description by type of item">
        <div className="cols">
          {CARDS.map(([type, label, template]) => (
            <div key={type} className={template ? undefined : "soon-field"} title={template ? undefined : "Soon"}>
              <Field label={label}>{(c) => (
                <select {...c} value={library.cards[type] ?? ""} onChange={(e) => { const cards: CardTemplates = { ...library.cards, [type]: e.target.value || null }; change.mutate(() => api.library.setCards(cards)); }}>
                  {newest.filter((t) => t.id === template).map((t) => <option key={t.id} value={t.id}>{t.name} {t.version}</option>)}
                  <option value="">None</option>
                </select>
              )}</Field>
            </div>
          ))}
        </div>
      </Panel>
    </>
  );
}
