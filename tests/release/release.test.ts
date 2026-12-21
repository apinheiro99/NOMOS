import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { verifyRelease } from "../../scripts/release.ts";
import { greenTag } from "../../scripts/git-ci/publish-github.ts";
import { scanText } from "../../scripts/public-surface.ts";

const manifestFor = (bytes: string, sha = createHash("sha256").update(bytes).digest("hex")) => ({
  buildId: "v2026.11.000001",
  repositoryCommit: "a".repeat(40),
  artifact: { name: "nomos-v2026.11.000001.tgz", sha256: sha },
});

function releaseDir(bytes: string, manifest: object) {
  const dir = mkdtempSync(path.join(tmpdir(), "nomos-release-"));
  writeFileSync(path.join(dir, "nomos-v2026.11.000001.tgz"), bytes);
  writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(manifest));
  return dir;
}

test("release: a manifest that matches its artifact verifies", () => {
  assert.deepEqual(verifyRelease(releaseDir("payload", manifestFor("payload"))), []);
});

test("release: a tampered artifact and a missing manifest are refused", () => {
  assert.deepEqual(verifyRelease(releaseDir("tampered", manifestFor("payload"))), ["the artifact does not match its sha256"]);
  assert.deepEqual(verifyRelease(mkdtempSync(path.join(tmpdir(), "nomos-release-"))), ["manifest.json is missing"]);
});

test("publish: the green tag grammar is vYYYY.MM.NNNNNN from the pipeline creation time and iid", () => {
  assert.equal(greenTag("2026-11-24T18:00:00Z", "13"), "v2026.11.000013");
});

test("public surface: private addresses, secrets and key blocks are flagged; placeholders are not", () => {
  const categories = (text: string) => scanText(text).map((h) => h.category);
  assert.deepEqual(categories("TAIGA_URL=http://192." + "168.1.5:9000"), ["private-network-address"]);
  assert.deepEqual(categories("TAIGA_PASSWORD=" + "hunter2hunter2"), ["secret-assignment"]);
  assert.deepEqual(categories("-----BEGIN PRIVATE" + " KEY-----"), ["private-key-block"]);
  assert.deepEqual(categories("TAIGA_URL=https://taiga.example.com\nTAIGA_PASSWORD=<your-password>"), []);
});

// F0 audit #3: real git repositories, no mocks. The "GitLab" and "GitHub" remotes are local bare repos.
test("publish: an older pipeline can never overwrite a newer publication", async () => {
  const { publish } = await import("../../scripts/git-ci/publish-github.ts");
  const { execFileSync } = await import("node:child_process");
  const { writeFileSync, mkdirSync } = await import("node:fs");
  const root = mkdtempSync(path.join(tmpdir(), "nomos-publish-"));
  const run = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } }).trim();
  const [gitlab, github, work, priv] = ["gitlab.git", "github.git", "work", "private"].map((n) => path.join(root, n));
  run(root, "init", "-q", "--bare", gitlab); run(root, "init", "-q", "--bare", github); run(root, "init", "-q", "-b", "main", work);
  run(work, "remote", "add", "origin", gitlab);
  const commit = (n: string) => { writeFileSync(path.join(work, "f"), n); run(work, "add", "."); run(work, "commit", "-q", "-m", n); return run(work, "rev-parse", "HEAD"); };
  const [older, newer] = [commit("one"), commit("two")];
  run(work, "tag", "v2026.11.000001", older); run(work, "tag", "v2026.11.000002", newer); run(work, "push", "-q", "origin", "main", "--tags");
  mkdirSync(path.join(priv, "credentials", "github"), { recursive: true }); mkdirSync(path.join(priv, "config"), { recursive: true });
  writeFileSync(path.join(priv, "credentials", "github", "nomos"), "unused");
  writeFileSync(path.join(priv, ".env"), `NOMOS_GITHUB_OWNER=x\nNOMOS_GITHUB_REPOSITORY=${github}\n`);
  const git = (args: string[], env?: NodeJS.ProcessEnv) => execFileSync("git", args, { cwd: work, encoding: "utf8", env: { ...process.env, ...env } }).trim();
  const env = (sha: string, iid: string) => ({ CI_COMMIT_SHA: sha, CI_PIPELINE_IID: iid, CI_PIPELINE_CREATED_AT: "2026-11-25T00:00:00Z", NOMOS_PRIVATE_PATH: priv });
  assert.deepEqual(publish(env(newer, "2"), git), { tag: "v2026.11.000002" });
  assert.throws(() => publish(env(older, "1"), git), /git push/);
  assert.equal(run(github, "rev-parse", "refs/heads/main"), newer);
  // A host that still has only the legacy config/github.env keeps publishing; the .env wins when both exist.
  rmSync(path.join(priv, ".env"));
  writeFileSync(path.join(priv, "config", "github.env"), `NOMOS_GITHUB_OWNER=x\nNOMOS_GITHUB_REPOSITORY=${github}\n`);
  assert.deepEqual(publish(env(newer, "2"), git), { tag: "v2026.11.000002" });
});

test("delivery contract: hosts are touched only from the default branch, and production comes after the staging E2E", () => {
  const ci = readFileSync(path.resolve(import.meta.dirname, "../../.gitlab-ci.yml"), "utf8");
  const job = (name: string) => ci.split(`\n${name}:\n`)[1].split(/\n(?=[".\w])/)[0];
  assert.deepEqual(/^stages:\n((?: {2}- .*\n)+)/m.exec(ci)![1].match(/\w+/g), ["validate", "release", "deploy_staging", "verify_staging", "e2e_staging", "tag", "deploy_production"]);
  assert.match(job(".delivery"), /\$CI_COMMIT_BRANCH == \$CI_DEFAULT_BRANCH'/);
  for (const name of [".staging", ".production"]) assert.match(job(name), /extends: \.delivery/);
  for (const name of ["Deploy Staging", "Staging Gate", "Staging E2E"]) assert.match(job(`"${name}"`), /extends: \.staging/);
  assert.match(job('"Deploy Production"'), /extends: \.production[\s\S]*job: "Staging E2E"/);
  const rollback = job('"Rollback Production"');
  assert.match(rollback, /extends: \.production[\s\S]*\$CI_COMMIT_BRANCH == \$CI_DEFAULT_BRANCH'\n\s+when: manual\n\s+allow_failure: true/);
  // Every command that reaches a host is inside one of the jobs checked above.
  const calls = (text: string) => text.match(/remote-deploy\.ts [\w-]+/g) ?? [];
  const gated = ["Deploy Staging", "Staging E2E", "Deploy Production", "Rollback Production"].flatMap((name) => calls(job(`"${name}"`)));
  assert.deepEqual(gated.map((call) => call.split(" ")[1]), ["deploy", "test-taiga-up", "test-taiga-down", "deploy", "rollback"]);
  assert.equal(calls(ci).length, gated.length);
});

test("delivery contract: nothing is tagged green or published before the staging E2E, and any earlier failure is tagged red", () => {
  const read = (file: string) => readFileSync(path.resolve(import.meta.dirname, "../..", file), "utf8");
  const ci = read(".gitlab-ci.yml");
  const job = (name: string) => ci.split(`\n${name}:\n`)[1]!.split(/\n(?=[".\w])/)[0]!;
  // The tag stage follows the E2E, so on_success means the whole gate passed and on_failure sees a staging or E2E failure.
  assert.match(job(".ci-tag"), /stage: tag/);
  assert.match(job("ci-tag-green"), /when: on_success/);
  assert.match(job("ci-tag-red"), /when: on_failure/);
  for (const name of ["ci-tag-green", "ci-tag-red"]) assert.doesNotMatch(job(name), /needs:/);
  const publication = job('"Publish GitHub"');
  assert.match(publication, /stage: tag\n/);
  for (const needed of ["ci-tag-green", "Staging E2E"]) assert.ok(publication.includes(needed), needed);
  assert.doesNotMatch(job('"Build Release"'), /- "ci-tag/);
  assert.match(read("README.md"), /E2E\] --> T\[Tag and publish\] --> P\[Production\]/);
});

test("delivery contract: every image is pinned by digest, and CI tests the PostgreSQL that is deployed", () => {
  const read = (file: string) => readFileSync(path.resolve(import.meta.dirname, "../..", file), "utf8");
  const images = [read("deploy/prod/Dockerfile"), read("deploy/prod/compose.yaml"), read("deploy/prod/compose.tunnel.yaml"), read("deploy/prod/compose.test-taiga.yaml")].flatMap((text) => [...text.matchAll(/^(?:FROM| +image:) (?!\$)(.+)$/gm)].map((m) => m[1]));
  assert.equal(images.length, 5);
  for (const image of images) assert.match(image, /@sha256:[0-9a-f]{64}$/);
  assert.ok(read(".gitlab-ci.yml").includes(images.find((image) => image.startsWith("postgres:"))!));
});
