import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AgentLogin, NewAgentToken, type AgentToken, type SystemStatus } from "@nomos/shared";
import { useEffect, useEffectEvent, useRef, useState, type FormEvent } from "react";
import { keys, useAgents, useApi } from "../api/context.ts";
import { Dialog } from "../components/dialog.tsx";
import { useToast } from "../components/toast.tsx";
import { Button, Field, Loaded, Panel, When, messageOf } from "../components/ui.tsx";

/** The MCP token of each agent: created here, shown once, revoked here. */
export function AgentsPanel({ connector, onTokenDialog }: { connector: SystemStatus["connector"]; onTokenDialog?: (open: boolean) => void }) {
  const api = useApi();
  const queries = useQueryClient();
  const toast = useToast();
  const agents = useAgents();
  const [creating, setCreatingState] = useState(false);
  const setCreating = (open: boolean) => { setCreatingState(open); onTokenDialog?.(open); };
  const [revoking, setRevoking] = useState<AgentToken | null>(null);
  const [logging, setLogging] = useState<AgentToken | null>(null);
  const revoke = useMutation({
    mutationFn: (id: string) => api.agents.revoke(id),
    onSuccess: ({ name }) => toast(`Token of ${name} revoked`),
    onError: (error) => toast(messageOf(error)),
    onSettled: () => {
      setRevoking(null);
      void queries.invalidateQueries({ queryKey: keys.agents });
    },
  });
  return (
    <Panel title="Agents that use MCP" actions={<Button onClick={() => setCreating(true)}>New token</Button>}>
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
      {revoking && (
        <Dialog title={`Revoke the token of ${revoking.name}?`} onClose={() => setRevoking(null)}>
          <div className="body">
            <p>{revoking.name} stops reaching NOMOS at once, in every project. You can create another token later.</p>
            <footer>
              <Button autoFocus onClick={() => setRevoking(null)}>Cancel</Button>
              <Button weight="destructive" disabled={revoke.isPending} onClick={() => revoke.mutate(revoking.id)}>Revoke token</Button>
            </footer>
          </div>
        </Dialog>
      )}
    </Panel>
  );
}

/** The account an agent acts with in the Connector. The password only goes in: it is never filled in again. */
function LoginDialog({ agent, onClose }: { agent: AgentToken; onClose: () => void }) {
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
  const error = (name: "username" | "password") => (submitted && !parsed.success ? parsed.error.issues.find((i) => i.path[0] === name)?.message : undefined);
  return (
    <Dialog title={`Login of ${agent.name}`} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <Field label="Account" error={error("username")}>{(c) => <input {...c} autoFocus autoComplete="off" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />}</Field>
        <Field label="Password" error={error("password")}>{(c) => <input {...c} type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />}</Field>
        <p className="muted small">What {agent.name} writes through NOMOS is recorded by the Connector in this account, which must be a member of the project. It is saved only after the Connector accepts it, and the password is never shown again.</p>
        {(save.isError || remove.isError) && <p role="alert">{messageOf(save.error ?? remove.error)}</p>}
        <footer>
          <Button onClick={onClose}>Cancel</Button>
          {agent.account && <Button weight="destructive" disabled={remove.isPending} onClick={() => remove.mutate()}>Remove</Button>}
          <Button type="submit" weight="primary" disabled={save.isPending}>Save</Button>
        </footer>
      </form>
    </Dialog>
  );
}

function TokenDialog({ onClose }: { onClose: () => void }) {
  const api = useApi();
  const queries = useQueryClient();
  const [name, setName] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const create = useMutation({
    mutationFn: (agent: string) => api.agents.create(agent),
    onSuccess: () => queries.invalidateQueries({ queryKey: keys.agents }),
  });
  const parsed = NewAgentToken.safeParse({ name });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (parsed.success) create.mutate(parsed.data.name);
  };
  if (create.data) return <CreatedToken {...create.data} onClose={onClose} />;
  return (
    <Dialog title="New agent token" onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <Field label="Agent" error={submitted && !parsed.success ? "Enter the name of the agent" : undefined}>{(c) => <input {...c} autoFocus maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
        <p className="muted small">Use the same name the agent has on the Actors page of each project. Its permissions come from there.</p>
        {create.isError && <p role="alert">{messageOf(create.error)}</p>}
        <footer><Button onClick={onClose}>Cancel</Button><Button type="submit" weight="primary" disabled={create.isPending}>Create token</Button></footer>
      </form>
    </Dialog>
  );
}

/** The token arrives already copied. */
function CreatedToken({ name, token, onClose }: { name: string; token: string; onClose: () => void }) {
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
