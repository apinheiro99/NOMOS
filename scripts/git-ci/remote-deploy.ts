// Brings a deployment from the CI runner to its host over SSH: sends the release and deploy/prod/deploy.ts, runs it there and keeps its JSON result.
// It decides nothing about the deployment, and no secret of the host ever comes back.
//   node scripts/git-ci/remote-deploy.ts deploy|rollback --evidence <file> [--release <dir>]
//   node scripts/git-ci/remote-deploy.ts test-taiga-up --project <number> | test-taiga-down      the disposable Taiga of the staging E2E
// The target comes from the environment's GitLab variables (README, "Delivery pipeline"). The host key is pinned.
import { spawnSync } from "node:child_process";
import { closeSync, mkdirSync, mkdtempSync, openSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import { parseArgs } from "node:util";

const REPO = path.resolve(import.meta.dirname, "../..");
/** All that deploy.ts needs on a host that only has Node and Docker. */
export const CONTROLLER_FILES = ["package.json", "deploy/prod", "scripts/release.ts", "packages/server/src/extension-zip.ts"];
const REMOTE_DIR = /^\/tmp\/nomos-deploy\.[A-Za-z0-9]{8}$/;

/** stdout is returned; stderr goes to the job log. */
export type Run = (command: string, args: string[], stdinFile?: string) => { status: number; stdout: string };
export type Request = { command: "deploy" | "rollback"; evidence: string; release?: string } | { command: "test-taiga-up"; project: string } | { command: "test-taiga-down" };

const defaultRun: Run = (command, args, stdinFile) => {
  const input = stdinFile === undefined ? undefined : openSync(stdinFile, "r");
  try {
    const result = spawnSync(command, args, { stdio: [input ?? "ignore", "pipe", "inherit"], encoding: "utf8" });
    if (result.error) throw result.error;
    return { status: result.status ?? 1, stdout: result.stdout };
  } finally {
    if (input !== undefined) closeSync(input);
  }
};

const quote = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`;

const TEST_TAIGA = "docker compose -p nomos-taiga -f deploy/prod/compose.test-taiga.yaml";

/** Returns the exit code of what ran on the target. */
export function remoteDeploy(request: Request, env: NodeJS.ProcessEnv, run: Run = defaultRun): number {
  const need = (name: string) => env[name] || (() => { throw new Error(`${name} is not set for this environment: nothing was sent`); })();
  const release = request.command === "deploy" ? request.release : undefined;
  const target = `${need("NOMOS_DEPLOY_USER")}@${need("NOMOS_DEPLOY_HOST")}`;
  const key = Buffer.from(need("NOMOS_DEPLOY_SSH_KEY_B64"), "base64");
  const knownHosts = need("NOMOS_DEPLOY_KNOWN_HOSTS");
  const controller = () => [
    request.command, "--root", need("NOMOS_DEPLOY_ROOT"), "--private", need("NOMOS_PRIVATE_PATH"), "--bind", need("NOMOS_BIND"), "--admin-allow-from", need("NOMOS_ADMIN_ALLOW_FROM"),
    "--allowed-hosts", env.NOMOS_ALLOWED_HOSTS ?? "", "--tunnel", env.NOMOS_TUNNEL || "off",
    ...(request.command === "deploy" ? ["--order", need("CI_PIPELINE_IID")] : []),
  ];
  const deployArgs = "evidence" in request ? controller() : [];

  const local = mkdtempSync(path.join(tmpdir(), "nomos-remote-"));
  try {
    const keyFile = path.join(local, "key");
    writeFileSync(keyFile, key, { mode: 0o600 });
    const options = ["IdentitiesOnly=yes", "BatchMode=yes", "StrictHostKeyChecking=yes", `UserKnownHostsFile=${knownHosts}`, "GlobalKnownHostsFile=/dev/null", "ConnectTimeout=15", "ServerAliveInterval=15"];
    const ssh = (remote: string, stdinFile?: string) => run("ssh", ["-i", keyFile, ...options.flatMap((o) => ["-o", o]), target, remote], stdinFile);
    const must = (what: string, result: ReturnType<Run>) => {
      if (result.status !== 0) throw new Error(`${what} failed (exit ${result.status})`);
      return result.stdout.trim();
    };

    const bundle = path.join(local, "bundle.tgz");
    const releaseDir = release === undefined ? [] : ["-C", path.resolve(release, ".."), path.basename(path.resolve(release))];
    must("packing the deployment", run("tar", ["-czf", bundle, "-C", REPO, ...CONTROLLER_FILES, ...releaseDir]));
    const dir = must("connecting to the target", ssh("mktemp -d /tmp/nomos-deploy.XXXXXXXX"));
    if (!REMOTE_DIR.test(dir)) throw new Error("the target did not return a transfer directory");
    try {
      must("sending the deployment", ssh(`tar -xzf - -C ${dir}`, bundle));
      // A cancelled job may have left one behind: it is always installed from nothing.
      if (request.command === "test-taiga-up") return ssh(`cd ${dir} && ${TEST_TAIGA} down -v && NOMOS_E2E_PROJECT=${request.project} ${TEST_TAIGA} up -d --wait`).status;
      if (request.command === "test-taiga-down") return ssh(`cd ${dir} && ${TEST_TAIGA} down -v`).status;
      if (release !== undefined) deployArgs.push("--release", `${dir}/${path.basename(path.resolve(release))}`);
      const { status, stdout } = ssh(`cd ${dir} && node deploy/prod/deploy.ts ${deployArgs.map(quote).join(" ")}`);
      // An exit 0 without a result means deploy.ts did not really run (an old Node on the target, for example).
      if (status === 0 && stdout.trim() === "") throw new Error("the target finished without a deployment result: check its Node version (24 or newer)");
      mkdirSync(path.dirname(path.resolve(request.evidence)), { recursive: true });
      writeFileSync(request.evidence, stdout);
      process.stdout.write(stdout);
      return status;
    } finally {
      ssh(`rm -r -- ${dir}`);
    }
  } finally {
    rmSync(local, { recursive: true, force: true });
  }
}

export function parseRequest(argv: string[]): Request {
  const { values, positionals: [command, ...extra] } = parseArgs({ args: argv, allowPositionals: true, options: { evidence: { type: "string" }, release: { type: "string" }, project: { type: "string" } } });
  if (command === "test-taiga-down" && argv.length === 1) return { command };
  // The number becomes an id in Taiga and part of a shell command.
  if (command === "test-taiga-up" && argv.length === 3 && /^[1-9]\d{0,8}$/.test(values.project ?? "")) return { command, project: values.project! };
  if ((command !== "deploy" && command !== "rollback") || extra.length > 0 || values.project !== undefined || !values.evidence || (command === "deploy") !== Boolean(values.release)) {
    throw new Error("usage: remote-deploy.ts deploy --release <dir> --evidence <file> | rollback --evidence <file> | test-taiga-up --project <number> | test-taiga-down");
  }
  return { command, evidence: values.evidence, ...(values.release ? { release: values.release } : {}) };
}

if (import.meta.main) {
  try {
    process.exitCode = remoteDeploy(parseRequest(process.argv.slice(2)), process.env);
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 2;
  }
}
