import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CAPABILITY_LABELS, ConnectorLogin, type SystemStatus } from "@nomos/shared";
import { useState, type FormEvent } from "react";
import { keys, useApi, useBuild, useSystem } from "../api/context.ts";
import { useToast } from "../components/toast.tsx";
import { Badge, Button, Field, Loaded, Panel, messageOf, type Tone } from "../components/ui.tsx";

const TONE = { ok: "ok", down: "bad", off: "warn" } as const satisfies Record<string, Tone>;
const LABEL = { ok: "Healthy", down: "Down", off: "Not connected" } as const;
const Status = ({ of }: { of: keyof typeof TONE }) => <Badge tone={TONE[of]}>{LABEL[of]}</Badge>;

export function Config() {
  const build = useBuild();
  return (
    <>
      <Loaded query={useSystem()}>{({ connector, database }) => (
        <>
          <Panel title={`Connector: ${connector.name}`} actions={<Status of={connector.status} />}>
            <p className="muted">{connector.detail}</p>
            <ConnectorForm connector={connector} />
          </Panel>
          <div className="grid">
            <Panel title={`What ${connector.name} offers`}>
              <ul className="list">
                {Object.entries(CAPABILITY_LABELS).map(([id, label]) => {
                  const supported = connector.capabilities.includes(id);
                  return <li key={id}><span>{label}</span><Badge tone={supported ? "ok" : "neutral"}>{supported ? "Supported" : "Not supported"}</Badge></li>;
                })}
              </ul>
            </Panel>
            <Panel title="Database" actions={<Status of={database.status} />}><p className="muted">{database.detail}</p></Panel>
          </div>
        </>
      )}</Loaded>
      <Panel title="Server">
        <dl className="facts">
          <dt>Build</dt><dd>{build.data?.build ?? "Unknown"}</dd>
          <dt>Commit</dt><dd>{build.data?.commit ?? "Unknown"}</dd>
        </dl>
      </Panel>
    </>
  );
}

function ConnectorForm({ connector }: { connector: SystemStatus["connector"] }) {
  const api = useApi();
  const queries = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState({ url: connector.url ?? "", username: connector.username ?? "", password: "" });
  const [submitted, setSubmitted] = useState(false);
  const connect = useMutation({
    mutationFn: (login: ConnectorLogin) => api.system.connect(login),
    onSuccess: async (system) => {
      setSubmitted(false);
      setForm({ url: system.connector.url ?? "", username: system.connector.username ?? "", password: "" });
      queries.setQueryData(keys.system, system);
      toast(`${system.connector.name} connected`);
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
      <p className="muted small">The password is stored on the server and never shown again. Projects already imported point to this {connector.name}: change the address only if it is still the same one.</p>
      {connect.isError && <p role="alert">{messageOf(connect.error)}</p>}
      <Button type="submit" weight="primary" disabled={connect.isPending}>{connect.isPending ? "Testing…" : "Test and save"}</Button>
    </form>
  );
}
