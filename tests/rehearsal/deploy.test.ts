// The whole delivery on this machine with real Docker, beside any running stack: `npm run test:rehearsal`.
// It builds the release, deploys it, writes data, recreates the containers, deploys a broken release and rolls back. Everything it creates is removed.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { after } from "node:test";
import { deploy, readState, rollback, type Target } from "../../deploy/prod/deploy.ts";
import { buildImage } from "../../deploy/prod/build-image.ts";
import { stagingGate } from "../../scripts/git-ci/staging-gate.ts";
import { build as buildRelease, readRelease } from "../../scripts/release.ts";

const migrations = readdirSync(path.join(import.meta.dirname, "../../packages/server/migrations")).length;
const COMMIT = "a".repeat(40);
const buildId = (n: number) => `v2026.12.00000${n}`;
// The stack takes its database settings from the rehearsal .env only; an ambient value would override it in compose.
delete process.env.DATABASE_URL;
delete process.env.POSTGRES_PASSWORD;
const id = randomBytes(3).toString("hex");
const root = mkdtempSync(path.join(tmpdir(), "nomos-rehearsal-"));
const stack = `nomos-f2test-${id}`;
// A browser on this machine reaches a published port through the Docker bridge, whose address is not known beforehand.
const target: Target = { root, private: path.join(root, "private"), bind: "127.0.0.1", adminAllowFrom: "0.0.0.0/0", allowedHosts: "", tunnel: false, stack, port: Number(process.env.NOMOS_REHEARSAL_PORT ?? 18800), attempts: 15 };
const url = `http://127.0.0.1:${target.port}`;

const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const sql = (query: string) => docker("exec", `${stack}-postgres`, "psql", "-U", "nomos", "-tAc", query);
const release = (n: number) => path.join(root, `release-${n}`);

/** Release `from` under another build id, after `change` edited its files. */
function derive(from: number, n: number, change: (app: string) => void) {
  const app = mkdtempSync(path.join(root, "app-"));
  execFileSync("tar", ["-xzf", path.join(release(from), readRelease(release(from)).artifact.name), "-C", app]);
  change(app);
  mkdirSync(release(n));
  const name = `nomos-${buildId(n)}.tgz`;
  execFileSync("tar", ["-czf", path.join(release(n), name), "-C", app, "."]);
  rmSync(app, { recursive: true });
  const sha256 = createHash("sha256").update(readFileSync(path.join(release(n), name))).digest("hex");
  writeFileSync(path.join(release(n), "manifest.json"), JSON.stringify({ buildId: buildId(n), repositoryCommit: COMMIT, artifact: { name, sha256 } }));
}

const gatePasses = async (n: number) => assert.deepEqual((await stagingGate(url, { buildId: buildId(n), repositoryCommit: COMMIT })).filter((c) => !c.ok), []);

after(() => {
  const containers = docker("ps", "-aq", "--filter", `label=com.docker.compose.project=${stack}`).split("\n").filter(Boolean);
  if (containers.length > 0) docker("rm", "-f", ...containers);
  for (const network of docker("network", "ls", "-q", "--filter", `label=com.docker.compose.project=${stack}`).split("\n").filter(Boolean)) docker("network", "rm", network);
  for (const volume of docker("volume", "ls", "-q", "--filter", `label=com.docker.compose.project=${stack}`).split("\n").filter(Boolean)) docker("volume", "rm", volume);
  // The database files belong to the container's postgres user.
  docker("run", "--rm", "-v", `${root}:/rehearsal`, "node:26-bookworm-slim", "sh", "-c", "rm -rf /rehearsal/*");
  const images = docker("image", "ls", "-q", `${stack}-server`).split("\n").filter(Boolean);
  if (images.length > 0) docker("image", "rm", "-f", ...images);
  rmSync(root, { recursive: true, force: true });
});

/** What the pipeline does once: the release becomes an image the deploy takes by name. */
function image(n: number) {
  const tag = `nomos-rehearsal-release:${n}`;
  buildImage(release(n), tag);
  return tag;
}

test("rehearsal: deploy, recreate, broken candidate, rollback", { timeout: 600_000 }, async (t) => {
  mkdirSync(target.private);
  const hex = randomBytes(12).toString("hex");
  writeFileSync(path.join(target.private, ".env"), `POSTGRES_PASSWORD=${hex}\nDATABASE_URL=postgres://nomos:${hex}@nomos-postgres:5432/nomos\n`, { mode: 0o600 });
  buildRelease({ buildId: buildId(1), repositoryCommit: COMMIT, out: release(1) });

  await t.test("first deploy: migrated, ready, accepted by the gate, hardened", async () => {
    const result = await deploy(target, image(1), 1);
    assert.equal(result.ok, true, JSON.stringify(result));
    await gatePasses(1);
    assert.equal(sql("SELECT count(*) FROM pgmigrations"), String(migrations));
    assert.deepEqual(docker("ps", "--format", "{{.Names}}", "--filter", `label=com.docker.compose.project=${stack}`).split("\n").sort(), [`${stack}-postgres`, `${stack}-server`]);
    assert.throws(() => docker("exec", `${stack}-server`, "sh", "-c", "touch /opt/nomos/x"), /Read-only/);
    assert.equal(docker("exec", `${stack}-server`, "id", "-u"), "1000");
    // The only writable place that lasts: the webhook volume, owned by the user of the server.
    assert.equal((await fetch(`http://127.0.0.1:${target.port}/taiga-webhook`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status, 204);
  });

  await t.test("recreating the containers keeps the data", async () => {
    // A project is born with a workflow version (with its Stories flow, or the boot adds one): the witness has the same.
    sql("WITH p AS (INSERT INTO projects (name) VALUES ('kept') RETURNING id) INSERT INTO workflow_versions (project_id, number, status, author, document) SELECT id, 1, 'active', 'rehearsal', '{\"states\":[{\"itemType\":\"story\"}]}' FROM p");
    docker("rm", "-f", `${stack}-server`, `${stack}-postgres`);
    assert.equal((await deploy(target, image(1), 1)).ok, true);
    assert.equal(sql("SELECT name FROM projects"), "kept");
    assert.equal(docker("exec", `${stack}-server`, "sh", "-c", "ls /var/lib/nomos/webhooks/raw | wc -l"), "1");
  });

  await t.test("a newer release replaces it and leaves a backup that restores", async () => {
    derive(1, 2, (app) => writeFileSync(path.join(app, "packages/server/migrations/9001_next.sql"), "-- Up Migration\nALTER TABLE projects ADD COLUMN note text;\n"));
    assert.equal((await deploy(target, image(2), 2)).ok, true);
    await gatePasses(2);
    assert.equal(sql("SELECT count(*) FROM pgmigrations"), String(migrations + 1));
    const newest = readdirSync(path.join(target.private, "backups")).filter((f) => f.endsWith(".dump")).sort().at(-1)!;
    docker("exec", `${stack}-postgres`, "createdb", "-U", "nomos", "restored");
    docker("cp", path.join(target.private, "backups", newest), `${stack}-postgres:/tmp/restore.dump`);
    docker("exec", `${stack}-postgres`, "pg_restore", "-U", "nomos", "-d", "restored", "/tmp/restore.dump");
    assert.equal(docker("exec", `${stack}-postgres`, "psql", "-U", "nomos", "-d", "restored", "-tAc", "SELECT name FROM projects"), "kept");
  });

  await t.test("a candidate with a broken server and one with a broken migration both give the place back", async () => {
    derive(2, 3, (app) => writeFileSync(path.join(app, "packages/server/dist/http-index.js"), "process.exit(1);\n"));
    derive(2, 4, (app) => writeFileSync(path.join(app, "packages/server/migrations/9002_bad.sql"), "-- Up Migration\nDROP TABLE projects CASCADE;\nSELECT no_such_function();\n"));
    for (const n of [3, 4]) {
      const result = await deploy(target, image(n), n);
      assert.equal(result.ok, false);
      assert.equal("running" in result && result.running, buildId(2));
      await gatePasses(2);
      assert.equal(sql("SELECT name FROM projects"), "kept");
    }
    assert.match(readFileSync(path.join(root, "state", "failed-server.log"), "utf8"), /no_such_function/);
  });

  await t.test("manual rollback: the previous image runs on the newer schema", async () => {
    assert.equal((await rollback(target)).ok, true);
    await gatePasses(1);
    assert.equal(sql("SELECT name FROM projects"), "kept");
    assert.equal(readState(target).current?.build, buildId(1));
  });

  await t.test("a database that is down turns /readyz red without restarting the server", async () => {
    docker("stop", `${stack}-postgres`);
    assert.equal((await fetch(`${url}/readyz`)).status, 503);
    assert.equal((await fetch(`${url}/livez`)).status, 200);
    assert.equal(docker("inspect", "-f", "{{.RestartCount}}", `${stack}-server`), "0");
    docker("start", `${stack}-postgres`);
    await gatePasses(1);
  });
});
