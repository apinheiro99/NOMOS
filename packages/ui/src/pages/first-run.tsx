import { useState, type ReactNode } from "react";
import { useAgents, useProjects, useSystem } from "../api/context.ts";
import { AgentsPanel } from "./agents.tsx";
import { ConnectorPanel } from "./config.tsx";
import { Projects } from "./projects.tsx";

const TITLES = ["Connect your Connector", "Create the token of the first agent", "Create or import the first project"];

/**
 * Nothing is stored about the guide: the first step that is still missing is read from what exists.
 * The forms are the ones of Connectors, Config and Projects, one step at a time. Once all exist, `children` (the normal screens) show.
 */
export function FirstRunGate({ children }: { children: ReactNode }) {
  const system = useSystem();
  const agents = useAgents();
  const projects = useProjects();
  // The token is shown once: the guide stays on its step until that dialog is closed.
  const [tokenOpen, setTokenOpen] = useState(false);
  if (!system.data || !agents.data || !projects.data) return children;
  const { connector } = system.data;
  // An existing project proves the first installation is done: later gaps (a revoked token, a Connector down) are Connectors' and Config's to show.
  if (projects.data.length > 0) return children;
  const missing = connector.status === "off" ? 1 : agents.data.length === 0 ? 2 : 3;
  const step = missing === 3 && tokenOpen ? 2 : missing;
  return (
    <section aria-label="First run setup">
      <h2>Step {step} of 3: {TITLES[step - 1]}</h2>
      <ol className="muted small">{TITLES.map((t, i) => <li key={t} aria-current={i + 1 === step ? "step" : undefined}>{t}{i + 1 < step ? " (done)" : ""}</li>)}</ol>
      {step === 1 && <ConnectorPanel connector={connector} />}
      {step === 2 && <AgentsPanel connector={connector} onTokenDialog={setTokenOpen} />}
      {step === 3 && <Projects />}
    </section>
  );
}
