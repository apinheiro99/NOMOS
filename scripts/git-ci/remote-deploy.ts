// Asks the target host, over SSH, to run its installed deploy script (deploy/prod/nomos-deploy) and keeps the JSON result.
// `install` sends deploy/prod and runs install-host.sh, which makes a new host ready. `deploy` sends only the image digest, the pipeline number
// and, on stdin, the job token.
//   node scripts/git-ci/remote-deploy.ts install --target staging|production
//   node scripts/git-ci/remote-deploy.ts deploy|rollback --evidence <file> --target staging|production [--tunnel off]
// The tunnel is part of the installation; `--tunnel off` declares one without it (staging).
//   node scripts/git-ci/remote-deploy.ts reset --target staging      (empties the staging database)
//   node scripts/git-ci/remote-deploy.ts test-taiga-up --project <number> | test-taiga-down      (staging)
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import { parseArgs } from "node:util";

/** stdout is returned; stderr goes to the job log. */
export type Run = (command: string, args: string[], stdin?: string) => { status: number; stdout: string };
export type Request =
  | { command: "deploy" | "rollback"; target: "staging" | "production"; evidence: string; tunnelOff?: boolean }
  | { command: "install"; target: "staging" | "production" }
  | { command: "reset"; target: "staging" }
  | { command: "test-taiga-up"; project: string }
  | { command: "test-taiga-down" };

const defaultRun: Run = (command, args, stdin) => {
  const result = spawnSync(command, args, { input: stdin ?? "", stdio: ["pipe", "pipe", "inherit"], encoding: "utf8" });
  if (result.error) throw result.error;
  return { status: result.status ?? 1, stdout: result.stdout };
};

const NAMES = {
  staging: { host: "STAGING_HOST", user: "DEPLOY_USER", key: "DEPLOY_SSH_KEY_B64", knownHosts: "STAGING_KNOWN_HOSTS" },
  production: { host: "PROD_HOST", user: "DEPLOY_USER", key: "DEPLOY_SSH_KEY_B64", knownHosts: "PROD_KNOWN_HOSTS" },
};

/** Returns the exit code of what ran on the target. */
export function remoteDeploy(request: Request, env: NodeJS.ProcessEnv, run: Run = defaultRun): number {
  const need = (name: string) => env[name] || (() => { throw new Error(`${name} is not set for this environment: nothing was sent`); })();
  const names = NAMES["target" in request ? request.target : "staging"];
  const target = `${need(names.user)}@${need(names.host)}`;
  const key = Buffer.from(need(names.key), "base64");
  const knownHosts = need(names.knownHosts);

  const args: string[] = [request.command];
  let stdin: string | undefined;
  let remote: string | undefined;
  if (request.command === "install") {
    const settings = [need("CI_REGISTRY_IMAGE"), need(names.host), need("NOMOS_ADMIN_ALLOW_FROM"), env.NOMOS_ALLOWED_HOSTS || "-"];
    for (const value of settings) if (!/^[A-Za-z0-9._:/,-]+$/.test(value)) throw new Error("a value for the target has unexpected characters: nothing was sent");
    // The CA the runner trusts for GitLab goes along, so a new host can pull from a registry with an internal certificate.
    const staging = mkdtempSync(path.join(tmpdir(), "nomos-ca-"));
    const ca: string[] = [];
    if (env.CI_SERVER_TLS_CA_FILE) {
      copyFileSync(env.CI_SERVER_TLS_CA_FILE, path.join(staging, "registry-ca.crt"));
      ca.push("-C", staging, "registry-ca.crt");
    }
    const packed = spawnSync("tar", ["-czf", "-", "deploy/prod", "package.json", ...ca], { maxBuffer: 32 * 1024 * 1024 });
    rmSync(staging, { recursive: true, force: true });
    if (packed.status !== 0) throw new Error("could not pack the deploy files");
    stdin = packed.stdout.toString("base64");
    remote = `d=$(mktemp -d) && base64 -d | tar -xzf - -C $d && sudo -n bash $d/deploy/prod/install-host.sh $d ${settings.join(" ")}; rc=$?; rm -rf $d; exit $rc`;
  }
  if (request.command === "deploy") {
    args.push(need("RELEASE_IMAGE"), need("CI_PIPELINE_IID"), need("CI_REGISTRY_USER"));
    // Only production has it: the tag is created after staging approved the commit.
    if (env.RELEASE_TAG) args.push(env.RELEASE_TAG);
    stdin = need("CI_REGISTRY_PASSWORD");
  }
  if ("tunnelOff" in request && request.tunnelOff) args.push("--tunnel", "off");
  if (request.command === "test-taiga-up") args.push(request.project);
  // Everything becomes part of a remote shell command.
  for (const arg of args) if (!/^[A-Za-z0-9._:/@-]+$/.test(arg)) throw new Error("a value for the target has unexpected characters: nothing was sent");

  const local = mkdtempSync(path.join(tmpdir(), "nomos-remote-"));
  try {
    const keyFile = path.join(local, "key");
    writeFileSync(keyFile, key, { mode: 0o600 });
    const options = ["IdentitiesOnly=yes", "BatchMode=yes", "StrictHostKeyChecking=yes", `UserKnownHostsFile=${knownHosts}`, "GlobalKnownHostsFile=/dev/null", "ConnectTimeout=15", "ServerAliveInterval=15"];
    const { status, stdout } = run("ssh", ["-i", keyFile, ...options.flatMap((o) => ["-o", o]), target, remote ?? `sudo -n /usr/local/sbin/nomos-deploy ${args.join(" ")}`], stdin);
    if ("evidence" in request) {
      // An exit 0 without a result means the deploy did not really run.
      if (status === 0 && stdout.trim() === "") throw new Error("the target finished without a deployment result");
      mkdirSync(path.dirname(path.resolve(request.evidence)), { recursive: true });
      writeFileSync(request.evidence, stdout);
      process.stdout.write(stdout);
    }
    return status;
  } finally {
    rmSync(local, { recursive: true, force: true });
  }
}

export function parseRequest(argv: string[]): Request {
  const { values, positionals: [command, ...extra] } = parseArgs({ args: argv, allowPositionals: true, options: { evidence: { type: "string" }, target: { type: "string" }, project: { type: "string" }, tunnel: { type: "string" } } });
  if (command === "test-taiga-down" && argv.length === 1) return { command };
  // The number becomes an id in Taiga.
  if (command === "test-taiga-up" && argv.length === 3 && /^[1-9]\d{0,8}$/.test(values.project ?? "")) return { command, project: values.project! };
  const { target, evidence, tunnel } = values;
  if (command === "reset" && argv.length === 3 && target === "staging") return { command, target };
  if (command === "install" && argv.length === 3 && (target === "staging" || target === "production")) return { command, target };
  if ((command !== "deploy" && command !== "rollback") || extra.length > 0 || values.project !== undefined || !evidence || (tunnel !== undefined && tunnel !== "off") || (target !== "staging" && target !== "production")) {
    throw new Error("usage: remote-deploy.ts install --target staging|production | deploy|rollback --target staging|production --evidence <file> [--tunnel off] | test-taiga-up --project <number> | test-taiga-down");
  }
  return { command, target, evidence, ...(tunnel ? { tunnelOff: true } : {}) };
}

if (import.meta.main) {
  try {
    process.exitCode = remoteDeploy(parseRequest(process.argv.slice(2)), process.env);
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 2;
  }
}
