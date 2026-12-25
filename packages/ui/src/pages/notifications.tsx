import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { NotificationSettings, WAKE_VARIABLES, type AgentToken } from "@nomos/shared";
import { useEffect, useRef, useState } from "react";
import { keys, useApi } from "../api/context.ts";
import { Dialog } from "../components/dialog.tsx";
import { SaveProblem } from "../components/save-status.tsx";
import { useSaving } from "../components/saving.tsx";
import { Badge, Button, EmptyState, ErrorState, Field, LinkButton, Loaded, Panel, When, messageOf } from "../components/ui.tsx";
import type { SaveStatus } from "../workflow/draft-saver.ts";
import { CopyField } from "./agents.tsx";

/** Typing saves by itself this long after the last key. */
const AUTOSAVE_MS = 500;

export function Notifications() {
  const api = useApi();
  const settings = useQuery({ queryKey: [...keys.notifications, "settings"], queryFn: () => api.notifications.settings() });
  return (
    <>
      <Loaded query={settings}>{(saved) => <Messages saved={saved} />}</Loaded>
      <Tokens />
      <Wakes />
    </>
  );
}

function Messages({ saved }: { saved: NotificationSettings }) {
  const api = useApi();
  const [text, setText] = useState(saved);
  const [status, setStatus] = useState<SaveStatus>("saved");
  useSaving(status === "saving");
  const [error, setError] = useState<string>();
  const boxes = useRef<Partial<Record<"text" | "assignedText", HTMLTextAreaElement | null>>>({});
  const last = useRef<"text" | "assignedText">("text");
  const agents = useQuery({ queryKey: keys.agents, queryFn: () => api.agents.list() });
  const [sent, setSent] = useState(false);
  const minutes = (key: "textWait" | "assignedEvery") => ({
    type: "number", step: 1, value: Number.isNaN(text[key]) ? "" : text[key],
    onChange: (e: { target: { value: string } }) => edit(key, e.target.value === "" ? NaN : Number(e.target.value)),
  });
  const ready = (agents.data ?? []).filter((a) => a.notifierCreatedAt);
  const [picked, setPicked] = useState<string>();
  const target = ready.find((a) => a.id === picked) ?? ready[0];
  const test = useMutation({
    mutationFn: (agentId: string) => api.notifications.test(agentId),
    onSuccess: () => { setSent(true); setTimeout(() => setSent(false), 1000); },
  });
  const save = useMutation({
    mutationFn: (next: NotificationSettings) => api.notifications.saveSettings(next),
    onSuccess: () => { setStatus("saved"); setError(undefined); },
    onError: (e) => { setStatus("conflict"); setError(messageOf(e)); },
  });
  const edit = (field: keyof NotificationSettings, value: string | number) => { setText((t) => ({ ...t, [field]: value })); setStatus("saving"); };
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    // A number being typed (empty, or out of range) is not sent: the status stays "saving" until it is one.
    const numbers = NotificationSettings.pick({ textWait: true, assignedEvery: true }).safeParse(text);
    if (!numbers.success) return;
    const timer = setTimeout(() => save.mutate(text), AUTOSAVE_MS);
    return () => clearTimeout(timer);
  }, [text]);
  const insert = (variable: string) => {
    const field = last.current, box = boxes.current[field];
    const at = box?.selectionStart ?? text[field].length;
    const end = box?.selectionEnd ?? at;
    edit(field, text[field].slice(0, at) + variable + text[field].slice(end));
    requestAnimationFrame(() => { box?.focus(); box?.setSelectionRange(at + variable.length, at + variable.length); });
  };
  return (
    <Panel title="Wake messages" actions={<><SaveProblem status={status} /><span className="test-to"><label className="muted" htmlFor="test-to">Test to</label><select id="test-to" className="level" disabled={!target} value={target?.id ?? ""} onChange={(e) => setPicked(e.target.value)}>{ready.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select><Button weight="secondary" disabled={test.isPending || !target} onClick={() => test.mutate(target!.id)}>{sent ? "Test sent" : "Send test"}</Button></span></>}>
      <div className="wake-row">
        <Field label="Card moved">{(c) => <textarea {...c} ref={(el) => { boxes.current.text = el; }} rows={4} value={text.text} onFocus={() => { last.current = "text"; }} onChange={(e) => edit("text", e.target.value)} />}</Field>
        <div className="wait">
          <Field label="Wait (min)">{(c) => <input {...c} min={0} {...minutes("textWait")} />}</Field>
          <p className="muted small">0 sends it on the next check, within 30 s.</p>
        </div>
      </div>
      <div className="wake-row">
        <Field label="Card waiting">{(c) => <textarea {...c} ref={(el) => { boxes.current.assignedText = el; }} rows={3} value={text.assignedText} onFocus={() => { last.current = "assignedText"; }} onChange={(e) => edit("assignedText", e.target.value)} />}</Field>
        <div className="wait">
          <Field label="Every (min)">{(c) => <input {...c} min={1} {...minutes("assignedEvery")} />}</Field>
          <p className="muted small">Sent again while the card stays stopped. Minimum 1.</p>
        </div>
      </div>
      {(error || test.isError) && <p role="alert" className="error">{error ?? messageOf(test.error)}</p>}
      <p className="muted small">Card waiting is for work found assigned to the agent with no move to tell, so it takes only {'{project}'} and {'{card}'}. Click a variable to add it to the message you are editing. Saved as you type.</p>
      <div className="vars" role="group" aria-label="Variables">
        {Object.entries(WAKE_VARIABLES).map(([variable, meaning]) => <Button key={variable} weight="secondary" title={meaning} onClick={() => insert(variable)}><code>{variable}</code></Button>)}
      </div>
    </Panel>
  );
}

/** One line that downloads the plugin from this NOMOS and installs it for the user, already configured. Running it again updates. */
const installCommand = (origin: string, token: string) =>
  `curl -fsS -H "authorization: Bearer ${token}" ${origin}/claude-plugin.zip -o ~/.nomos-plugin.zip && unzip -qo ~/.nomos-plugin.zip -d ~/.nomos-plugin && claude plugin marketplace add ~/.nomos-plugin && claude plugin install nomos@nomos --config url=${origin} --config token=${token}`;

function Tokens() {
  const api = useApi();
  const queries = useQueryClient();
  const agents = useQuery({ queryKey: keys.agents, queryFn: () => api.agents.list() });
  const [shown, setShown] = useState<{ agent: string; token: string }>();
  const [installing, setInstalling] = useState(false);
  const refresh = () => queries.invalidateQueries({ queryKey: keys.agents });
  const create = useMutation({ mutationFn: (agent: AgentToken) => api.agents.createNotifier(agent.id).then((c) => ({ agent: agent.name, token: c.token })), onSuccess: (made) => { setShown(made); void refresh(); } });
  const revoke = useMutation({ mutationFn: (agent: AgentToken) => api.agents.revokeNotifier(agent.id), onSuccess: () => { setShown(undefined); void refresh(); } });
  return (
    <Panel title="Notifier tokens" actions={<><span className="muted small">One per agent. It only lists what is waiting and cannot move work.</span><LinkButton href="/chrome-extension.zip">Download Chrome extension</LinkButton><Button weight="secondary" onClick={() => setInstalling(true)}>Install in Claude Code</Button></>}>
      <Loaded query={agents}>{(list) => list.length === 0 ? (
        <EmptyState title="No agents yet">Add an agent on the Actors page, then make its token here.</EmptyState>
      ) : (
        <div className="rows" role="table" aria-label="Notifier tokens">
          <div className="h" role="row"><span role="columnheader">Agent</span><span role="columnheader">Created</span><span role="columnheader">Last wake</span><span role="columnheader"><span className="sr-only">Actions</span></span></div>
          {list.map((a) => (
            <div key={a.id} role="row">
              <strong role="cell">{a.name}</strong>
              <span role="cell" className={a.notifierCreatedAt ? "" : "muted"}>{a.notifierCreatedAt ? <When at={a.notifierCreatedAt} /> : "No token"}</span>
              <span role="cell" className="muted">{a.lastWake ? <When at={a.lastWake} /> : "never"}</span>
              <span role="cell" className="row">
                <Button weight={a.notifierCreatedAt ? "secondary" : "primary"} disabled={create.isPending} onClick={() => create.mutate(a)}>{a.notifierCreatedAt ? "Generate new" : "Generate token"}</Button>
                {a.notifierCreatedAt && <Button weight="destructive" disabled={revoke.isPending} onClick={() => revoke.mutate(a)}>Revoke</Button>}
              </span>
            </div>
          ))}
        </div>
      )}</Loaded>
      {(create.isError || revoke.isError) && <p role="alert" className="error">{messageOf(create.error ?? revoke.error)}</p>}
      {shown && (
        <div className="shown">
          <p className="small warn">Token of {shown.agent}. Shown once: paste it in the extension or the runner now. NOMOS keeps only a fingerprint.</p>
          <CopyField label="Notifier token" value={shown.token} />
        </div>
      )}
      {installing && (
        <Dialog title="Install in Claude Code" onClose={() => setInstalling(false)}>
          <div className="body">
            {shown && (agents.data ?? []).some((a) => a.name === shown.agent) ? (
              <>
                <p>Paste this once in a terminal of the machine (Linux or macOS). It carries the token of {shown.agent}. Then, in any chat: <code>/nomos project</code>.</p>
                <CopyField label="Install command" value={installCommand(location.origin, shown.token)} />
              </>
            ) : (
              <>
                <p>Choose the agent. A new token replaces its previous one, so clients using the old one stop.</p>
                <p className="row">{(agents.data ?? []).map((a) => <Button key={a.id} weight="secondary" disabled={create.isPending} onClick={() => create.mutate(a)}>Command for {a.name}</Button>)}</p>
              </>
            )}
            {create.isError && <p role="alert">{messageOf(create.error)}</p>}
            <footer><Button weight="primary" onClick={() => setInstalling(false)}>Close</Button></footer>
          </div>
        </Dialog>
      )}
    </Panel>
  );
}

const RESULT = { sent: ["ok", "Sent"], failed: ["bad", "Failed"] } as const;

function Wakes() {
  const api = useApi();
  const wakes = useQuery({ queryKey: [...keys.notifications, "wakes"], queryFn: () => api.notifications.wakes(), refetchInterval: 15_000 });
  return (
    <Panel title="Wake log" actions={<span className="muted small">Ids and times only, never the message text</span>}>
      {wakes.isError ? <ErrorState error={wakes.error} retry={() => void wakes.refetch()} /> : (
        <Loaded query={wakes}>{(list) => list.length === 0 ? (
          <EmptyState title="No wakes yet">A wake appears here when a client says it woke an agent.</EmptyState>
        ) : (
          <div className="rows log" role="table" aria-label="Wake log">
            <div className="h" role="row"><span role="columnheader">When</span><span role="columnheader">Project</span><span role="columnheader">Agent</span><span role="columnheader">Card</span><span role="columnheader">Moved</span><span role="columnheader">Result</span></div>
            {list.map((w) => (
              <div key={w.id} role="row">
                <span role="cell"><When at={w.at} /></span><span role="cell">{w.projectName ?? "Unknown"}</span><span role="cell">{w.agent}</span><span role="cell">{w.itemRef === 0 ? "Test" : `#${w.itemRef}`}</span>
                <span role="cell">{w.itemRef === 0 ? "Test message" : w.fromState && w.toState ? `${w.fromState} → ${w.toState}` : "Assigned work"}</span>
                <span role="cell"><Badge tone={RESULT[w.result][0]}>{RESULT[w.result][1]}</Badge></span>
              </div>
            ))}
          </div>
        )}</Loaded>
      )}
    </Panel>
  );
}
