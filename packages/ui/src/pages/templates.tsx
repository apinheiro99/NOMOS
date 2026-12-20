import { headings, latestVersions, compareReleases, type CardTemplates, type TemplateDraft, type TemplateLibrary, type TemplateVersion } from "@nomos/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { keys, useApi, useLibrary } from "../api/context.ts";
import { ConfirmDialog } from "../components/dialog.tsx";
import { LiveMarkdown } from "../components/live-markdown.tsx";
import { useToast } from "../components/toast.tsx";
import { Button, Field, Loaded, Panel, messageOf } from "../components/ui.tsx";
import { PublishBar, Uses, VersionStrip } from "../components/versioning.tsx";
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
    // A deletion can change workflows too.
    onSuccess: (saved) => { queries.setQueryData(keys.library, saved); return queries.invalidateQueries({ predicate: (q) => q.queryKey[0] !== keys.library[0] }); },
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
  const [replacement, setReplacement] = useState("");
  const uses = useQuery({ queryKey: ["usage"], queryFn: () => api.usage?.list() ?? [], staleTime: 0 }).data ?? [];
  const retention = useQuery({ queryKey: ["retention"], queryFn: async () => (await api.retention?.get()) ?? null, staleTime: 0 }).data?.days ?? 0;
  const usersOf = (templateId: string, version?: string) => [...new Set(uses.filter((u) => u.templateId === templateId && (version === undefined || u.version === version)).map((u) => u.where))];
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
    <Panel title="Library" actions={current && <><Button weight="primary" onClick={() => unlessDirty(() => create(current.type))}>+ Template</Button><Button weight="destructive" onClick={() => ask("template")}>Delete template</Button></>}>
      {(["artifact", "description"] as const).map((type) => (
        <div key={type} className="stack">
          <h3 className="small muted">{KINDS[type]}</h3>
          <ul className="names">{newest.filter((t) => t.type === type).map((t) => (
            <li key={t.id}><button type="button" aria-current={t.id === current?.id ? "true" : undefined} onClick={() => pick(t.id, t.version)}><span>{t.name}</span> <span className="muted small">{t.version}<Uses count={usersOf(t.id).length} /></span></button></li>
          ))}</ul>
          {!newest.some((t) => t.type === type) && <div className="row"><Button weight="tertiary" onClick={() => unlessDirty(() => create(type))}>+ {type === "artifact" ? "Template for moves" : "Card description"}</Button></div>}
        </div>
      ))}
    </Panel>
  );
  if (!current || !shown) return <div className="library">{list}<Panel title="No template"><p className="muted">The library is empty. What was deleted does not come back.</p></Panel></div>;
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
        <Panel title={shown.name} actions={<Button onClick={() => unlessDirty(() => create(current.type, current))}>Copy as new template</Button>}>
          <div className="row spread">
            <VersionStrip versions={versions.map((v) => v.version)} current={current.version} onPick={(v) => pick(current.id, v)} uses={(v) => usersOf(current.id, v).length} />
            <Button weight="destructive" onClick={() => ask("version")}>Delete version {current.version}</Button>
          </div>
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
        <ConfirmDialog title={deleting === "version" ? `Delete ${current.name} ${current.version}?` : `Delete ${current.name}?`} action={deleting === "version" ? "Delete version" : "Delete template"} disabled={change.isPending || (users.length > 0 && !chosen)} onConfirm={remove} onClose={() => setDeleting(null)}>
          <p>{deleting === "template" ? `The template and ${versions.length === 1 ? "its only version" : `all its ${versions.length} versions`} will be deleted.` : whole ? "This is the only version: the template is deleted too." : "This version will be deleted."} {retention > 0 ? `It can be restored in Config for ${retention} ${retention === 1 ? "day" : "days"}.` : "This is for good."}</p>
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
