import { headings, latestVersions, compareReleases, type CardTemplates, type TemplateDraft, type TemplateLibrary, type TemplateVersion } from "@nomos/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { keys, useApi, useLibrary } from "../api/context.ts";
import { ConfirmDialog } from "../components/dialog.tsx";
import { LiveMarkdown } from "../components/live-markdown.tsx";
import { Icon } from "../components/icons.tsx";
import { SidePane } from "../components/side-pane.tsx";
import { useToast } from "../components/toast.tsx";
import { Button, DeleteButton, Field, Loaded, messageOf } from "../components/ui.tsx";
import { PublishBar, VersionStrip } from "../components/versioning.tsx";
import { newId } from "../new-id.ts";
import { useLeaveGuard } from "../router.ts";

const usedBy = (n: number) => (n === 0 ? "Not used" : `Used by ${n}`);
const KINDS = { artifact: "For moves", description: "For cards" } as const;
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
    // A deletion can change workflows too.
    onSuccess: (saved) => { queries.setQueryData(keys.library, saved); return queries.invalidateQueries({ predicate: (q) => q.queryKey[0] !== keys.library[0] }); },
    onError: (error) => toast(messageOf(error)),
  });
  const [open, setOpen] = useState({ id: "implementation-blueprint", version: "" });
  const [reset, setReset] = useState(0);
  const [compare, setCompare] = useState("");
  const [draft, setDraft] = useState<{ name: string; text: string } | null>(null);
  const newest = latestVersions(library.versions).sort((a, b) => a.name.localeCompare(b.name));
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
  const [replacement, setReplacement] = useState("");
  const uses = useQuery({ queryKey: ["usage"], queryFn: () => api.usage?.list() ?? [], staleTime: 0 }).data ?? [];
  const retention = useQuery({ queryKey: ["retention"], queryFn: async () => (await api.retention?.get()) ?? null, staleTime: 0 }).data?.days ?? 0;
  const usersOf = (templateId: string, version?: string) => [...new Set(uses.filter((u) => u.templateId === templateId && (version === undefined || u.version === version)).map((u) => u.where))];
  const currentUsers = current ? usersOf(current.id, current.version) : [];
  const ask = (what: "version" | "template") => { setReplacement(""); setDeleting(what); };
  const free = (wanted: string) => {
    let name = wanted;
    for (let n = 2; newest.some((t) => t.name.toLowerCase() === name.toLowerCase()); n += 1) name = `${wanted} ${n}`;
    return name;
  };
  const publish = (template: TemplateDraft) => change.mutate(() => api.library.publish(template), { onSuccess: () => show(template.id, template.version) });
  const create = (type: TemplateVersion["type"], from?: TemplateVersion) => publish({ id: newId(), type, name: free(from ? `${from.name} copy` : "New template"), version: "1.0.0", text: from?.text ?? "**First heading**\nWhat to write here." });
  const remove = () => {
    const version = deleting === "version" ? current.version : undefined;
    const to = choices.find((t) => `${t.id}@${t.version}` === replacement);
    setDeleting(null);
    change.mutate(() => api.library.remove(current.id, version, to && { id: to.id, version: to.version }), { onSuccess: () => { show(current.id, ""); toast(`${current.name}${version ? ` ${version}` : ""} deleted`); } });
  };
  const list = (
    <SidePane className="library-list" label="Template list width" storageKey="nomos.templates-width" min={190} max={400} initial={window.innerWidth < 1200 ? 190 : 240}>
      <section aria-labelledby="templates-title">
        <header>
          <h2 id="templates-title">Templates</h2>
          {current && <>
            <Button className="icon-button" aria-label="Add template" title="Add template" onClick={() => unlessDirty(() => create(current.type))}><Icon name="plus" /></Button>
            <DeleteButton label="Delete template" onClick={() => ask("template")} />
          </>}
        </header>
        {(["artifact", "description"] as const).map((type) => (
          <div key={type}>
            <h3 className="small muted">{KINDS[type]}</h3>
            <ul className="names">{newest.filter((t) => t.type === type).map((t) => (
              <li key={t.id}>
                <button type="button" title={`${t.name}: ${usedBy(usersOf(t.id).length)}`} aria-current={t.id === current?.id ? "true" : undefined} onClick={() => pick(t.id, t.version)}>{t.name}</button>
              </li>
            ))}</ul>
            {!newest.some((t) => t.type === type) && <Button weight="tertiary" onClick={() => unlessDirty(() => create(type))}>+ {type === "artifact" ? "Template for moves" : "Card description"}</Button>}
          </div>
        ))}
      </section>
      {current && (
        // A fixed place for the names: nothing floats over the list or the controls.
        <section className="users" aria-labelledby="users-title">
          <h3 id="users-title" className="small muted">{current.version}: {usedBy(currentUsers.length)}</h3>
          {currentUsers.length > 0 && <ul className="used small" aria-label="Users" tabIndex={0}>{currentUsers.map((u) => <li key={u}>{u}</li>)}</ul>}
        </section>
      )}
    </SidePane>
  );
  if (!current || !shown) return <div className="library">{list}<section className="library-editor" aria-label="No template"><h2>No template</h2><p className="muted">The library is empty.</p></section></div>;
  // Deleting the only version deletes the template.
  const whole = deleting === "template" || versions.length === 1;
  const users = whole ? usersOf(current.id) : usersOf(current.id, current.version);
  const choices = library.versions.filter((t) => t.type === current.type && (whole ? t.id !== current.id : t.id === current.id && t.version !== current.version))
    .sort((a, b) => a.name.localeCompare(b.name) || compareReleases(b.version, a.version));
  const chosen = choices.find((t) => `${t.id}@${t.version}` === replacement);
  const suggested = draft && headings(draft.text).join() !== headings(current.text).join() ? "minor" : "patch";
  const lines = shown.text.split("\n"), before = older?.text.split("\n") ?? [];
  return (
    <>
      <div className="library">
        {list}
        <section className="library-editor" aria-label={shown.name}>
          <h2 className="sr-only">{shown.name}</h2>
          <div className="library-head">
            <input className="library-name" aria-label="Name" value={shown.name} maxLength={60} onChange={(e) => setDraft({ name: e.target.value, text: shown.text })} />
            <VersionStrip shown={3} versions={versions.map((v) => v.version)} current={current.version} onPick={(v) => pick(current.id, v)} tip={(v) => usedBy(usersOf(current.id, v).length)} />
            <DeleteButton label="Delete version" title={`Delete version ${current.version}`} onClick={() => ask("version")} />
            <div className="row library-tools">
              {versions.length > 1 && <select aria-label="Compare with" value={compare} onChange={(e) => setCompare(e.target.value)}><option value="">Compare</option>{versions.filter((v) => v.version !== current.version).map((v) => <option key={v.version} value={v.version}>vs {v.version}</option>)}</select>}
              <Button className="icon-button" aria-label="Copy as new template" title="Copy as new template" onClick={() => unlessDirty(() => create(current.type, current))}><Icon name="copy" /></Button>
            </div>
          </div>
          {older
            ? <div className="live diff">{before.filter((l) => l && !lines.includes(l)).map((l, i) => <div key={`r${i}`} className="gone">− {l}</div>)}{lines.map((l, i) => <div key={i} className={l && !before.includes(l) ? "new" : undefined}>{l || "\u00a0"}</div>)}</div>
            : <LiveMarkdown key={`${current.id}@${current.version}@${reset}`} value={shown.text} onChange={(text) => setDraft({ name: shown.name, text })} />}
          <PublishBar latest={versions[0].version} suggested={suggested} disabled={!draft || change.isPending} onPublish={(version) => publish({ id: current.id, type: current.type, name: shown.name, version, text: shown.text })}>
            {current.type === "artifact" && <label className="check"><input type="checkbox" checked={current.startsRound} onChange={(e) => { const starts = e.target.checked; change.mutate(() => api.library.setStartsRound(current.id, starts)); }} />Starts a round of work</label>}
            {draft && <Button weight="tertiary" onClick={() => { setDraft(null); setReset(reset + 1); }}>Discard changes</Button>}
          </PublishBar>
        </section>
      </div>
      <section className="panel by-type" aria-labelledby="by-type-title">
        <h2 id="by-type-title">Card description by type of item</h2>
        {CARDS.map(([type, label, checked]) => (
          <label key={type} className={checked ? undefined : "soon-field"} title={checked ? undefined : "Soon"}>
            <span className="small muted">{label}</span>
            <select value={library.cards[type] ?? ""} onChange={(e) => { const cards: CardTemplates = { ...library.cards, [type]: e.target.value || null }; change.mutate(() => api.library.setCards(cards)); }}>
              {newest.filter((t) => checked && t.type === "description").map((t) => <option key={t.id} value={t.id}>{t.name} {t.version}</option>)}
              <option value="">None</option>
            </select>
          </label>
        ))}
      </section>
      {deleting && (
        <ConfirmDialog title={deleting === "version" ? `Delete ${current.name} ${current.version}?` : `Delete ${current.name}?`} action={deleting === "version" ? "Delete version" : "Delete template"} disabled={change.isPending || (users.length > 0 && !chosen)} onConfirm={remove} onClose={() => setDeleting(null)}>
          <p>{deleting === "template" ? `The template and ${versions.length === 1 ? "its only version" : `all its ${versions.length} versions`} will be deleted.` : whole ? "This is the only version: the template is deleted too." : "This version will be deleted."}{retention > 0 && ` It can be restored in Config for ${retention} ${retention === 1 ? "day" : "days"}.`}</p>
          {users.length > 0 && <>
            <p>Used by {users.length}:</p>
            <ul className="used" aria-label="Used by" tabIndex={0}>{users.map((u) => <li key={u}>{u}</li>)}</ul>
            {choices.length === 0
              ? <p className="error">There is nothing to put in its place. Create another {current.type === "artifact" ? "template" : "card description"} first.</p>
              : <Field label="Replace with">{(c) => <select {...c} value={replacement} onChange={(e) => setReplacement(e.target.value)}><option value="" disabled>Choose…</option>{choices.map((t) => <option key={`${t.id}@${t.version}`} value={`${t.id}@${t.version}`}>{t.name} {t.version}</option>)}</select>}</Field>}
            <p className="muted small">The replacement also changes the workflow in force. Text already written on cards does not change.</p>
          </>}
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
