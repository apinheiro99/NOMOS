import { headings, latestVersions, compareReleases, type CardTemplates, type TemplateDraft, type TemplateLibrary, type TemplateVersion } from "@nomos/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { keys, useApi, useLibrary } from "../api/context.ts";
import { ConfirmDialog } from "../components/dialog.tsx";
import { LiveMarkdown } from "../components/live-markdown.tsx";
import { useToast } from "../components/toast.tsx";
import { Button, Field, Loaded, Panel, messageOf } from "../components/ui.tsx";
import { PublishBar, VersionStrip } from "../components/versioning.tsx";
import { newId } from "../new-id.ts";
import { useLeaveGuard } from "../router.ts";

const KINDS = { artifact: "Written when a card moves", description: "Card description" } as const;
/** Null: nothing checks the description of this type of item yet. */
const CARDS = [["epic", "Epics", false], ["story", "Stories", true], ["task", "Tasks", true], ["issue", "Issues", false]] as const;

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
  const id = newest.some((t) => t.id === open.id) ? open.id : newest[0]?.id;
  const versions = library.versions.filter((t) => t.id === id).sort((a, b) => compareReleases(b.version, a.version));
  const current: TemplateVersion | undefined = versions.find((t) => t.version === open.version) ?? versions[0];
  const older = versions.find((v) => v.version === compare);
  const shown = draft ?? current;
  const show = (id: string, version: string) => { setOpen({ id, version }); setDraft(null); setCompare(""); };
  const dirty = draft !== null && (draft.name !== current?.name || draft.text !== current.text);
  // What the person was doing when the draft stood in the way.
  const [leaving, setLeaving] = useState<(() => void) | null>(null);
  const unlessDirty = (go: () => void) => (dirty ? setLeaving(() => go) : go());
  const pick = (to: string, version: string) => { if (to !== current?.id || version !== current.version) unlessDirty(() => show(to, version)); };
  useLeaveGuard(dirty, (go) => setLeaving(() => go));
  /** What is being deleted: one version of the open template, or the whole of it. */
  const [deleting, setDeleting] = useState<"version" | "template" | null>(null);
  const free = (wanted: string) => {
    let name = wanted;
    for (let n = 2; newest.some((t) => t.name.toLowerCase() === name.toLowerCase()); n += 1) name = `${wanted} ${n}`;
    return name;
  };
  const publish = (template: TemplateDraft) => change.mutate(() => api.library.publish(template), { onSuccess: () => show(template.id, template.version) });
  const create = (type: TemplateVersion["type"], from?: TemplateVersion) => publish({ id: newId(), type, name: free(from ? `${from.name} copy` : "New template"), version: "1.0.0", text: from?.text ?? "**First heading**\nWhat to write here." });
  const remove = () => {
    const version = deleting === "version" ? current.version : undefined;
    setDeleting(null);
    change.mutate(() => api.library.remove(current.id, version), { onSuccess: () => { show(current.id, ""); toast(`${current.name}${version ? ` ${version}` : ""} deleted`); } });
  };
  const list = (
    <Panel title="Library" actions={current && <Button weight="primary" onClick={() => unlessDirty(() => create(current.type))}>+ Template</Button>}>
      {(["artifact", "description"] as const).map((type) => (
        <div key={type} className="stack">
          <h3 className="small muted">{KINDS[type]}</h3>
          <ul className="names">{newest.filter((t) => t.type === type).map((t) => (
            <li key={t.id}><button type="button" aria-current={t.id === current?.id ? "true" : undefined} onClick={() => pick(t.id, t.version)}><span>{t.name}</span> <span className="muted small">{t.version}</span></button></li>
          ))}</ul>
          {!newest.some((t) => t.type === type) && <div className="row"><Button weight="tertiary" onClick={() => unlessDirty(() => create(type))}>+ {type === "artifact" ? "Template for moves" : "Card description"}</Button></div>}
        </div>
      ))}
    </Panel>
  );
  if (!current || !shown) return <div className="library">{list}<Panel title="No template"><p className="muted">The library is empty. What was deleted does not come back.</p></Panel></div>;
  const chosenFor = CARDS.filter(([type]) => library.cards[type] === current.id).map(([, label]) => label);
  const suggested = draft && headings(draft.text).join() !== headings(current.text).join() ? "minor" : "patch";
  const lines = shown.text.split("\n"), before = older?.text.split("\n") ?? [];
  return (
    <>
      <div className="library">
        {list}
        <Panel title={shown.name} actions={<><Button onClick={() => unlessDirty(() => create(current.type, current))}>Copy as new template</Button><Button weight="destructive" disabled={change.isPending} onClick={() => setDeleting("template")}>Delete template</Button></>}>
          <VersionStrip versions={versions.map((v) => v.version)} current={current.version} onPick={(v) => pick(current.id, v)} />
          {versions.length > 1 && <div className="row"><Button weight="tertiary" disabled={change.isPending} onClick={() => setDeleting("version")}>Delete version {current.version}</Button></div>}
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
          {CARDS.map(([type, label, checked]) => (
            <div key={type} className={checked ? undefined : "soon-field"} title={checked ? undefined : "Soon"}>
              <Field label={label}>{(c) => (
                <select {...c} value={library.cards[type] ?? ""} onChange={(e) => { const cards: CardTemplates = { ...library.cards, [type]: e.target.value || null }; change.mutate(() => api.library.setCards(cards)); }}>
                  {newest.filter((t) => checked && t.type === "description").map((t) => <option key={t.id} value={t.id}>{t.name} {t.version}</option>)}
                  <option value="">None</option>
                </select>
              )}</Field>
            </div>
          ))}
        </div>
      </Panel>
      {deleting && (
        <ConfirmDialog title={deleting === "version" ? `Delete ${current.name} ${current.version}?` : `Delete ${current.name}?`} action={deleting === "version" ? "Delete version" : "Delete template"} disabled={change.isPending} onConfirm={remove} onClose={() => setDeleting(null)}>
          <p>{deleting === "version" ? "This version" : `The template and its ${versions.length === 1 ? "only version" : `${versions.length} versions`}`} will be deleted for good. Workflows keep their own copies.</p>
          {deleting === "template" && chosenFor.length > 0 && <p>It is the card description of {chosenFor.join(" and ")}: that type is left as <strong>None</strong>.</p>}
          {dirty && <p>Your unpublished changes are lost too.</p>}
        </ConfirmDialog>
      )}
      {leaving && (
        <ConfirmDialog title="Discard unpublished changes?" action="Discard changes" cancel="Keep editing" onClose={() => setLeaving(null)} onConfirm={() => { setLeaving(null); setDraft(null); setReset(reset + 1); leaving(); }}>
          <p>Your changes to <strong>{current.name} {current.version}</strong> are not published. If you discard them, they cannot be recovered.</p>
        </ConfirmDialog>
      )}
    </>
  );
}
