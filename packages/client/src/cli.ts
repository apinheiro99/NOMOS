// Run inside the Claude Code session to wake (#87): node packages/client/dist/cli.js <projectId> <actorId>
// It lives as long as the session: no daemon, nothing written to disk. Ctrl-C disconnects.
import { createClaudeRunner, sessionFromEnv } from "./claude-runner.ts";

const [projectId, actorId] = process.argv.slice(2);
const { NOMOS_URL: baseUrl, NOMOS_NOTIFIER_TOKEN: token } = process.env;

try {
  if (!projectId || !actorId || !baseUrl || !token) throw new Error("usage: NOMOS_URL=... NOMOS_NOTIFIER_TOKEN=... cli.js <projectId> <actorId>");
  const log = (line: string) => console.error(line);
  const runner = createClaudeRunner({ baseUrl, token, log });
  await runner.connect(projectId, actorId, sessionFromEnv());
  const stop = new AbortController();
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => stop.abort());
  log(`connected: project ${projectId}, actor ${actorId}`);
  await runner.run(stop.signal);
  log("disconnected");
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
