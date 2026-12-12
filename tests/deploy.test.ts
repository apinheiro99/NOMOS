// The deploy transaction with Docker and SSH replaced by recorders. tests/rehearsal/ runs the same code against real Docker.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { deploy, parseArgs, readState, rollback, type Deps, type Target } from "../deploy/prod/deploy.ts";
import { remoteDeploy, parseRequest, type Run } from "../scripts/git-ci/remote-deploy.ts";
import { stagingGate } from "../scripts/git-ci/staging-gate.ts";

const COMMIT = "a".repeat(40);
const buildId = (n: number) => `v2026.12.${String(n).padStart(6, "0")}`;

function releaseDir(n: number) {
  const dir = mkdtempSync(path.join(tmpdir(), "nomos-release-"));
  const name = `nomos-${buildId(n)}.tgz`;
  writeFileSync(path.join(dir, name), `release ${n}`);
  writeFileSync(path.join(dir, "manifest.json"), JSON.stringify({ buildId: buildId(n), repositoryCommit: COMMIT, artifact: { name, sha256: createHash("sha256").update(`release ${n}`).digest("hex") } }));
  return dir;
}

/** A host whose Docker runs whatever image was asked for, except the builds listed in `broken`. */
function host({ broken = [] as number[], tunnel = false, tunnelReady = true } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), "nomos-host-"));
  const target: Target = { root, private: path.join(root, "private"), bind: "127.0.0.1", adminAllowFrom: "127.0.0.1", allowedHosts: "nomos.example.com", tunnel, stack: "nomos", port: 8800, attempts: 2 };
  mkdirSync(target.private);
  const env = path.join(target.private, ".env");
  writeFileSync(env, "POSTGRES_PASSWORD=placeholder\nDATABASE_URL=placeholder\nNOMOS_MCP_TOKEN=placeholder\n", { mode: 0o600 });
  const calls: { args: string[]; env?: Record<string, string> }[] = [];
  let running = "";
  const deps: Deps = {
    sleep: async () => {},
    freeBytes: () => 10 * 1024 ** 3,
    docker(args, io = {}) {
      calls.push({ args, ...(io.env ? { env: io.env } : {}) });
      if (io.output) writeFileSync(io.output, "bytes");
      if (args[0] === "compose" && !args.includes("nomos-postgres")) running = io.env!.NOMOS_IMAGE.split(":")[1];
      if (args[0] === "exec" && args[1] === "nomos-server") {
        if (broken.some((n) => buildId(n) === running)) throw new Error("docker exec failed (exit 1)");
        return JSON.stringify({ ok: true, build: running, commit: COMMIT });
      }
      if (args[0] === "exec" && args[1] === "nomos-tunnel" && !tunnelReady) throw new Error("docker exec failed (exit 1)");
      if (args[0] === "image" && args[1] === "ls") return [1, 2, 3].map((n) => `nomos-server:${buildId(n)}`).join("\n");
      return "";
    },
  };
  const order = (word: string) => calls.findIndex((c) => c.args.includes(word));
  return { target, deps, calls, env, order, running: () => running, backups: () => readdirSync(path.join(target.private, "backups")) };
}

test("deploy: the candidate is promoted after a valid backup, and the one it replaces stays as previous", async () => {
  const h = host();
  assert.equal((await deploy(h.target, releaseDir(1), 1, h.deps)).ok, true);
  assert.equal((await deploy(h.target, releaseDir(2), 2, h.deps)).ok, true);
  const state = readState(h.target);
  assert.deepEqual([state.current?.build, state.previous?.build, state.order], [buildId(2), buildId(1), 2]);
  const steps = ["build", "pg_dump", "pg_restore", "--remove-orphans", "nomos-server"].map(h.order);
  assert.deepEqual(steps, [...steps].sort((a, b) => a - b));
  assert.equal(h.backups().length, 2);
  assert.equal(h.calls.find((c) => c.env)!.env!.NOMOS_ALLOWED_HOSTS, "nomos.example.com");
  assert.ok(!existsSync(path.join(h.target.root, "state", "deploy.lock")));
});

test("deploy: only the seven newest backups and the images of current and previous stay", async () => {
  const h = host();
  mkdirSync(path.join(h.target.private, "backups"));
  for (let i = 0; i < 9; i++) writeFileSync(path.join(h.target.private, "backups", `2020-01-0${i + 1}.dump`), "");
  await deploy(h.target, releaseDir(2), 2, h.deps);
  await deploy(h.target, releaseDir(3), 3, h.deps);
  assert.equal(h.backups().length, 7);
  assert.ok(!h.backups().includes("2020-01-04.dump"));
  assert.deepEqual(h.calls.filter((c) => c.args[1] === "rm").at(-1)!.args, ["image", "rm", `nomos-server:${buildId(1)}`]);
});

test("deploy: a candidate that never gets ready is replaced by the current image and is not recorded", async () => {
  const h = host({ broken: [2] });
  await deploy(h.target, releaseDir(1), 1, h.deps);
  const result = await deploy(h.target, releaseDir(2), 2, h.deps);
  assert.equal(result.ok, false);
  assert.equal("running" in result && result.running, buildId(1));
  assert.equal(h.running(), buildId(1));
  assert.deepEqual([readState(h.target).current?.build, readState(h.target).order], [buildId(1), 1]);
  assert.ok(existsSync(path.join(h.target.root, "state", "failed-server.log")));
});

test("deploy: a first deployment that fails is stopped, not left restarting", async () => {
  const h = host({ broken: [1] });
  assert.equal((await deploy(h.target, releaseDir(1), 1, h.deps)).ok, false);
  assert.deepEqual(h.calls.at(-1)!.args, ["stop", "nomos-server"]);
  assert.equal(readState(h.target).current, null);
});

test("deploy: with the tunnel on, a tunnel that does not connect fails the candidate", async () => {
  const h = host({ tunnel: true, tunnelReady: false });
  await assert.rejects(deploy(h.target, releaseDir(1), 1, h.deps), /tunnel-client is missing/);
  assert.equal(h.calls.length, 0);
  for (const dir of ["bin", "tunnel"]) mkdirSync(path.join(h.target.root, dir));
  writeFileSync(path.join(h.target.root, "bin", "tunnel-client"), "");
  writeFileSync(path.join(h.target.root, "tunnel", "tunnel-client.yaml"), "");
  const result = await deploy(h.target, releaseDir(1), 1, h.deps);
  assert.match("reason" in result ? result.reason : "", /nomos-tunnel is not ready/);
});

test("deploy: an older pipeline, an open .env, a missing secret, a full disk, a bad release and a running deployment change nothing", async () => {
  const h = host();
  await deploy(h.target, releaseDir(2), 2, h.deps);
  const before = h.calls.length;
  const refused = (expected: RegExp, deps = h.deps, release = releaseDir(3)) => assert.rejects(deploy(h.target, release, 3, deps), expected);
  await assert.rejects(deploy(h.target, releaseDir(1), 1, h.deps), /older than 2/);
  await refused(/less than 2 GiB/, { ...h.deps, freeBytes: () => 1 });
  const tampered = releaseDir(3);
  writeFileSync(path.join(tampered, `nomos-${buildId(3)}.tgz`), "tampered");
  await refused(/does not match its sha256/, h.deps, tampered);
  chmodSync(h.env, 0o644);
  await refused(/mode 600/);
  writeFileSync(h.env, "POSTGRES_PASSWORD=placeholder\n");
  await refused(/DATABASE_URL is not set/);
  writeFileSync(path.join(h.target.root, "state", "deploy.lock"), String(process.ppid));
  await refused(/another deployment is running/);
  assert.equal(h.calls.length, before);
});

test("deploy: the secret key is born once, after the preflight, keeps the rest of .env byte for byte and is never printed", async () => {
  const h = host();
  writeFileSync(h.env, "POSTGRES_PASSWORD=placeholder\nDATABASE_URL=placeholder\nNOMOS_MCP_TOKEN=placeholder", { mode: 0o600 }); // no final newline
  const before = readFileSync(h.env, "utf8");
  const stderr = process.stderr.write.bind(process.stderr);
  let printed = "";
  process.stderr.write = ((chunk: string) => { printed += chunk; return true; }) as never;
  try {
    chmodSync(h.env, 0o644);
    await assert.rejects(deploy(h.target, releaseDir(1), 1, h.deps), /mode 600/);
    assert.equal(readFileSync(h.env, "utf8"), before, "a refused host is not touched");
    chmodSync(h.env, 0o600);
    await deploy(h.target, releaseDir(1), 1, h.deps);
    const after = readFileSync(h.env, "utf8");
    const key = /\nNOMOS_SECRET_KEY=(.+)\n$/.exec(after)?.[1];
    assert.ok(after.startsWith(`${before}\n`) && key && Buffer.from(key, "base64").length === 32);
    assert.equal(statSync(h.env).mode & 0o777, 0o600);
    await deploy(h.target, releaseDir(2), 2, h.deps);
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
  assert.equal((await deploy(h.target, releaseDir(1), 1, h.deps)).ok, true);
});

test("deploy: running the same pipeline again keeps the version to go back to", async () => {
  const h = host();
  for (const n of [1, 2, 2]) await deploy(h.target, releaseDir(n), n, h.deps);
  assert.equal(readState(h.target).previous?.build, buildId(1));
});

test("rollback: goes to the previous image without touching the database; older pipelines stay refused", async () => {
  const h = host();
  await assert.rejects(rollback(h.target, h.deps), /no previous deployment/);
  for (const n of [1, 2]) await deploy(h.target, releaseDir(n), n, h.deps);
  const before = h.calls.length;
  assert.equal((await rollback(h.target, h.deps)).ok, true);
  assert.equal(h.running(), buildId(1));
  assert.deepEqual([readState(h.target).current?.build, readState(h.target).previous?.build, readState(h.target).order], [buildId(1), buildId(2), 2]);
  assert.ok(!h.calls.slice(before).some((c) => c.args.some((a) => a.startsWith("pg_"))));
  await assert.rejects(deploy(h.target, releaseDir(1), 1, h.deps), /older than 2/);
});

test("deploy arguments: deployment policy has no default and typos are refused", () => {
  const base = ["--root", "/srv/nomos", "--private", "/srv/nomos/private", "--bind", "127.0.0.1", "--admin-allow-from", "127.0.0.1"];
  assert.equal(parseArgs(["rollback", ...base]).target.tunnel, false);
  assert.throws(() => parseArgs(["rollback", ...base.slice(0, -1), ""]), /missing --admin-allow-from/);
  assert.throws(() => parseArgs(["deploy", ...base, "--release", "r", "--order", "x"]), /--order/);
  assert.throws(() => parseArgs(["rollback", ...base, "--tunel", "on"]), /bad argument/);
});

const KEY = "KEY-MARKER";
const sshEnv = {
  NOMOS_DEPLOY_HOST: "target.example.com", NOMOS_DEPLOY_USER: "deployer", NOMOS_DEPLOY_ROOT: "/srv/nomos", NOMOS_DEPLOY_SSH_KEY_B64: Buffer.from(KEY).toString("base64"), NOMOS_DEPLOY_KNOWN_HOSTS: "/pinned/known_hosts",
  NOMOS_PRIVATE_PATH: "/srv/nomos/private", NOMOS_BIND: "127.0.0.1", NOMOS_ADMIN_ALLOW_FROM: "127.0.0.1,203.0.113.0/24", NOMOS_ALLOWED_HOSTS: "nomos.example.com", CI_PIPELINE_IID: "42",
};

function sshRecorder(status = 0, result = `{"ok":${status === 0}}`) {
  const remote: string[] = [];
  const all: string[][] = [];
  const run: Run = (command, args) => {
    all.push([command, ...args]);
    if (command !== "ssh") return { status: 0, stdout: "" };
    assert.equal(statSync(args[1]).mode & 0o777, 0o600);
    remote.push(args.at(-1)!);
    if (args.at(-1)!.startsWith("mktemp")) return { status: 0, stdout: "/tmp/nomos-deploy.AbCd1234\n" };
    return args.at(-1)!.includes("deploy.ts") ? { status, stdout: result } : { status: 0, stdout: "" };
  };
  return { run, remote, all };
}

test("remote deploy: pinned host key, key never on a command line, result kept, transfer directory always removed", () => {
  const evidence = path.join(mkdtempSync(path.join(tmpdir(), "nomos-evidence-")), "out", "evidence.json");
  const r = sshRecorder(1);
  assert.equal(remoteDeploy({ command: "deploy", release: "release", evidence }, sshEnv, r.run), 1);
  const lines = r.all.map((c) => c.join(" ")).join("\n");
  assert.match(lines, /StrictHostKeyChecking=yes.*UserKnownHostsFile=\/pinned\/known_hosts.*deployer@target\.example\.com/);
  assert.ok(!lines.includes(KEY) && !lines.includes(sshEnv.NOMOS_DEPLOY_SSH_KEY_B64));
  assert.match(r.remote[2], /^cd \/tmp\/nomos-deploy\.AbCd1234 && node deploy\/prod\/deploy\.ts 'deploy' '--root' '\/srv\/nomos'.*'--allowed-hosts' 'nomos\.example\.com' '--tunnel' 'off' '--order' '42' '--release'/);
  assert.equal(readFileSync(evidence, "utf8"), '{"ok":false}');
  assert.equal(r.remote.at(-1), "rm -r -- /tmp/nomos-deploy.AbCd1234");
});

test("remote deploy: a missing variable stops before anything is sent; rollback takes no release", () => {
  const r = sshRecorder();
  assert.throws(() => remoteDeploy({ command: "rollback", evidence: "x" }, { ...sshEnv, NOMOS_BIND: "" }, r.run), /NOMOS_BIND is not set/);
  assert.equal(r.all.length, 0);
  assert.throws(() => parseRequest(["rollback", "--release", "release", "--evidence", "x"]), /usage/);
  assert.throws(() => parseRequest(["deploy", "--evidence", "x"]), /usage/);
});

test("remote deploy: the test Taiga needs only the SSH variables, starts from nothing and is removed with its data", () => {
  const ssh = { ...sshEnv, NOMOS_PRIVATE_PATH: "", NOMOS_BIND: "", NOMOS_ADMIN_ALLOW_FROM: "" };
  const up = sshRecorder();
  assert.equal(remoteDeploy(parseRequest(["test-taiga-up", "--project", "8123"]), ssh, up.run), 0);
  assert.match(up.remote[2], /compose\.test-taiga\.yaml down -v && NOMOS_E2E_PROJECT=8123 docker compose -p nomos-taiga .* up -d --wait$/);
  const down = sshRecorder();
  assert.equal(remoteDeploy(parseRequest(["test-taiga-down"]), ssh, down.run), 0);
  assert.match(down.remote[2], /compose\.test-taiga\.yaml down -v$/);
  assert.throws(() => parseRequest(["test-taiga-up", "--project", "1; reboot"]), /usage/);
  assert.throws(() => parseRequest(["test-taiga-up"]), /usage/);
});

test("remote deploy: a target that exits 0 without a result is a failure", () => {
  assert.throws(() => remoteDeploy({ command: "rollback", evidence: "unused" }, sshEnv, sshRecorder(0, "").run), /without a deployment result/);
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
