import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CAPABILITY_LABELS, ConnectorLogin, type SystemStatus } from "@nomos/shared";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { keys, useApi, useSystem } from "../api/context.ts";
import { RETENTION_DAYS, type NomosApi } from "../api/nomos-api.ts";
import { Icon } from "../components/icons.tsx";
import { SaveState } from "../components/save-status.tsx";
import { useToast } from "../components/toast.tsx";
import { Badge, Button, Field, Loaded, Panel, issueOf, messageOf } from "../components/ui.tsx";
import { AgentsPanel } from "./agents.tsx";

type Connector = SystemStatus["connector"];

export function Connectors() {
  return (
    <Loaded query={useSystem()}>{({ connector }) => (
      <>
        <ConnectorPanel connector={connector} />
        <Panel title={`What ${connector.name} offers`}>
          <ul className="list">
            {Object.entries(CAPABILITY_LABELS).map(([id, label]) => {
              const supported = connector.capabilities.includes(id);
              return <li key={id}><span>{label}</span><Badge tone={supported ? "ok" : "neutral"}>{supported ? "Supported" : "Not supported"}</Badge></li>;
            })}
          </ul>
        </Panel>
      </>
    )}</Loaded>
  );
}

export function Config() {
  return (
    <Loaded query={useSystem()}>{({ connector, database }) => (
      <>
        <AgentsPanel connector={connector} />
        <Panel title="Database" actions={<Badge tone={database.status === "ok" ? "ok" : "bad"}>{database.status === "ok" ? "Connected" : "Down"}</Badge>}>
          <p className="muted">{database.detail}</p>
        </Panel>
        <Deleted />
      </>
    )}</Loaded>
  );
}

/** #130: the mock where the demo data has retention; elsewhere the not-working box. */
function Deleted() {
  const retention = useApi().retention;
  return retention ? <RetentionMock retention={retention} /> : <Retention />;
}

function RetentionMock({ retention }: { retention: NonNullable<NomosApi["retention"]> }) {
  const queries = useQueryClient();
  const toast = useToast();
  const query = useQuery({ queryKey: ["retention"], queryFn: () => retention.get(), staleTime: 0 });
  const [typed, setTyped] = useState<string | null>(null);
  const [status, setStatus] = useState<"saved" | "saving">("saved");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Leaving the page before the pause ends still saves what was typed.
  const pending = useRef<number | null>(null);
  useEffect(() => () => { clearTimeout(timer.current); if (pending.current !== null) void retention.setDays(pending.current); }, [retention]);
  const reload = () => queries.invalidateQueries();
  const type = (value: string) => {
    const days = value.replace(/\D/g, "");
    setTyped(days);
    setStatus("saving");
    clearTimeout(timer.current);
    pending.current = Number(days);
    timer.current = setTimeout(() => { pending.current = null; void retention.setDays(Number(days)).then(() => setStatus("saved")).then(reload); }, 500);
  };
  const restore = useMutation({ mutationFn: (key: string) => retention.restore(key), onSuccess: () => { toast("Restored"); return reload(); }, onError: (error) => toast(messageOf(error)) });
  return (
    <Loaded query={query}>{({ days, items }) => (
      <Panel title="Deleted items" actions={<SaveState status={status} />}>
        <Field label="Keep deleted items for (days)">{(f) => <input {...f} className="level" inputMode="numeric" value={typed ?? String(days)} onChange={(e) => type(e.target.value)} />}</Field>
        <p className="muted small">0 deletes at once.</p>
        {items.length === 0 ? <p className="muted">{days > 0 ? "Nothing deleted is being kept." : "Nothing is being kept: with 0 days, what is deleted is gone at once. Type a number of days first."}</p> : (
          <ul className="list" aria-label="Deleted items">
            {items.map((item) => (
              <li key={item.key}>
                <span><strong>{item.name}</strong> <span className="muted small">{item.kind} · deleted {new Date(item.deletedAt).toLocaleString("en-US")} · {item.daysLeft} {item.daysLeft === 1 ? "day" : "days"} left</span></span>
                <Button disabled={restore.isPending} onClick={() => restore.mutate(item.key)}>Restore</Button>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    )}</Loaded>
  );
}

/** Not working yet: the number lives only on this screen, saving is only shown, and delete stays immediate. */
function Retention() {
  const [days, setDays] = useState(String(RETENTION_DAYS));
  const [status, setStatus] = useState<"saved" | "saving">("saved");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const type = (value: string) => {
    setDays(value.replace(/\D/g, ""));
    setStatus("saving");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setStatus("saved"), 500);
  };
  return (
    <Panel title="Deleted items" actions={<SaveState status={status} />}>
      <div className="soon-field" title="Soon">
        <Field label="Keep deleted items for (days)">{(f) => <input {...f} className="level" inputMode="numeric" value={days} onChange={(e) => type(e.target.value)} />}</Field>
      </div>
      <p className="note-soon small">Soon: today what is deleted is gone at once.</p>
    </Panel>
  );
}

/** Says first whether it works, where and as whom. The form only shows when there is something to fix or the person asks for it. */
export function ConnectorPanel({ connector }: { connector: Connector }) {
  const { status, name, detail, url, username } = connector;
  const [editing, setEditing] = useState(false);
  const connected = status === "ok";
  const title = { ok: `Connected to ${name}`, down: `${name} is not working`, off: `${name} is not connected` }[status];
  return (
    <Panel title={`Connector: ${name}`} actions={connected && !editing && <Button onClick={() => setEditing(true)}>Change connection</Button>}>
      <div className={`connection ${status}`} role="status" aria-label="Connection">
        <Icon name={connected ? "check" : "warning"} size={28} />
        <div>
          <p className="stat">{title}</p>
          <p className="muted">{connected ? <>{url} · account <strong>{username}</strong></> : status === "off" ? `Enter the address and the account of your ${name} to start.` : detail}</p>
        </div>
      </div>
      {(!connected || editing) && <ConnectorForm connector={connector} onDone={() => setEditing(false)} cancel={connected} />}
    </Panel>
  );
}

function ConnectorForm({ connector, onDone, cancel }: { connector: Connector; onDone: () => void; cancel: boolean }) {
  const api = useApi();
  const queries = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState({ url: connector.url ?? "", username: connector.username ?? "", password: "" });
  const [submitted, setSubmitted] = useState(false);
  const connect = useMutation({
    mutationFn: (login: ConnectorLogin) => api.system.connect(login),
    onSuccess: async (system) => {
      queries.setQueryData(keys.system, system);
      toast(`${system.connector.name} connected`);
      onDone();
      await queries.invalidateQueries({ queryKey: keys.projects });
    },
  });

  const parsed = ConnectorLogin.safeParse(form);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (parsed.success) connect.mutate(parsed.data);
  };
  const input = (field: keyof typeof form, label: string, props: { type?: string; placeholder?: string; autoComplete: string }) => (
    <Field label={label} error={submitted ? issueOf(parsed, field) : undefined}>
      {(c) => <input {...c} {...props} value={form[field]} onChange={(e) => setForm({ ...form, [field]: e.target.value })} />}
    </Field>
  );

  return (
    <form className="form" onSubmit={submit} noValidate>
      {input("url", "Address", { type: "url", placeholder: "https://taiga.example.com", autoComplete: "off" })}
      {input("username", "Account", { autoComplete: "off" })}
      {input("password", "Password", { type: "password", autoComplete: "new-password" })}
      <p className="muted small">The login is kept in the NOMOS database and the password is never shown again.{connector.url && ` Projects already imported point to this ${connector.name}: change the address only if it is still the same one.`}</p>
      {connect.isError && <p role="alert">{messageOf(connect.error)}</p>}
      <div className="row">
        <Button type="submit" weight="primary" disabled={connect.isPending}>{connect.isPending ? "Testing…" : "Test and save"}</Button>
        {cancel && <Button onClick={onDone}>Cancel</Button>}
      </div>
    </form>
  );
}
