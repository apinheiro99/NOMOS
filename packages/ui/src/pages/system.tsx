import { useBuild, useSystem } from "../api/context.ts";
import { Badge, Loaded, Panel, type Tone } from "../components/ui.tsx";

const TONE = { ok: "ok", degraded: "warn", down: "bad" } as const satisfies Record<string, Tone>;
const LABEL = { ok: "Healthy", degraded: "Degraded", down: "Down" } as const;

export function System() {
  const build = useBuild();
  return (
    <>
      <Panel title="Server">
        <dl className="facts">
          <dt>Build</dt><dd>{build.data?.build ?? "Unknown"}</dd>
          <dt>Commit</dt><dd>{build.data?.commit ?? "Unknown"}</dd>
        </dl>
      </Panel>
      <Loaded query={useSystem()}>{(system) => (
        <div className="grid">
          <Panel title="Database" actions={<Badge tone={TONE[system.database.status]}>{LABEL[system.database.status]}</Badge>}>
            <dl className="facts"><dt>Environment</dt><dd>{system.environment}</dd><dt>Detail</dt><dd>{system.database.detail}</dd></dl>
          </Panel>
          <Panel title={`Connector: ${system.connector.name}`} actions={<Badge tone={TONE[system.connector.status]}>{LABEL[system.connector.status]}</Badge>}>
            <p className="muted">{system.connector.detail}. What NOMOS can do through it:</p>
            <ul className="list">
              {system.connector.capabilities.map((c) => <li key={c.id}><span>{c.label}</span><Badge tone={c.supported ? "ok" : "neutral"}>{c.supported ? "Supported" : "Not supported"}</Badge></li>)}
            </ul>
          </Panel>
        </div>
      )}</Loaded>
    </>
  );
}
