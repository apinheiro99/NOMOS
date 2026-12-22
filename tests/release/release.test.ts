import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { childYaml } from "../../scripts/ci-tests.ts";
import { verifyRelease } from "../../scripts/release.ts";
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


test("public surface: private addresses, secrets and key blocks are flagged; placeholders are not", () => {
  const categories = (text: string) => scanText(text).map((h) => h.category);
  assert.deepEqual(categories("TAIGA_URL=http://192." + "168.1.5:9000"), ["private-network-address"]);
  assert.deepEqual(categories("TAIGA_PASSWORD=" + "hunter2hunter2"), ["secret-assignment"]);
  assert.deepEqual(categories("-----BEGIN PRIVATE" + " KEY-----"), ["private-key-block"]);
  assert.deepEqual(categories("TAIGA_URL=https://taiga.example.com\nTAIGA_PASSWORD=<your-password>"), []);
});

// F0 audit #3: real git repositories, no mocks. The "GitLab" and "GitHub" remotes are local bare repos.



test("delivery contract: every image is pinned by digest, and CI tests the PostgreSQL that is deployed", () => {
  const read = (file: string) => readFileSync(path.resolve(import.meta.dirname, "../..", file), "utf8");
  const images = [read("deploy/prod/Dockerfile"), read("deploy/prod/compose.yaml"), read("deploy/prod/compose.tunnel.yaml"), read("deploy/prod/compose.test-taiga.yaml")].flatMap((text) => [...text.matchAll(/^(?:FROM| +image:) (?!\$)(.+)$/gm)].map((m) => m[1]));
  assert.equal(images.length, 5);
  for (const image of images) assert.match(image, /@sha256:[0-9a-f]{64}$/);
  assert.ok(childYaml(1, 1, false).includes(images.find((image) => image.startsWith("postgres:"))!));
});

test("git helpers: post-merge and the tag CLI never push the integration branch", async () => {
  const { execFileSync } = await import("node:child_process");
  const { main } = await import("../../scripts/git-ci/cli.ts");
  const root = mkdtempSync(path.join(tmpdir(), "nomos-hook-"));
  const e = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
  const run = (cwd: string, ...a: string[]) => execFileSync("git", a, { cwd, encoding: "utf8", env: e }).trim();
  const [remote, work] = [path.join(root, "r.git"), path.join(root, "w")];
  run(root, "init", "-q", "--bare", remote); run(root, "init", "-q", "-b", "main", work);
  run(work, "remote", "add", "origin", remote);
  writeFileSync(path.join(work, "f"), "1"); run(work, "add", "."); run(work, "commit", "-q", "-m", "one");
  run(work, "push", "-q", "origin", "main");
  writeFileSync(path.join(work, "f"), "2"); run(work, "commit", "-qam", "two"); // local main is ahead of the remote
  const before = run(remote, "rev-parse", "refs/heads/main");
  const stderr = console.error; console.error = () => {};
  try { assert.equal(main(["post-merge"], work, { ...process.env }), 0); } finally { console.error = stderr; }
  assert.equal(run(remote, "rev-parse", "refs/heads/main"), before);
  const hook = readFileSync(path.resolve(import.meta.dirname, "../../.githooks/post-merge"), "utf8");
  assert.doesNotMatch(hook, /git\s+push/);
});

const ciText = () => readFileSync(path.resolve(import.meta.dirname, "../../.gitlab-ci.yml"), "utf8");
const job = (name: string) => ciText().split(`\n${name}:\n`)[1]!.split(/\n(?=[".\w])/)[0]!;

test("delivery contract: every job runs on the central runner and no tag but the release tag is created", () => {
  assert.deepEqual(ciText().match(/^ *tags:\n(?: +- .*\n)+/gm), ["  tags:\n    - nomos\n"]);
  assert.doesNotMatch(ciText(), /docker-prod|ci-tag-(green|red)/);
});

test("delivery contract: only the default branch delivers, in the order staging, E2E, tag, GitHub, production", () => {
  assert.match(job(".delivery"), /if: '\$CI_COMMIT_BRANCH == \$CI_DEFAULT_BRANCH'/);
  for (const name of ['"Deploy Staging"', '"E2E Staging"', '"Release Tag"', '"Publish GitHub"', ".production"]) assert.match(job(name), /extends: \.delivery/);
  assert.match(job('"E2E Staging"'), /job: "Deploy Staging"/);
  assert.match(job('"Release Tag"'), /needs: \["E2E Staging"\]/);
  assert.match(job('"Publish GitHub"'), /job: "Release Tag"[\s\S]*NOMOS_PUBLISH_GITHUB == "true"/);
  assert.match(job('"Deploy Production"'), /- "E2E Staging"\n\s+- "Release Tag"\n\s+- job: "Publish GitHub"\n\s+optional: true/);
  assert.match(job(".production"), /&& \$NOMOS_PROD_HOST/);
});

test("delivery contract: the image is built once, after every validation job", () => {
  const validation = [...ciText().matchAll(/^("[^"]+"):\n {2}extends: \.validate\n/gm)].map((m) => m[1]!);
  assert.equal(validation.length, 5);
  for (const name of [...validation, '"Tests"']) assert.ok(job('"Build Release"').includes(name), name);
  assert.match(job('"Tests"'), /artifact: ci-plan\/child\.yml[\s\S]*strategy: depend/);
  assert.equal(ciText().match(/build-release-image\.ts/g)?.length, 1);
});
