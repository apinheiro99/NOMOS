// The deploy transaction. It runs ON the target host (scripts/git-ci/remote-deploy.ts brings it there) and needs only Node 26 and Docker Compose.
//   node deploy/prod/deploy.ts deploy   --image <registry image@sha256> --order <pipeline iid> [--release <tag>] --root <dir> --private <dir> --bind <address> --admin-allow-from <list>
//   node deploy/prod/deploy.ts rollback --root <dir> --private <dir> --bind <address> --admin-allow-from <list>
//   both also take: --allowed-hosts <list>  --tunnel off (only for an installation without the tunnel, such as staging)  and, for a rehearsal beside a real stack, --stack <name> --port <n>
// <root>/state/state.json names two known-good deployments, `current` and `previous`. A candidate becomes `current` only after /readyz answers with
// its exact build and commit. Otherwise the current image comes back. Only images are exchanged: no rollback touches the schema or restores a dump.
// The result is one JSON object on stdout; everything else goes to stderr. Exit: 0 done, 1 candidate failed, 2 refused before any change.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { appendFileSync, chmodSync, closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statfsSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";
import { parseEnv } from "node:util";

type Io = { env?: Record<string, string>; input?: string; output?: string; /** Send stderr to `output` too. */ merge?: boolean };
/** Runs docker, returns its stdout, throws when it does not exit 0. */
export type Docker = (args: string[], io?: Io) => string;
export type Deps = { docker: Docker; sleep: (ms: number) => Promise<unknown>; freeBytes: (dir: string) => number };
/** `release` is the release tag of the commit, what people see; `build` is the pipeline that built the image, what the deploy checks. */
export type Deployment = { build: string; commit: string; image: string; deployedAt: string; release?: string };
export type State = { current: Deployment | null; previous: Deployment | null; /** Newest pipeline ever promoted here. */ order: number };
export type Target = { root: string; private: string; bind: string; adminAllowFrom: string; allowedHosts: string; tunnel: boolean; stack: string; port: number; attempts: number };

const INTERVAL_MS = 2000;
const MIN_FREE_BYTES = 2 * 1024 ** 3;
const BACKUPS = 7;

export const defaultDeps: Deps = {
  docker(args, { env, input, output, merge } = {}) {
    const files = [input === undefined ? undefined : openSync(input, "r"), output === undefined ? undefined : openSync(output, "w", 0o600)] as const;
    try {
      const result = spawnSync("docker", args, { env: { ...process.env, ...env }, stdio: [files[0] ?? "ignore", files[1] ?? "pipe", merge ? files[1] : 2], encoding: "utf8", maxBuffer: 64 * 1024 ** 2 });
      if (result.error) throw result.error;
      if (result.status !== 0) throw new Error(`docker ${args.slice(0, 2).join(" ")} failed (exit ${result.status})`);
      return result.stdout ?? "";
    } finally {
      for (const fd of files) if (fd !== undefined) closeSync(fd);
    }
  },
  sleep,
  freeBytes: (dir) => { const { bavail, bsize } = statfsSync(dir); return bavail * bsize; },
};

const stateFile = (t: Target) => path.join(t.root, "state", "state.json");
const tunnelBinary = (t: Target) => path.join(t.root, "bin", "tunnel-client");
const tunnelDir = (t: Target) => path.join(t.root, "tunnel");

/** Only a missing file means "never deployed"; an unreadable one throws. */
export function readState(t: Target): State {
  if (!existsSync(stateFile(t))) return { current: null, previous: null, order: 0 };
  const state = JSON.parse(readFileSync(stateFile(t), "utf8"));
  if (!Number.isSafeInteger(state.order) || !state.current?.image) throw new Error(`${stateFile(t)} is not a deployment state: repair it by hand`);
  return state;
}

function writeState(t: Target, state: State) {
  writeFileSync(`${stateFile(t)}.tmp`, `${JSON.stringify(state, null, 2)}\n`);
  renameSync(`${stateFile(t)}.tmp`, stateFile(t));
}

const isRunning = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
};

/** One deployment at a time. The lock of a process that died (a cancelled job, a reboot) does not block the next one. */
async function withLock<T>(t: Target, fn: () => Promise<T>): Promise<T> {
  const lock = path.join(t.root, "state", "deploy.lock");
  mkdirSync(path.dirname(lock), { recursive: true });
  if (existsSync(lock) && !isRunning(Number(readFileSync(lock, "utf8")) || process.pid)) rmSync(lock);
  try {
    writeFileSync(lock, String(process.pid), { flag: "wx" });
  } catch (error) {
    throw new Error(`another deployment is running (${lock})`, { cause: error });
  }
  try {
    return await fn();
  } finally {
    rmSync(lock);
  }
}

/** Everything the host must already have. It runs before anything is touched and reports every problem at once. */
function preflight(t: Target, deps: Deps) {
  const problems: string[] = [];
  const env = path.join(t.private, ".env");
  if (!existsSync(env)) problems.push(`${env} is missing (see .env.example)`);
  else {
    if (statSync(env).mode & 0o077) problems.push(`${env} must have mode 600`);
    const values = parseEnv(readFileSync(env, "utf8"));
    for (const name of ["POSTGRES_PASSWORD", "DATABASE_URL"]) if (!values[name]) problems.push(`${name} is not set in ${env}`);
    if (deps.freeBytes(t.private) < MIN_FREE_BYTES) problems.push(`less than 2 GiB free in ${t.private}`);
  }
  if (t.tunnel) for (const file of [tunnelBinary(t), path.join(tunnelDir(t), "tunnel-client.yaml")]) if (!existsSync(file)) problems.push(`${file} is missing`);
  if (problems.length > 0) throw new Error(`the host is not ready, nothing was changed:\n  ${problems.join("\n  ")}`);
}

function compose(t: Target, deps: Deps, { image, release }: Pick<Deployment, "image" | "release">, ...args: string[]) {
  const files = ["compose.yaml", ...(t.tunnel ? ["compose.tunnel.yaml"] : [])].flatMap((file) => ["-f", path.join(import.meta.dirname, file)]);
  deps.docker(["compose", "-p", t.stack, "--env-file", path.join(t.private, ".env"), ...files, ...args], {
    env: {
      NOMOS_STACK: t.stack, NOMOS_IMAGE: image, NOMOS_RELEASE: release ?? "", NOMOS_PRIVATE_PATH: t.private, NOMOS_BIND: t.bind, NOMOS_PORT: String(t.port),
      NOMOS_ADMIN_ALLOW_FROM: t.adminAllowFrom, NOMOS_ALLOWED_HOSTS: t.allowedHosts, NOMOS_TUNNEL_BINARY: tunnelBinary(t), NOMOS_TUNNEL_DIR: tunnelDir(t),
    },
  });
}

/** The key that seals the logins kept by NOMOS is born here, once. An existing one is never touched: a new one would make every saved login unreadable. Nothing prints it. */
function ensureSecretKey(t: Target) {
  const env = path.join(t.private, ".env");
  const text = readFileSync(env, "utf8");
  if (parseEnv(text).NOMOS_SECRET_KEY) return;
  appendFileSync(env, `${text === "" || text.endsWith("\n") ? "" : "\n"}NOMOS_SECRET_KEY=${randomBytes(32).toString("base64")}\n`);
}

/** A dump that pg_restore can read, taken before the candidate may change the schema. The newest seven stay. */
function backup(t: Target, deps: Deps, image: string, name: string) {
  const data = path.join(t.private, "postgres");
  if (!existsSync(data)) {
    mkdirSync(data);
    // The container's postgres user must be able to enter it whatever the deployer's umask is.
    chmodSync(data, 0o755);
  }
  compose(t, deps, { image }, "up", "-d", "--wait", "--no-recreate", "nomos-postgres");
  const dir = path.join(t.private, "backups");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const partial = path.join(dir, "partial");
  const container = `${t.stack}-postgres`;
  deps.docker(["exec", container, "pg_dump", "-U", "nomos", "-Fc", "nomos"], { output: partial });
  deps.docker(["exec", "-i", container, "pg_restore", "--list"], { input: partial });
  renameSync(partial, path.join(dir, name));
  for (const old of readdirSync(dir).filter((f) => f.endsWith(".dump")).sort().slice(0, -BACKUPS)) rmSync(path.join(dir, old));
}

const PRINT_READYZ = "fetch('http://127.0.0.1:8800/readyz').then(async (r) => console.log(JSON.stringify({ ok: r.ok, ...(await r.json()) }))).catch((e) => console.log(e.message))";
const TUNNEL_READY = "fetch('http://127.0.0.1:8082/readyz').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))";

/** Asks from inside the container, so the answer does not depend on the published address. */
export async function waitForRelease(container: string, release: Pick<Deployment, "build" | "commit">, attempts: number, deps: Pick<Deps, "docker" | "sleep"> = defaultDeps) {
  let seen = "no answer";
  for (let i = 0; i < attempts; i++) {
    try {
      seen = deps.docker(["exec", container, "node", "-e", PRINT_READYZ]).trim();
      const { ok, build, commit } = JSON.parse(seen);
      if (ok && build === release.build && commit === release.commit) return;
    } catch { /* not up yet */ }
    await deps.sleep(INTERVAL_MS);
  }
  throw new Error(`${container} is not ready as ${release.build} (last answer: ${seen})`);
}

async function waitForTunnel(t: Target, deps: Deps) {
  for (let i = 0; i < t.attempts; i++) {
    try {
      return void deps.docker(["exec", `${t.stack}-tunnel`, "node", "-e", TUNNEL_READY]);
    } catch { /* not connected yet */ }
    await deps.sleep(INTERVAL_MS);
  }
  throw new Error(`${t.stack}-tunnel is not ready`);
}

async function run(t: Target, deps: Deps, d: Deployment) {
  compose(t, deps, d, "up", "-d", "--remove-orphans");
  await waitForRelease(t.stack, d, t.attempts, deps);
  if (t.tunnel) await waitForTunnel(t, deps);
}

/** Runs `candidate`; when it does not become ready, brings `fallback` back. */
async function replace(t: Target, deps: Deps, candidate: Deployment, fallback: Deployment | null) {
  try {
    await run(t, deps, candidate);
    return { ok: true } as const;
  } catch (error) {
    const server = t.stack;
    // The failed container is about to disappear: its log stays on the host.
    try { deps.docker(["logs", server], { output: path.join(t.root, "state", "failed-server.log"), merge: true }); } catch { /* it may never have been created */ }
    let restored = false;
    try {
      if (fallback) {
        await run(t, deps, fallback);
        restored = true;
      } else deps.docker(["stop", server]);
    } catch (second) {
      process.stderr.write(`${(second as Error).message}\n`);
    }
    return { ok: false, reason: (error as Error).message, running: restored ? fallback!.build : null } as const;
  }
}

export function deploy(t: Target, ref: string, order: number, deps: Deps = defaultDeps, release?: string) {
  return withLock(t, async () => {
    const state = readState(t);
    if (order < state.order) throw new Error(`pipeline ${order} is older than ${state.order}, already deployed here: nothing was changed`);
    preflight(t, deps);
    ensureSecretKey(t);
    // The image was built once by the pipeline: the host only downloads it, and reads from its labels which build it is.
    if (ref.includes("@sha256:")) deps.docker(["pull", ref]);
    const labels = JSON.parse(deps.docker(["image", "inspect", "--format", "{{json .Config.Labels}}", ref]));
    const build = String(labels["org.opencontainers.image.version"]);
    const commit = String(labels["org.opencontainers.image.revision"]);
    if (!/^v\d{4}\.\d{2}\.\d{6}$/.test(build) || !/^[0-9a-f]{40}$/.test(commit)) throw new Error(`${ref} is not a NOMOS release image`);
    const now = new Date().toISOString();
    const candidate: Deployment = { build, commit, image: `${t.stack}-server:${build}`, deployedAt: now, ...(release ? { release } : {}) };
    deps.docker(["tag", ref, candidate.image]);
    // Only the stack tag stays: the digest reference would keep every old image on the disk.
    if (ref.includes("@sha256:")) deps.docker(["image", "rm", ref]);
    backup(t, deps, candidate.image, `${now.replaceAll(":", "")}-before-${build}.dump`);

    const outcome = await replace(t, deps, candidate, state.current);
    if (!outcome.ok) return { ...outcome, command: "deploy", candidate };
    // Running the same pipeline again must not forget the version to go back to.
    const previous = state.current?.build === build ? state.previous : state.current;
    writeState(t, { current: candidate, previous, order });
    removeOldImages(t, deps, [candidate.image, previous?.image]);
    return { ok: true, command: "deploy", current: candidate, previous };
  });
}

export function rollback(t: Target, deps: Deps = defaultDeps) {
  return withLock(t, async () => {
    const state = readState(t);
    if (!state.previous) throw new Error("there is no previous deployment to go back to");
    preflight(t, deps);
    ensureSecretKey(t);
    const outcome = await replace(t, deps, state.previous, state.current);
    if (!outcome.ok) return { ...outcome, command: "rollback", candidate: state.previous };
    // `order` stays: the pipeline that was undone is not older, but anything before it still is.
    writeState(t, { current: state.previous, previous: state.current, order: state.order });
    return { ok: true, command: "rollback", current: state.previous, previous: state.current };
  });
}

/** Housekeeping after a finished deploy: a failure here must not turn it red. */
function removeOldImages(t: Target, deps: Deps, keep: (string | undefined)[]) {
  try {
    const images = deps.docker(["image", "ls", "--format", "{{.Repository}}:{{.Tag}}", `${t.stack}-server`]).split("\n").filter((image) => image && !keep.includes(image));
    if (images.length > 0) deps.docker(["image", "rm", ...images]);
  } catch (error) {
    process.stderr.write(`old images were kept: ${(error as Error).message}\n`);
  }
}

const FLAGS = ["image", "order", "root", "private", "bind", "admin-allow-from", "allowed-hosts", "tunnel", "stack", "port", "release"];

export function parseArgs(argv: string[]) {
  const [command, ...rest] = argv;
  if (command !== "deploy" && command !== "rollback") throw new Error("usage: deploy.ts deploy|rollback --root <dir> --private <dir> --bind <address> --admin-allow-from <list> [...]");
  const flags: Record<string, string> = {};
  for (let i = 0; i < rest.length; i += 2) {
    const name = rest[i].replace(/^--/, "");
    if (!FLAGS.includes(name) || rest[i + 1] === undefined) throw new Error(`bad argument ${rest[i]}`);
    flags[name] = rest[i + 1];
  }
  const need = (name: string) => flags[name] || (() => { throw new Error(`missing --${name}`); })();
  if (flags.tunnel !== undefined && flags.tunnel !== "off") throw new Error("--tunnel only accepts off");
  const target: Target = {
    root: path.resolve(need("root")), private: path.resolve(need("private")), bind: need("bind"), adminAllowFrom: need("admin-allow-from"),
    allowedHosts: flags["allowed-hosts"] ?? "", tunnel: flags.tunnel !== "off", stack: flags.stack ?? "nomos", port: Number(flags.port ?? 8800), attempts: 60,
  };
  if (command === "rollback") return { command, target } as const;
  const order = Number(need("order"));
  if (!Number.isSafeInteger(order) || order < 1) throw new Error("--order must be a positive integer");
  const release = flags.release || undefined;
  if (release && !/^v\d{4}\.\d{2}\.\d{6}$/.test(release)) throw new Error("--release is a release tag");
  return { command, target, image: need("image"), order, release } as const;
}

if (import.meta.main) {
  try {
    const request = parseArgs(process.argv.slice(2));
    const result = await (request.command === "deploy" ? deploy(request.target, request.image, request.order, defaultDeps, request.release) : rollback(request.target));
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    process.exitCode = result.ok ? 0 : 1;
  } catch (error) {
    process.stderr.write(`${(error as Error).message}\n`);
    process.exitCode = 2;
  }
}
