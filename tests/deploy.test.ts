// The deploy transaction with Docker and SSH replaced by recorders. tests/rehearsal/ runs the same code against real Docker.
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { deploy, parseArgs, readState, rollback, type Deps, type Target } from "../deploy/prod/deploy.ts";
import { remoteDeploy, parseRequest, type Run } from "../scripts/git-ci/remote-deploy.ts";
import { stagingGate } from "../scripts/git-ci/staging-gate.ts";

const COMMIT = "a".repeat(40);
const buildId = (n: number) => `v2026.12.${String(n).padStart(6, "0")}`;

const image = (n: number) => `registry.example.com/nomos@sha256:${String(n).padStart(64, "0")}`;

/** A host whose Docker runs whatever image was asked for, except the builds listed in `broken`. */
function host({ broken = [] as number[], tunnel = false, tunnelReady = true } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), "nomos-host-"));
  const target: Target = { root, private: path.join(root, "private"), bind: "127.0.0.1", adminAllowFrom: "127.0.0.1", allowedHosts: "nomos.example.com", tunnel, stack: "nomos", port: 8800, attempts: 2 };
  mkdirSync(target.private);
  const env = path.join(target.private, ".env");
  writeFileSync(env, "POSTGRES_PASSWORD=placeholder\nDATABASE_URL=placeholder\n", { mode: 0o600 });
  const calls: { args: string[]; env?: Record<string, string> }[] = [];
  let running = "";
  const deps: Deps = {
    sleep: async () => {},
    freeBytes: () => 10 * 1024 ** 3,
    docker(args, io = {}) {
      calls.push({ args, ...(io.env ? { env: io.env } : {}) });
      if (io.output) writeFileSync(io.output, "bytes");
      if (args[0] === "compose" && !args.includes("nomos-postgres")) running = io.env!.NOMOS_IMAGE.split(":")[1];
      if (args[0] === "exec" && args[1] === "nomos") {
        if (broken.some((n) => buildId(n) === running)) throw new Error("docker exec failed (exit 1)");
        return JSON.stringify({ ok: true, build: running, commit: COMMIT });
      }
      if (args[0] === "exec" && args[1] === "nomos-tunnel" && !tunnelReady) throw new Error("docker exec failed (exit 1)");
      if (args[0] === "image" && args[1] === "inspect") {
        const n = Number(args.at(-1)!.split("@sha256:")[1]);
        return JSON.stringify(n ? { "org.opencontainers.image.version": buildId(n), "org.opencontainers.image.revision": COMMIT } : {});
      }
      if (args[0] === "image" && args[1] === "ls") return [1, 2, 3].map((n) => `nomos-server:${buildId(n)}`).join("\n");
      return "";
    },
  };
  const order = (word: string) => calls.findIndex((c) => c.args.includes(word));
  return { target, deps, calls, env, order, running: () => running, backups: () => readdirSync(path.join(target.private, "backups")) };
}

test("deploy: the candidate is promoted after a valid backup, and the one it replaces stays as previous", async () => {
  const h = host();
  assert.equal((await deploy(h.target, image(1), 1, h.deps)).ok, true);
  assert.equal((await deploy(h.target, image(2), 2, h.deps)).ok, true);
  const state = readState(h.target);
  assert.deepEqual([state.current?.build, state.previous?.build, state.order], [buildId(2), buildId(1), 2]);
  const steps = [...["pull", "pg_dump", "pg_restore", "--remove-orphans"].map(h.order), h.calls.findIndex((c) => c.args[0] === "exec" && c.args[1] === "nomos")];
  assert.deepEqual(steps, [...steps].sort((a, b) => a - b));
  assert.equal(h.backups().length, 2);
  assert.equal(h.calls.find((c) => c.env)!.env!.NOMOS_ALLOWED_HOSTS, "nomos.example.com");
  assert.ok(!existsSync(path.join(h.target.root, "state", "deploy.lock")));
});

test("deploy: the release tag reaches the server, and a rollback brings back the one of the image it restores", async () => {
  const h = host();
  const shown = () => h.calls.filter((c) => c.env?.NOMOS_IMAGE && !c.args.includes("nomos-postgres")).at(-1)!.env!.NOMOS_RELEASE;
  await deploy(h.target, image(1), 1, h.deps, "v2026.12.000139");
  await deploy(h.target, image(2), 2, h.deps, "v2026.12.000140");
  assert.equal(shown(), "v2026.12.000140");
  assert.equal(readState(h.target).current?.release, "v2026.12.000140");
  await rollback(h.target, h.deps);
  assert.equal(shown(), "v2026.12.000139");
});

test("deploy: only the seven newest backups and the images of current and previous stay", async () => {
  const h = host();
  mkdirSync(path.join(h.target.private, "backups"));
  for (let i = 0; i < 9; i++) writeFileSync(path.join(h.target.private, "backups", `2020-01-0${i + 1}.dump`), "");
  await deploy(h.target, image(2), 2, h.deps);
  await deploy(h.target, image(3), 3, h.deps);
  assert.equal(h.backups().length, 7);
  assert.ok(!h.backups().includes("2020-01-04.dump"));
  assert.deepEqual(h.calls.filter((c) => c.args[1] === "rm").at(-1)!.args, ["image", "rm", `nomos-server:${buildId(1)}`]);
});

test("deploy: a candidate that never gets ready is replaced by the current image and is not recorded", async () => {
  const h = host({ broken: [2] });
  await deploy(h.target, image(1), 1, h.deps);
  const result = await deploy(h.target, image(2), 2, h.deps);
  assert.equal(result.ok, false);
  assert.equal("running" in result && result.running, buildId(1));
  assert.equal(h.running(), buildId(1));
  assert.deepEqual([readState(h.target).current?.build, readState(h.target).order], [buildId(1), 1]);
  assert.ok(existsSync(path.join(h.target.root, "state", "failed-server.log")));
});

test("deploy: a first deployment that fails is stopped, not left restarting", async () => {
  const h = host({ broken: [1] });
  assert.equal((await deploy(h.target, image(1), 1, h.deps)).ok, false);
  assert.deepEqual(h.calls.at(-1)!.args, ["stop", "nomos"]);
  assert.equal(readState(h.target).current, null);
});

test("deploy: a tunnel that does not connect fails the candidate", async () => {
  const h = host({ tunnel: true, tunnelReady: false });
  await assert.rejects(deploy(h.target, image(1), 1, h.deps), /tunnel-client is missing/);
  assert.equal(h.calls.length, 0);
  for (const dir of ["bin", "tunnel"]) mkdirSync(path.join(h.target.root, dir));
  writeFileSync(path.join(h.target.root, "bin", "tunnel-client"), "");
  writeFileSync(path.join(h.target.root, "tunnel", "tunnel-client.yaml"), "");
  const result = await deploy(h.target, image(1), 1, h.deps);
  assert.match("reason" in result ? result.reason : "", /nomos-tunnel is not ready/);
});

test("deploy: an older pipeline, an open .env, a missing secret, a full disk, a foreign image and a running deployment change nothing", async () => {
  const h = host();
  await deploy(h.target, image(2), 2, h.deps);
  const before = h.calls.length;
  const refused = (expected: RegExp, deps = h.deps, release = image(3)) => assert.rejects(deploy(h.target, release, 3, deps), expected);
  await assert.rejects(deploy(h.target, image(1), 1, h.deps), /older than 2/);
  await refused(/less than 2 GiB/, { ...h.deps, freeBytes: () => 1 });
  await refused(/is not a NOMOS release image/, h.deps, image(0));
  chmodSync(h.env, 0o644);
  await refused(/mode 600/);
  writeFileSync(h.env, "POSTGRES_PASSWORD=placeholder\n");
  await refused(/DATABASE_URL is not set/);
  writeFileSync(path.join(h.target.root, "state", "deploy.lock"), String(process.ppid));
  await refused(/another deployment is running/);
  assert.deepEqual(h.calls.slice(before).map((c) => c.args.slice(0, 2)), [["pull", image(0)], ["image", "inspect"]]);
});

test("deploy: the secret key is born once, after the preflight, keeps the rest of .env byte for byte and is never printed", async () => {
  const h = host();
  writeFileSync(h.env, "POSTGRES_PASSWORD=placeholder\nDATABASE_URL=placeholder", { mode: 0o600 }); // no final newline
  const before = readFileSync(h.env, "utf8");
  const stderr = process.stderr.write.bind(process.stderr);
  let printed = "";
  process.stderr.write = ((chunk: string) => { printed += chunk; return true; }) as never;
  try {
    chmodSync(h.env, 0o644);
    await assert.rejects(deploy(h.target, image(1), 1, h.deps), /mode 600/);
    assert.equal(readFileSync(h.env, "utf8"), before, "a refused host is not touched");
    chmodSync(h.env, 0o600);
    await deploy(h.target, image(1), 1, h.deps);
    const after = readFileSync(h.env, "utf8");
    const key = /\nNOMOS_SECRET_KEY=(.+)\n$/.exec(after)?.[1];
    assert.ok(after.startsWith(`${before}\n`) && key && Buffer.from(key, "base64").length === 32);
    assert.equal(statSync(h.env).mode & 0o777, 0o600);
    await deploy(h.target, image(2), 2, h.deps);
    assert.equal(readFileSync(h.env, "utf8"), after, "an existing key never changes");
  } finally {
    process.stderr.write = stderr;
  }
  assert.ok(!printed.includes(readFileSync(h.env, "utf8").split("NOMOS_SECRET_KEY=")[1].trim()));
  assert.ok(!JSON.stringify(h.calls).includes("NOMOS_SECRET_KEY="));
});

test("deploy: the lock of a deployment that died does not block the next one", async () => {
  const h = host();
  mkdirSync(path.join(h.target.root, "state"));
  writeFileSync(path.join(h.target.root, "state", "deploy.lock"), "999999999");
  assert.equal((await deploy(h.target, image(1), 1, h.deps)).ok, true);
});

test("deploy: running the same pipeline again keeps the version to go back to", async () => {
  const h = host();
  for (const n of [1, 2, 2]) await deploy(h.target, image(n), n, h.deps);
  assert.equal(readState(h.target).previous?.build, buildId(1));
});

test("rollback: goes to the previous image without touching the database; older pipelines stay refused", async () => {
  const h = host();
  await assert.rejects(rollback(h.target, h.deps), /no previous deployment/);
  for (const n of [1, 2]) await deploy(h.target, image(n), n, h.deps);
  const before = h.calls.length;
  assert.equal((await rollback(h.target, h.deps)).ok, true);
  assert.equal(h.running(), buildId(1));
  assert.deepEqual([readState(h.target).current?.build, readState(h.target).previous?.build, readState(h.target).order], [buildId(1), buildId(2), 2]);
  assert.ok(!h.calls.slice(before).some((c) => c.args.some((a) => a.startsWith("pg_"))));
  await assert.rejects(deploy(h.target, image(1), 1, h.deps), /older than 2/);
});

test("deploy arguments: deployment policy has no default and typos are refused", () => {
  const base = ["--root", "/srv/nomos", "--private", "/srv/nomos/private", "--bind", "127.0.0.1", "--admin-allow-from", "127.0.0.1"];
  // Like REACH: the tunnel is part of the installation; only an installation that says so runs without it.
  assert.equal(parseArgs(["rollback", ...base]).target.tunnel, true);
  assert.equal(parseArgs(["rollback", ...base, "--tunnel", "off"]).target.tunnel, false);
  assert.throws(() => parseArgs(["rollback", ...base, "--tunnel", "on"]), /--tunnel only accepts off/);
  assert.throws(() => parseArgs(["rollback", ...base.slice(0, -1), ""]), /missing --admin-allow-from/);
  assert.throws(() => parseArgs(["deploy", ...base, "--image", "r", "--order", "x"]), /--order/);
  assert.throws(() => parseArgs(["rollback", ...base, "--tunel", "on"]), /bad argument/);
});

const KEY = "KEY-MARKER";
const JOB = "job-marker";
const sshEnv = {
  STAGING_HOST: "staging.example.com", DEPLOY_USER: "deployer", STAGING_KNOWN_HOSTS: "/pinned/staging",
  PROD_HOST: "prod.example.com", DEPLOY_USER: "deployer", PROD_KNOWN_HOSTS: "/pinned/prod",
  DEPLOY_SSH_KEY_B64: Buffer.from(KEY).toString("base64"),
  RELEASE_IMAGE: "registry.example.com/nomos@sha256:abc", CI_PIPELINE_IID: "42", CI_REGISTRY_USER: "gitlab-ci-token", CI_REGISTRY_PASSWORD: JOB,
};

function sshRecorder(status = 0, result = `{"ok":${status === 0}}`) {
  const all: { args: string[]; stdin?: string }[] = [];
  const run: Run = (command, args, stdin) => {
    assert.equal(command, "ssh");
    assert.equal(statSync(args[1]!).mode & 0o777, 0o600);
    all.push({ args, ...(stdin ? { stdin } : {}) });
    return { status, stdout: result };
  };
  return { run, all };
}

const evidenceFile = () => path.join(mkdtempSync(path.join(tmpdir(), "nomos-evidence-")), "out", "evidence.json");

test("remote deploy: pinned host key, only the installed script runs, and neither key nor token reaches a command line", () => {
  const evidence = evidenceFile();
  const r = sshRecorder(1);
  assert.equal(remoteDeploy({ command: "deploy", target: "production", evidence }, sshEnv, r.run), 1);
  const line = r.all[0]!.args.join(" ");
  assert.match(line, /StrictHostKeyChecking=yes.*UserKnownHostsFile=\/pinned\/prod.*deployer@prod\.example\.com sudo -n \/usr\/local\/sbin\/nomos-deploy deploy registry\.example\.com\/nomos@sha256:abc 42 gitlab-ci-token$/);
  assert.equal(r.all[0]!.stdin, JOB);
  assert.ok(![KEY, sshEnv.DEPLOY_SSH_KEY_B64, JOB].some((secret) => line.includes(secret)));
  assert.equal(readFileSync(evidence, "utf8"), '{"ok":false}');
});

test("remote deploy: install sends the deploy files and the host settings, and runs only the installer", () => {
  const r = sshRecorder(0, "");
  const env = { ...sshEnv, CI_REGISTRY_IMAGE: "registry.example.com/nomos", NOMOS_ADMIN_ALLOW_FROM: "192.0.2.1,192.0.2.2" };
  assert.equal(remoteDeploy(parseRequest(["install", "--target", "staging"]), env, r.run), 0);
  assert.match(r.all[0]!.args.at(-1)!, /sudo -n bash \$d\/deploy\/prod\/install-host\.sh \$d registry\.example\.com\/nomos \S+ 192\.0\.2\.1,192\.0\.2\.2 -;/);
  assert.ok(r.all[0]!.stdin!.length > 1000);
  // The runner's CA travels with the deploy files.
  const ca = path.join(mkdtempSync(path.join(tmpdir(), "nomos-test-ca-")), "ca.pem");
  writeFileSync(ca, "certificate");
  assert.equal(remoteDeploy(parseRequest(["install", "--target", "staging"]), { ...env, CI_SERVER_TLS_CA_FILE: ca }, r.run), 0);
  const sent = spawnSync("tar", ["-tzf", "-"], { input: Buffer.from(r.all[1]!.stdin!, "base64"), encoding: "utf8" });
  assert.match(sent.stdout, /^registry-ca\.crt$/m);
  assert.throws(() => remoteDeploy({ command: "install", target: "staging" }, { ...env, NOMOS_ADMIN_ALLOW_FROM: "1; reboot" }, r.run), /unexpected characters/);
});

test("remote deploy: a missing variable or an unexpected character stops before anything is sent", () => {
  const r = sshRecorder();
  assert.throws(() => remoteDeploy({ command: "rollback", target: "staging", evidence: "x" }, { ...sshEnv, STAGING_HOST: "" }, r.run), /STAGING_HOST is not set/);
  assert.throws(() => remoteDeploy({ command: "deploy", target: "staging", evidence: "x" }, { ...sshEnv, RELEASE_IMAGE: "x; reboot" }, r.run), /unexpected characters/);
  assert.equal(r.all.length, 0);
  assert.throws(() => parseRequest(["deploy", "--evidence", "x"]), /usage/);
  assert.throws(() => parseRequest(["deploy", "--target", "staging", "--evidence", "x", "--tunnel", "on"]), /usage/);
});

test("remote deploy: the test Taiga is started and removed on staging", () => {
  const r = sshRecorder(0, "");
  assert.equal(remoteDeploy(parseRequest(["test-taiga-up", "--project", "8123"]), sshEnv, r.run), 0);
  assert.equal(remoteDeploy(parseRequest(["test-taiga-down"]), sshEnv, r.run), 0);
  assert.deepEqual(r.all.map((c) => c.args.at(-1)), ["sudo -n /usr/local/sbin/nomos-deploy test-taiga-up 8123", "sudo -n /usr/local/sbin/nomos-deploy test-taiga-down"]);
  assert.throws(() => parseRequest(["test-taiga-up", "--project", "1; reboot"]), /usage/);
});

test("remote deploy: a target that exits 0 without a result is a failure", () => {
  assert.throws(() => remoteDeploy({ command: "rollback", target: "production", evidence: "unused" }, sshEnv, sshRecorder(0, "").run), /without a deployment result/);
});

test("staging gate: passes the exact release and names what is wrong otherwise", async () => {
  const serve = (ready: object, readyStatus = 200, mcpStatus = 401) => {
    const http = createServer((req, res) => {
      if (req.url === "/readyz") res.writeHead(readyStatus).end(JSON.stringify(ready));
      else if (req.url === "/mcp") res.writeHead(mcpStatus).end();
      else res.writeHead(200).end("<title>NOMOS</title>");
    });
    return new Promise<{ url: string; close: () => void }>((resolve) => http.listen(0, "127.0.0.1", () => resolve({ url: `http://127.0.0.1:${(http.address() as AddressInfo).port}`, close: () => http.close() })));
  };
  const failures = async (server: Awaited<ReturnType<typeof serve>>) => {
    const checks = await stagingGate(server.url, { buildId: buildId(1), repositoryCommit: COMMIT }, 2, 1);
    server.close();
    return checks.filter((c) => !c.ok).map((c) => c.name);
  };
  const good = { database: "ok", build: buildId(1), commit: COMMIT };
  assert.deepEqual(await failures(await serve(good)), []);
  assert.deepEqual(await failures(await serve({ ...good, build: buildId(2) })), ["build"]);
  assert.deepEqual(await failures(await serve({ ...good, database: "down" }, 503)), ["ready", "database"]);
  assert.deepEqual(await failures(await serve(good, 200, 200)), ["mcp refuses a caller without a token"]);
});

test("remote deploy: only staging can be reset", () => {
  assert.throws(() => parseRequest(["reset", "--target", "production"]), /usage/);
  const r = sshRecorder(0, "");
  assert.equal(remoteDeploy(parseRequest(["reset", "--target", "staging"]), sshEnv, r.run), 0);
  assert.match(r.all[0].args.at(-1)!, /nomos-deploy reset$/);
});

test("remote deploy: only an installation declared without tunnel says so to the host", () => {
  const evidence = path.join(mkdtempSync(path.join(tmpdir(), "nomos-evidence-")), "staging.json");
  const r = sshRecorder(0, "{}");
  remoteDeploy(parseRequest(["deploy", "--target", "staging", "--evidence", evidence, "--tunnel", "off"]), sshEnv, r.run);
  assert.match(r.all[0].args.at(-1)!, /nomos-deploy deploy \S+ 42 gitlab-ci-token --tunnel off$/);
});
