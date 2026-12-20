import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AgentLogin, NewAgentToken, type AgentToken, type CreatedAgentToken, type SystemStatus } from "@nomos/shared";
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
      {creating && <TokenDialog onClose={() => setCreating(false)} />}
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
    onSuccess: ({ name }) => toast(`Token of ${name} revoked`),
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
  const toast = useToast();
  const [form, setForm] = useState({ username: "", password: "" });
  const [submitted, setSubmitted] = useState(false);
  const done = (message: string) => () => { toast(message); void queries.invalidateQueries({ queryKey: keys.agents }); onClose(); };
  const save = useMutation({ mutationFn: (login: AgentLogin) => api.agents.setLogin(agent.id, login), onSuccess: done(`Login of ${agent.name} saved`) });
  const remove = useMutation({ mutationFn: () => api.agents.removeLogin(agent.id), onSuccess: done(`${agent.name} acts with the account of the Connector again`) });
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

export function TokenDialog({ onClose }: { onClose: (created?: CreatedAgentToken) => void }) {
  const api = useApi();
  const queries = useQueryClient();
  const [name, setName] = useState("");
  const [login, setLogin] = useState({ username: "", password: "" });
  const toast = useToast();
  const [submitted, setSubmitted] = useState(false);
  const create = useMutation({
    mutationFn: async (agent: string) => {
      const created = await api.agents.create(agent);
      // The agent exists by now: a refused login is said, and the token is still shown.
      if (login.username) await api.agents.setLogin(created.id, login).catch((error: unknown) => toast(messageOf(error)));
      return created;
    },
    onSuccess: () => queries.invalidateQueries({ queryKey: keys.agents }),
  });
  const parsed = NewAgentToken.safeParse({ name });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (parsed.success) create.mutate(parsed.data.name);
  };
  if (create.data) return <CreatedToken {...create.data} onClose={() => onClose(create.data)} />;
  return (
    <Dialog title="New agent" onClose={() => onClose()}>
      <form onSubmit={submit} noValidate>
        <Field label="Name" error={submitted && !parsed.success ? "Enter the name of the agent" : undefined}>{(c) => <input {...c} autoFocus maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
        <Field label="Taiga account (optional)">{(c) => <input {...c} autoComplete="off" value={login.username} onChange={(e) => setLogin({ ...login, username: e.target.value })} />}</Field>
        <Field label="Taiga password">{(c) => <input {...c} type="password" autoComplete="new-password" value={login.password} onChange={(e) => setLogin({ ...login, password: e.target.value })} />}</Field>
        <p className="muted small">One agent for all projects. Without an account it writes with the account of the Connector.</p>
        {create.isError && <p role="alert">{messageOf(create.error)}</p>}
        <footer><Button onClick={() => onClose()}>Cancel</Button><Button type="submit" weight="primary" disabled={create.isPending}>Create token</Button></footer>
      </form>
    </Dialog>
  );
}

/** The token arrives already copied. */
export function CreatedToken({ name, token, onClose }: { name: string; token: string; onClose: () => void }) {
  return (
    <Dialog title={`Token of ${name}`} onClose={onClose}>
      <div className="body">
        <p>It is not shown again. The agent sends it as the Bearer token of MCP.</p>
        <CopyField label="Token" value={token} now />
        <CopyField label="Command for Claude Code" value={`claude mcp add --scope user --transport http nomos ${location.origin}/mcp --header "Authorization: Bearer ${token}"`} />
        <footer><Button weight="primary" onClick={onClose}>Done</Button></footer>
      </div>
    </Dialog>
  );
}

/** execCommand, because NOMOS may be opened over http, where navigator.clipboard does not exist. */
function CopyField({ label, value, now = false }: { label: string; value: string; now?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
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
      <Field label={label}>{(c) => <input {...c} ref={input} readOnly value={value} onFocus={(e) => e.target.select()} />}</Field>
      <div className="row">
        <Button aria-label={`Copy ${label}`} onClick={copy}>Copy</Button>
        <span role="status" className="muted small">{copied === undefined ? "" : copied ? `${label} copied` : "The browser did not copy it. It is selected: copy it with the keyboard."}</span>
      </div>
    </div>
  );
}
