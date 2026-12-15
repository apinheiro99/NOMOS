// Native wake of a live Claude Code interactive session (Task #74). Adapted from the legacy Bridge relay (probe/relay.ts):
// exact sessionId discovery through `claude agents --json`, then a restricted one-shot helper that calls SendMessage.
// Node/process code: it lives here, never in packages/notifier. No daemon, ledger, relay or --resume.
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";

export class WakeError extends Error {
  code: "discovery_failed" | "target_not_found" | "helper_failed";
  constructor(code: WakeError["code"], message: string) {
    super(message);
    this.code = code;
  }
}

export interface WakeTarget { sessionId: string; socket: string }
export interface WakeOptions { claudeBin?: string; model?: string; effort?: string; maxBudgetUsd?: number; discoveryTimeoutMs?: number; helperTimeoutMs?: number; killGraceMs?: number }

/** The only environment the helper gets. CLAUDE_CODE_CHILD_SESSION and the messaging variables of the caller must not leak:
 *  the spike showed the helper reaches the peer by the `uds:` address alone, so no messaging variable is needed. */
export const helperEnv = (src: NodeJS.ProcessEnv = process.env): Record<string, string> => ({
  PATH: src.PATH ?? "/usr/bin:/bin",
  HOME: src.HOME ?? "/",
  LANG: src.LANG ?? "C.UTF-8",
});

const SENT = "SENT";

export const helperPrompt = (socket: string, text: string): string => [
  "You are the NOMOS wake transport. Follow these steps exactly and do nothing else. Never run any other tool.",
  `1. Call SendMessage exactly once with to="uds:${socket}" and this message text (everything between the markers, verbatim):`,
  `<<<${text}>>>`,
  `2. Then output exactly ${SENT} and stop. Do not wait for any reply.`,
].join("\n");

/** Fixed invariants: SendMessage is the only tool, the MCP config is empty and strict, no settings source is loaded. */
export const helperArgs = (socket: string, text: string, o: WakeOptions = {}): string[] => [
  "-p", helperPrompt(socket, text),
  "--model", o.model ?? "haiku", "--effort", o.effort ?? "low", "--output-format", "json",
  "--allowedTools", "SendMessage",
  "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}', "--setting-sources", "", "--max-budget-usd", String(o.maxBudgetUsd ?? 0.5),
];

/** Run a command. On timeout: SIGTERM to its process group, SIGKILL after `graceMs`; settles exactly once. */
function run(cmd: string, args: string[], timeoutMs: number, graceMs: number): Promise<{ code: number | null; out: string; timedOut: boolean }> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { env: helperEnv(), cwd: tmpdir(), stdio: ["ignore", "pipe", "ignore"], detached: true });
    let out = "";
    let done = false;
    let timedOut = false;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const finish = (code: number | null) => { if (done) return; done = true; timers.forEach(clearTimeout); resolve({ code, out, timedOut }); };
    const killGroup = (sig: NodeJS.Signals) => { try { process.kill(-child.pid!, sig); } catch { /* already gone */ } };
    child.stdout.on("data", (d) => { if (out.length < 1_000_000) out += d; });
    timers.push(setTimeout(() => {
      timedOut = true;
      killGroup("SIGTERM");
      timers.push(setTimeout(() => { killGroup("SIGKILL"); finish(null); }, graceMs));
    }, timeoutMs));
    child.on("error", () => finish(-1));
    child.on("close", (code) => finish(code));
  });
}

/** Exact discovery: the connected sessionId must be a live interactive session. No name, "last session" or global fallback. */
export async function discoverSession(sessionId: string, claudeBin = "claude", timeoutMs = 20_000, graceMs = 3_000): Promise<{ sessionId: string; status: string }> {
  const r = await run(claudeBin, ["agents", "--json"], timeoutMs, graceMs);
  let list: unknown;
  try { list = JSON.parse(r.out); } catch { list = undefined; }
  if (r.code !== 0 || !Array.isArray(list)) throw new WakeError("discovery_failed", "claude agents --json failed");
  const a = list.find((x) => x && x.sessionId === sessionId && x.kind === "interactive");
  if (!a) throw new WakeError("target_not_found", "the connected session is not live");
  return { sessionId: String(a.sessionId), status: String(a.status) };
}

/** Wake the exact session. Success is only a clean exit whose result is exactly SENT: the helper also exits 0 with a
 *  failure text when the socket is stale (spike, Claude Code 2.1.347), so `is_error` alone is not enough. */
export async function wakeSession(target: WakeTarget, text: string, o: WakeOptions = {}): Promise<void> {
  const bin = o.claudeBin ?? "claude";
  await discoverSession(target.sessionId, bin, o.discoveryTimeoutMs, o.killGraceMs);
  const r = await run(bin, helperArgs(target.socket, text, o), o.helperTimeoutMs ?? 60_000, o.killGraceMs ?? 3_000);
  let parsed: { is_error?: boolean; result?: unknown } | null = null;
  try { parsed = JSON.parse(r.out); } catch { /* handled below */ }
  if (r.timedOut || r.code !== 0 || !parsed || parsed.is_error !== false || typeof parsed.result !== "string" || parsed.result.trim() !== SENT)
    throw new WakeError("helper_failed", r.timedOut ? "helper timed out" : "helper did not report SENT");
}
