import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CAPABILITY_LABELS, ConnectorLogin, type SystemStatus } from "@nomos/shared";
import { useState, type FormEvent } from "react";
import { keys, useApi, useSystem } from "../api/context.ts";
import { Icon } from "../components/icons.tsx";
import { useToast } from "../components/toast.tsx";
import { Badge, Button, Field, Loaded, Panel, messageOf } from "../components/ui.tsx";
import { AgentsPanel } from "./agents.tsx";
import { TemplatePanel } from "./template.tsx";

type Connector = SystemStatus["connector"];

export function Config() {
  return (
    <Loaded query={useSystem()}>{({ connector, database }) => (
      <>
        <ConnectorPanel connector={connector} />
        <AgentsPanel connector={connector} />
        <TemplatePanel />
        <div className="grid">
          <Panel title={`What ${connector.name} offers`}>
            <ul className="list">
              {Object.entries(CAPABILITY_LABELS).map(([id, label]) => {
                const supported = connector.capabilities.includes(id);
                return <li key={id}><span>{label}</span><Badge tone={supported ? "ok" : "neutral"}>{supported ? "Supported" : "Not supported"}</Badge></li>;
              })}
            </ul>
          </Panel>
          <Panel title="Database" actions={<Badge tone={database.status === "ok" ? "ok" : "bad"}>{database.status === "ok" ? "Connected" : "Down"}</Badge>}>
            <p className="muted">{database.detail}</p>
          </Panel>
        </div>
      </>
    )}</Loaded>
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
    <Field label={label} error={submitted ? parsed.error?.issues.find((i) => i.path[0] === field)?.message : undefined}>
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
