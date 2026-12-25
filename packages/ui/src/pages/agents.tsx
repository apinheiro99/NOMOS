import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AgentLogin, NewAgentToken, type AgentToken, type SystemStatus } from "@nomos/shared";
import { useEffect, useEffectEvent, useRef, useState, type FormEvent } from "react";
import { keys, useAgents, useApi } from "../api/context.ts";
import { ConfirmDialog, Dialog } from "../components/dialog.tsx";
import { useToast } from "../components/toast.tsx";
import { Button, Field, Loaded, Panel, When, issueOf, messageOf, DeleteButton } from "../components/ui.tsx";

/** The agents of a fresh NOMOS, for the first run. Afterwards they are looked after on the Actors page. */
export function AgentsPanel({ connector, onTokenDialog }: { connector: SystemStatus["connector"]; onTokenDialog?: (open: boolean) => void }) {
  const agents = useAgents();
  const [creating, setCreatingState] = useState(false);
  const setCreating = (open: boolean) => { setCreatingState(open); onTokenDialog?.(open); };
  const [revoking, setRevoking] = useState<AgentToken | null>(null);
  const [logging, setLogging] = useState<AgentToken | null>(null);
  return (
    <Panel title="Agents that use MCP" actions={<Button onClick={() => setCreating(true)}>+ Token</Button>}>
      <Loaded query={agents}>{(list) => list.length === 0 ? <p className="muted">No agent has its own token yet.</p> : (
        <ul className="list">
          {list.map((a) => (
            <li key={a.id}>
              <div><strong>{a.name}</strong><div className="muted small">Token created <When at={a.createdAt} /></div>
                <div className="muted small">{a.account ? <>Acts in {connector.name} as <strong>{a.account}</strong></> : <>Acts in {connector.name} as <strong>{connector.username ?? "the Connector account"}</strong>, the account of the Connector</>}</div></div>
              <Button weight="tertiary" aria-label={`Login of ${a.name}`} onClick={() => setLogging(a)}>Login</Button>
              <Button weight="tertiary" aria-label={`Revoke the token of ${a.name}`} onClick={() => setRevoking(a)}>Revoke</Button>
            </li>
          ))}
        </ul>
      )}</Loaded>
      {logging && <LoginDialog agent={logging} onClose={() => setLogging(null)} />}
      {creating && <NewActorDialog onClose={() => setCreating(false)} />}
      {revoking && <RevokeDialog agent={revoking} onClose={() => setRevoking(null)} />}
    </Panel>
  );
}

export function RevokeDialog({ agent, onClose }: { agent: AgentToken; onClose: () => void }) {
  const api = useApi();
  const queries = useQueryClient();
  const toast = useToast();
  const revoke = useMutation({
    mutationFn: () => api.agents.revoke(agent.id),
    onError: (error) => toast(messageOf(error)),
    onSettled: () => {
      onClose();
      void queries.invalidateQueries({ queryKey: keys.agents });
    },
  });
  return (
    <ConfirmDialog title={`Revoke the token of ${agent.name}?`} action="Revoke token" disabled={revoke.isPending} onConfirm={() => revoke.mutate()} onClose={onClose}>
      <p>{agent.name} stops reaching NOMOS at once, in every project. You can create another token later.</p>
    </ConfirmDialog>
  );
}

/** The account an agent acts with in the Connector. The password only goes in: it is never filled in again. */
export function LoginDialog({ agent, onClose }: { agent: AgentToken; onClose: () => void }) {
  const api = useApi();
  const queries = useQueryClient();
  const [form, setForm] = useState({ username: "", password: "" });
  const [submitted, setSubmitted] = useState(false);
  const done = () => { void queries.invalidateQueries({ queryKey: keys.agents }); onClose(); };
  const save = useMutation({ mutationFn: (login: AgentLogin) => api.agents.setLogin(agent.id, login), onSuccess: done });
  const remove = useMutation({ mutationFn: () => api.agents.removeLogin(agent.id), onSuccess: done });
  const parsed = AgentLogin.safeParse(form);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (parsed.success) save.mutate(parsed.data);
  };
  const error = (name: "username" | "password") => (submitted ? issueOf(parsed, name) : undefined);
  return (
    <Dialog title={`Login of ${agent.name}`} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <Field label="Account" error={error("username")}>{(c) => <input {...c} autoFocus autoComplete="off" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />}</Field>
        <Field label="Password" error={error("password")}>{(c) => <input {...c} type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />}</Field>
        <p className="muted small">What {agent.name} writes through NOMOS is recorded by the Connector in this account, which must be a member of the project. It is saved only after the Connector accepts it, and the password is never shown again.</p>
        {(save.isError || remove.isError) && <p role="alert">{messageOf(save.error ?? remove.error)}</p>}
        <footer>
          <Button onClick={onClose}>Cancel</Button>
          {agent.account && <DeleteButton label="Remove" disabled={remove.isPending} onClick={() => remove.mutate()} />}
          <Button type="submit" weight="primary" disabled={save.isPending}>Save</Button>
        </footer>
      </form>
    </Dialog>
  );
}

type NewActorProps = {
  /** Given, the person chooses between Person and Agent, and a person is added with this. */
  onPerson?: (account: string) => void;
  /** The agent exists and its login was accepted. */
  onAgent?: (account: string, created: boolean) => void;
  /** The project the new actor joins. A new agent is then created and joined in one request: all of it or nothing. */
  join?: { projectId: string; revision: number };
  /** Accounts that already take part. */
  taken?: readonly string[];
  onClose: () => void;
};

/** One window for a new actor: who it is, its Taiga account and, for an agent, its token. */
export function NewActorDialog({ onPerson, onAgent, join, taken = [], onClose }: NewActorProps) {
  const api = useApi();
  const queries = useQueryClient();
  const agents = useAgents(0).data ?? []; // read again on opening: an agent may have been created elsewhere
  const [kind, setKind] = useState<"person" | "agent">(onPerson ? "person" : "agent");
  const [login, setLogin] = useState({ username: "", password: "" });
  const [submitted, setSubmitted] = useState(false);
  // An agent is one for all projects, with one token: the ones not here yet are offered by name.
  const free = onPerson ? agents.filter((a) => !taken.some((t) => t.toLowerCase() === a.name.toLowerCase())) : [];
  const [picked, setPicked] = useState<string>();
  const chosen = kind === "agent" ? picked ?? free[0]?.name ?? "" : "";
  const account = chosen || login.username.trim();
  const same = (name: string) => name.toLowerCase() === account.toLowerCase();
  // An agent is one for all projects: one that exists already only joins.
  const existing = kind === "agent" ? agents.find((a) => same(a.name)) : undefined;
  const create = useMutation({
    mutationFn: async () => {
      // One request: a refused login leaves nothing behind.
      return api.agents.create(account, login.password, join);
    },
    onSuccess: async ({ name }) => { await queries.invalidateQueries({ queryKey: keys.agents }); onAgent?.(name, true); },
  });
  const error = {
    account: !NewAgentToken.safeParse({ name: account }).success ? "Enter the Taiga account" : taken.some(same) ? "This account already takes part" : undefined,
    password: kind === "agent" && !existing && !login.password ? "Enter the password" : undefined,
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (error.account || error.password) return;
    if (kind === "person") { onPerson!(account); onClose(); }
    else if (existing) { onAgent?.(existing.name, false); onClose(); }
    else create.mutate();
  };
  if (create.data) return (
    <Dialog title={`Token of ${create.data.name}`} onClose={onClose}>
      <div className="body">
        <p>Taiga account validated. The token is not shown again. The agent sends it as the Bearer token of MCP.</p>
        <CopyField label="Token" value={create.data.token} now />
        <CopyField label="MCP address" value={`${location.origin}/mcp`} />
        <HarnessSetup token={create.data.token} />
        <footer><Button weight="primary" onClick={onClose}>Done</Button></footer>
      </div>
    </Dialog>
  );
  return (
    <Dialog title={onPerson ? "Add actor" : "New agent"} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        {onPerson && (
          <fieldset className="fieldset">
            <legend>Type</legend>
            <div className="row">{(["person", "agent"] as const).map((k) => <label key={k} className="check"><input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} />{k === "person" ? "Person" : "Agent"}</label>)}</div>
          </fieldset>
        )}
        {kind === "agent" && free.length > 0 && <Field label="Agent" error={submitted && chosen ? error.account : undefined}>{(c) => <select {...c} value={chosen} onChange={(e) => setPicked(e.target.value)}>{free.map((a) => <option key={a.id} value={a.name}>{a.name}</option>)}<option value="">New agent…</option></select>}</Field>}
        {!chosen && <Field label="Taiga account" error={submitted ? error.account : undefined}>{(c) => <input {...c} autoFocus autoComplete="off" maxLength={60} value={login.username} onChange={(e) => setLogin({ ...login, username: e.target.value })} />}</Field>}
        {kind === "agent" && !existing && <Field label="Password" error={submitted ? error.password : undefined}>{(c) => <input {...c} type="password" autoComplete="new-password" value={login.password} onChange={(e) => setLogin({ ...login, password: e.target.value })} />}</Field>}
        {create.isError && <p role="alert">{messageOf(create.error)}</p>}
        <footer><Button onClick={onClose}>Cancel</Button><Button type="submit" weight="primary" disabled={create.isPending}>{kind === "agent" && !existing ? "Validate and create token" : "Add actor"}</Button></footer>
      </form>
    </Dialog>
  );
}

/** execCommand, because NOMOS may be opened over http, where navigator.clipboard does not exist. */
export function CopyField({ label, value, now = false }: { label: string; value: string; now?: boolean }) {
  const input = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const [copied, setCopied] = useState<boolean>();
  const copy = () => {
    input.current?.focus();
    input.current?.select();
    setCopied(document.execCommand("copy"));
  };
  const first = useEffectEvent(() => { if (now) copy(); });
  useEffect(() => first(), []);
  return (
    <div className="field">
      <Field label={label}>{(c) => {
        const shown = { ...c, ref: input, readOnly: true, value, onFocus: (e: { target: HTMLInputElement | HTMLTextAreaElement }) => e.target.select() };
        return value.includes("\n") ? <textarea {...shown} rows={value.split("\n").length + 2} /> : <input {...shown} />;
      }}</Field>
      <div className="row">
        <Button aria-label={`Copy ${label}`} onClick={copy}>Copy</Button>
        <span role="status" className="muted small">{copied === undefined ? "" : copied ? `${label} copied` : "The browser did not copy it. It is selected: copy it with the keyboard."}</span>
      </div>
    </div>
  );
}

/** What to copy so that the agent reaches NOMOS: a command where the program has one, and for any other the facts in words. */
const HARNESS = {
  claude: { name: "Claude Code", label: "Command for Claude Code", text: (url: string, token: string) => `claude mcp add --scope user --transport http nomos ${url} --header "Authorization: Bearer ${token}"` },
  opencode: { name: "OpenCode", label: "Command for OpenCode", text: (url: string, token: string) => `opencode mcp add nomos --url ${url} --header "Authorization=Bearer ${token}" --global` },
  other: {
    name: "Other", label: "Instructions to give the agent",
    text: (url: string, token: string) => {
      const { hostname, port, protocol, pathname } = new URL(url);
      return ["Add this MCP server to your user configuration, then list its tools to confirm it works.", "Name: nomos", "Transport: Streamable HTTP", `URL: ${url}`, `Host: ${hostname}`, `Port: ${port || (protocol === "https:" ? 443 : 80)}`, `Path: ${pathname}`, `Header: Authorization: Bearer ${token}`].join("\n");
    },
  },
};

function HarnessSetup({ token }: { token: string }) {
  const [harness, setHarness] = useState<keyof typeof HARNESS>("claude");
  const { label, text } = HARNESS[harness];
  return (
    <>
      <Field label="Agent runs in">{(c) => <select {...c} value={harness} onChange={(e) => setHarness(e.target.value as keyof typeof HARNESS)}>{Object.entries(HARNESS).map(([id, h]) => <option key={id} value={id}>{h.name}</option>)}</select>}</Field>
      <CopyField key={harness} label={label} value={text(`${location.origin}/mcp`, token)} />
    </>
  );
}
