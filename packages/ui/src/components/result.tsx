import type { AuditEvent } from "@nomos/shared";
import { Badge } from "./ui.tsx";

/** Outcome of an audited decision. An uncertain effect stops being pending once a person settles it. */
export function Result({ event }: { event: AuditEvent }) {
  if (event.resolution) return <Badge tone="neutral">Settled: {event.resolution.outcome}</Badge>;
  if (event.result === "uncertain") return <Badge tone="warn">Uncertain</Badge>;
  return event.result === "allow" ? <Badge tone="ok">Allowed</Badge> : <Badge tone="bad">Denied</Badge>;
}
