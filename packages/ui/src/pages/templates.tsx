import { UsersPopover } from "../components/users-popover.tsx";
import { headings, latestVersions, compareReleases, type CardTemplates, type TemplateChanges, type TemplateLibrary, type TemplateVersion } from "@nomos/shared";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { keys, useApi, useLibrary } from "../api/context.ts";
import { ConfirmDialog } from "../components/dialog.tsx";
import { LiveMarkdown } from "../components/live-markdown.tsx";
import { Icon } from "../components/icons.tsx";
import { SidePane } from "../components/side-pane.tsx";
import { useToast } from "../components/toast.tsx";
import { Button, DeleteButton, Field, Loaded, messageOf } from "../components/ui.tsx";
import { PublishBar, VersionStrip, type Level } from "../components/versioning.tsx";
import { useEscape } from "../components/use-escape.ts";
import { lineDiff } from "../line-diff.ts";
import { useLeaveGuard } from "../router.ts";

const REQUIREMENTS = [["required", "Required"], ["required_allow_none", "Required, None allowed"], ["optional", "Optional"]] as const;

const labelOf = (requirement: Requirement) => REQUIREMENTS.find(([value]) => value === requirement)![1];
const usedBy = (n: number) => (n === 0 ? "Not used" : `Used by ${n}`);
const KINDS = { artifact: "For moves", description: "For cards" } as const;
type Requirement = (typeof REQUIREMENTS)[number][0];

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
    // A deletion can change workflows too. A preview is never asked again: its key changes with the version it was made from.
    onSuccess: (saved) => { queries.setQueryData(keys.library, saved); return queries.invalidateQueries({ predicate: (q) => q.queryKey[0] !== keys.library[0] && q.queryKey[0] !== "template-preview" }); },
    onError: (error) => toast(messageOf(error)),
  });
  const [open, setOpen] = useState({ id: "implementation-blueprint", version: "" });
  const [reset, setReset] = useState(0);
  const [level, setLevel] = useState<Level | null>(null);
  const [compare, setCompare] = useState("");
  const [draft, setDraft] = useState<string | null>(null);
  /** The requirements chosen and not published yet, by heading. */
  const [chosenRules, setChosenRules] = useState<Record<string, Requirement>>({});
  const [notes, setNotes] = useState<string | null>(null);
  /** The name being typed. It saves by itself when the field is left, apart from the text and its Publish. */
  const [typed, setTyped] = useState<string | null>(null);
  const newest = latestVersions(library.versions).sort((a, b) => a.name.localeCompare(b.name));
  const id = newest.some((t) => t.id === open.id) ? open.id : newest[0]?.id;
  const versions = library.versions.filter((t) => t.id === id).sort((a, b) => compareReleases(b.version, a.version));
  const current: TemplateVersion | undefined = versions.find((t) => t.version === open.version) ?? versions[0];
  const older = versions.find((v) => v.version === compare);
  useEscape(() => setCompare(""));
  const text = draft ?? current?.text ?? "";
  const forget = () => { setDraft(null); setChosenRules({}); setNotes(null); setLevel(null); };
  const show = (id: string, version: string) => { setOpen({ id, version }); forget(); setTyped(null); setCompare(""); };
  const discard = () => { forget(); setReset(reset + 1); };
  // Only the newest version is written on: a new one is published from it.
  const readOnly = current !== versions[0];
  const fixed = (name: string) => current?.type === "description" && name === "Execution Type";
  const saved = (name: string): Requirement => (current ? savedIn(current, name) : "required_allow_none");
  const requirement = (name: string): Requirement => (fixed(name) ? "required" : Object.hasOwn(chosenRules, name) ? chosenRules[name] : saved(name));
  const savedIn = (v: TemplateVersion, name: string): Requirement => (fixed(name) ? "required" : Object.hasOwn(v.fieldRules, name) ? v.fieldRules[name].requirement : "required_allow_none");
  // Typing and erasing where nothing was ever written is no change: not known stays apart from none.
  const written = notes === null || (notes === "" && current?.agentInstructions === null) ? (current?.agentInstructions ?? null) : notes;
  const sections = [...new Set(headings(text))];
  const dirty = (draft !== null && draft !== current?.text) || sections.some((n) => requirement(n) !== saved(n)) || written !== (current?.agentInstructions ?? null);
  // What the compared version asked differently, apart from its text.
  const before = older ? [...new Set(headings(older.text))] : [];
  const ruleChanges = older ? [
    ...sections.flatMap((n) => (!before.includes(n) ? [`${n}: added, ${labelOf(requirement(n))}`] : savedIn(older, n) !== requirement(n) ? [`${n}: ${labelOf(savedIn(older, n))} → ${labelOf(requirement(n))}`] : [])),
    ...before.filter((n) => !sections.includes(n)).map((n) => `${n}: removed, was ${labelOf(savedIn(older, n))}`),
  ] : [];
  const notesChanged = older !== undefined && older.agentInstructions !== written;
  const known = (notes: string | null) => (notes === null ? "not available" : notes === "" ? "none" : "written");
  // A heading that leaves the text takes its rule with it: written again, it starts as a new one.
  const write = (next: string) => {
    const kept = new Set(headings(next));
    const gone = sections.filter((name) => !kept.has(name));
    if (gone.length > 0) setChosenRules((chosen) => ({ ...chosen, ...Object.fromEntries(gone.map((name) => [name, "required_allow_none" as const])) }));
    setDraft(next);
  };
  // What the person was doing when the draft stood in the way.
  const [leaving, setLeaving] = useState<(() => void) | null>(null);
  const unlessDirty = (go: () => void) => (dirty ? setLeaving(() => go) : go());
  const pick = (to: string, version: string) => { if (to !== current?.id || version !== current.version) unlessDirty(() => show(to, version)); };
  useLeaveGuard(dirty, (go) => setLeaving(() => go));
  /** What is being deleted: one version of the open template, or the whole of it. */
  const [deleting, setDeleting] = useState<"version" | "template" | null>(null);
  const [replacement, setReplacement] = useState("");
  const uses = useQuery({ queryKey: ["usage"], queryFn: () => api.usage.list(), staleTime: 0 }).data ?? [];
  const retention = useQuery({ queryKey: ["retention"], queryFn: async () => await api.retention.get(), staleTime: 0 }).data?.days ?? 0;
  const usersOf = (templateId: string, version?: string) => [...new Set(uses.filter((u) => u.templateId === templateId && (version === undefined || u.version === version)).map((u) => u.where))];
  const ask = (what: "version" | "template") => { setReplacement(""); setDeleting(what); };
  const rename = () => {
    const name = typed?.trim();
    if (!current || !name || name === current.name) return setTyped(null);
    change.mutate(() => api.library.rename(current.id, name, current.name), { onSuccess: () => { setTyped(null); }, onError: () => setTyped(null) });
  };
  /** NOMOS answers with the version it wrote; the screen reads the library again and opens it. */
  const open_ = (make: () => Promise<TemplateVersion>) => {
    let made: TemplateVersion | undefined;
    change.mutate(async () => { made = await make(); return api.library.get(); }, { onSuccess: () => show(made!.id, made!.version) });
  };
  const create = (type: TemplateVersion["type"], from?: TemplateVersion) => open_(() => api.library.create({ type, ...(from && { from: { id: from.id, version: from.version } }) }));
  const remove = () => {
    const version = deleting === "version" ? current.version : undefined;
    const to = choices.find((t) => `${t.id}@${t.version}` === replacement);
    setDeleting(null);
    change.mutate(() => api.library.remove(current.id, version, to && { id: to.id, version: to.version }), { onSuccess: () => { show(current.id, ""); } });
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
                <UsersPopover users={usersOf(t.id)} name={t.name}>{(control) => <button type="button" {...control} aria-current={t.id === current?.id ? "true" : undefined} onClick={() => pick(t.id, t.version)}>{t.name}</button>}</UsersPopover>
              </li>
            ))}</ul>
            {!newest.some((t) => t.type === type) && <Button weight="tertiary" onClick={() => unlessDirty(() => create(type))}>+ {type === "artifact" ? "Template for moves" : "Card description"}</Button>}
          </div>
        ))}
      </section>
    </SidePane>
  );
  const changes: TemplateChanges = { baseVersion: current?.version ?? "", text, agentInstructions: written, requirements: Object.fromEntries(sections.map((n) => [n, requirement(n)])), ...(level && { level }) };
  // The number is NOMOS's to calculate: the same answer an agent gets over MCP.
  const proposal = useQuery({ queryKey: ["template-preview", id, changes], queryFn: () => api.library.preview(id!, changes), enabled: current !== undefined && !readOnly, placeholderData: keepPreviousData, staleTime: 0, gcTime: 0, retry: false });
  if (!current) return <div className="library">{list}<section className="library-editor" aria-label="No template"><h2>No template</h2><p className="muted">The library is empty.</p></section></div>;
  // Deleting the only version deletes the template.
  const whole = deleting === "template" || versions.length === 1;
  const users = whole ? usersOf(current.id) : usersOf(current.id, current.version);
  const choices = library.versions.filter((t) => t.type === current.type && (whole ? t.id !== current.id : t.id === current.id && t.version !== current.version))
    .sort((a, b) => a.name.localeCompare(b.name) || compareReleases(b.version, a.version));
  const chosen = choices.find((t) => `${t.id}@${t.version}` === replacement);
  return (
    <>
      <div className="library">
        {list}
        <section className="library-editor" aria-label={current.name}>
          <h2 className="sr-only">{current.name}</h2>
          <div className="library-head">
            <input className="library-name" aria-label="Name" readOnly={readOnly} value={typed ?? current.name} maxLength={60} onChange={(e) => setTyped(e.target.value)} onBlur={rename} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") setTyped(null); }} />
            <VersionStrip shown={3} versions={versions.map((v) => v.version)} current={current.version} onPick={(v) => pick(current.id, v)} tip={(v) => usedBy(usersOf(current.id, v).length)} />
            <DeleteButton label="Delete version" title={`Delete version ${current.version}`} onClick={() => ask("version")} />
            <div className="row library-tools">
              {versions.length > 1 && <select aria-label="Compare with" value={compare} onChange={(e) => setCompare(e.target.value)}><option value="">Compare</option>{versions.filter((v) => v.version !== current.version).map((v) => <option key={v.version} value={v.version}>vs {v.version}</option>)}</select>}
              {older && <Button onClick={() => setCompare("")}>× Stop comparing</Button>}
              <Button className="icon-button" aria-label="Copy as new template" title="Copy as new template" onClick={() => unlessDirty(() => create(current.type, current))}><Icon name="copy" /></Button>
            </div>
          </div>
          <details className="box settings">
            <summary>Agent Instructions</summary>
            <div className="settings-body">
              <textarea aria-label="Agent Instructions" rows={8} maxLength={50_000} readOnly={readOnly} value={written ?? ""} onChange={(e) => setNotes(e.target.value)} />
              <p className="muted small">{written === null ? "Agent Instructions are not available for this version." : "Agent Instructions guide the agent that writes. They are never part of the card or the artifact."}</p>
            </div>
          </details>
          <details className="box text-box" open>
            <summary>Template Text</summary>
            {older && (
              <section className="setting-changes" aria-label="Changes in settings" tabIndex={0}>
                {ruleChanges.length === 0 && !notesChanged && <p className="muted small">Field rules and Agent Instructions are the same.</p>}
                {ruleChanges.length > 0 && <ul>{ruleChanges.map((change) => <li key={change}>{change}</li>)}</ul>}
                {notesChanged && <>
                  <p className="small">Agent Instructions: {known(older.agentInstructions) === known(written) ? "changed" : `${known(older.agentInstructions)} → ${known(written)}`}</p>
                  {lineDiff(older.agentInstructions ?? "", written ?? "").filter((l) => l.change !== "same" && l.text !== "").map((l, i) => <div key={i} className={l.change}>{l.change === "gone" ? "−" : "+"} {l.text}</div>)}
                </>}
              </section>
            )}
            {older
              ? <div className="live diff" tabIndex={0}>{lineDiff(older.text, text).map((l, i) => <div key={i} className={l.change === "same" ? undefined : l.change}>{l.change === "gone" ? `− ${l.text}` : l.change === "new" ? `+ ${l.text}` : l.text || "\u00a0"}</div>)}</div>
              : <LiveMarkdown key={`${current.id}@${current.version}@${reset}`} value={text} onChange={write} readOnly={readOnly} />}
          </details>
          <details className="box settings">
            <summary>Template Settings</summary>
            <div className="settings-body">
              <dl>
                <dt>Id</dt><dd>{current.id}</dd>
                <dt>Type</dt><dd>{KINDS[current.type]}</dd>
                <dt>Version</dt><dd>{current.version}</dd>
              </dl>
              <fieldset disabled={readOnly}>
                <legend>Field rules</legend>
                {sections.map((name) => (
                  <label key={name} className="rule">
                    <span>{name}</span>
                    <select value={requirement(name)} disabled={fixed(name)} onChange={(e) => setChosenRules({ ...chosenRules, [name]: e.target.value as Requirement })}>
                      {REQUIREMENTS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                  </label>
                ))}
              </fieldset>
              <p className="muted small">No insertable fields for this template.</p>
            </div>
          </details>
          {readOnly
            ? <p className="muted small">Read only. Open version {versions[0].version} to change this template.</p>
            : <PublishBar latest={versions[0].version} suggested={proposal.data?.level ?? "patch"} proposed={proposal.data?.version ?? ""} level={level} onLevel={setLevel} disabled={!dirty || change.isPending || proposal.isPlaceholderData} onPublish={(_, choice) => open_(() => api.library.revise(current.id, { ...changes, ...choice }))}>
                {current.type === "artifact" && <label className="check"><input type="checkbox" checked={current.startsRound} onChange={(e) => { const starts = e.target.checked; change.mutate(() => api.library.setStartsRound(current.id, starts)); }} />Starts a round of work</label>}
                {proposal.error && <span className="error">{messageOf(proposal.error)}</span>}
                {dirty && <Button weight="tertiary" onClick={discard}>Discard changes</Button>}
              </PublishBar>}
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
        <ConfirmDialog title="Discard unpublished changes?" action="Discard changes" cancel="Keep editing" onClose={() => setLeaving(null)} onConfirm={() => { setLeaving(null); discard(); leaving(); }}>
          <p>Your changes to <strong>{current.name} {current.version}</strong> are not published. If you discard them, they cannot be recovered.</p>
        </ConfirmDialog>
      )}
    </>
  );
}
