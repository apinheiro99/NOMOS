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

// Rules matrix: the `if:` of every job is evaluated for a feature push, a default-branch push and a tag pipeline.
const ciText = () => readFileSync(path.resolve(import.meta.dirname, "../../.gitlab-ci.yml"), "utf8");
function rulesOf(ci: string, name: string): string[] {
  const section = ci.split(`\n${name}:\n`)[1]; if (!section) return [];
  const body = section.split(/\n(?=[".\w])/)[0]!;
  const own = [...body.matchAll(/- if: '([^']+)'(?:\n\s+when: (\w+))?/g)].map((m) => `${m[1]}|${m[2] ?? "on_success"}`);
  if (own.length) return own;
  const parents = [...body.matchAll(/extends:\s*((?:- \S+\s*)+|\S+)/g)].flatMap((m) => m[1]!.match(/\.[\w-]+/g) ?? []);
  for (const p of parents) { const r = rulesOf(ci, p); if (r.length) return r; }
  return [];
}
function runs(rules: string[], ctx: { tag?: string; source: string; branch?: string }): string | null {
  for (const rule of rules) {
    const [cond, when] = rule.split("|") as [string, string];
    const vars: Record<string, string> = { CI_COMMIT_TAG: ctx.tag ?? "", CI_PIPELINE_SOURCE: ctx.source, CI_COMMIT_BRANCH: ctx.branch ?? "", CI_DEFAULT_BRANCH: "main" };
    const expr = cond.replace(/\$(\w+)/g, (_, v) => JSON.stringify(vars[v] ?? "")).replace(/&&/g, "&&");
    if (new Function(`return (${expr}) ? true : false;`)()) return when === "never" ? null : when;
  }
  return null;
}

test("delivery contract: a feature branch or a tag pipeline never tags, publishes or deploys; main never runs validation", () => {
  const ci = ciText();
  const delivery = ["Build Release", "Image Check", "Deploy Staging", "Staging Gate", "Staging E2E", "Publish GitHub", "Deploy Production", "ci-tag-green", "ci-tag-red"];
  const validation = ["Public Release Check", "Package Check", "Release Check"];
  const feature = { source: "push", branch: "story/1-x" };
  const main = { source: "push", branch: "main" };
  const tagPipeline = { source: "push", tag: "v2026.12.000001" };
  for (const name of delivery.map((n) => (n.startsWith("ci-") ? n : `"${n}"`))) {
    assert.equal(runs(rulesOf(ci, name), feature), null, `${name} on a feature branch`);
    assert.ok(["on_success", "on_failure"].includes(runs(rulesOf(ci, name), main) ?? ""), `${name} on main`);
    assert.equal(runs(rulesOf(ci, name), tagPipeline), null, `${name} on a tag`);
  }
  for (const name of validation.map((n) => `"${n}"`)) {
    assert.equal(runs(rulesOf(ci, name), feature), "on_success", name);
    assert.equal(runs(rulesOf(ci, name), main), null, name);
    assert.equal(runs(rulesOf(ci, name), tagPipeline), null, name);
  }
  assert.equal(runs(rulesOf(ci, '"Rollback Production"'), main), "manual");
  assert.equal(runs(rulesOf(ci, '"Rollback Production"'), feature), null);
  // Merge-request pipelines run nothing at all.
  for (const name of [...delivery.map((n) => (n.startsWith("ci-") ? n : `"${n}"`)), ...validation.map((n) => `"${n}"`)]) assert.equal(runs(rulesOf(ci, name), { source: "merge_request_event", branch: "main" }), null, name);
});

test("delivery contract: the needs DAG makes a failed staging E2E block green tag, publication and production", () => {
  const ci = ciText();
  const job = (name: string) => ci.split(`\n${name}:\n`)[1]!.split(/\n(?=[".\w])/)[0]!;
  const needs = (name: string) => [...(/needs:\n((?:\s+- .*\n?|\s+job: .*\n|\s+artifacts: .*\n)+)/.exec(job(name))?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((m) => m[1]!);
  assert.deepEqual(needs('"Deploy Staging"'), ["Build Release", "Image Check"]);
  assert.deepEqual(needs('"Staging Gate"'), ["Build Release", "Deploy Staging"]);
  assert.deepEqual(needs('"Staging E2E"'), ["Build Release", "Staging Gate"]);
  assert.deepEqual(needs('"Publish GitHub"'), ["ci-tag-green", "Build Release", "Staging E2E"]);
  assert.deepEqual(needs('"Deploy Production"'), ["Build Release", "Publish GitHub", "Staging E2E"]);
  // ci-tag-green has no needs, so it waits for every earlier stage: on_success is "everything before it passed"; the red tag is its mirror.
  assert.doesNotMatch(job("ci-tag-green"), /allow_failure/);
  assert.match(job("ci-tag-red"), /CI_TAG_RESULT: fail/);
  assert.match(job(".ci-tag"), /\[ "\$CI_TAG_RESULT" = "fail" \]; then TAG="\$\{TAG\}-fail"/);
  assert.doesNotMatch(job('"Publish GitHub"'), /ci-tag-red/);
});

test("publish: a tag that is missing or points at another commit stops before any push to GitHub", async () => {
  const { publish } = await import("../../scripts/git-ci/publish-github.ts");
  const priv = mkdtempSync(path.join(tmpdir(), "nomos-priv-"));
  const { mkdirSync } = await import("node:fs");
  mkdirSync(path.join(priv, "credentials", "github"), { recursive: true });
  writeFileSync(path.join(priv, "credentials", "github", "nomos"), "unused");
  writeFileSync(path.join(priv, ".env"), "NOMOS_GITHUB_OWNER=x\nNOMOS_GITHUB_REPOSITORY=/nonexistent/github.git\n");
  const calls: string[][] = [];
  const env = { CI_COMMIT_SHA: "a".repeat(40), CI_PIPELINE_IID: "7", CI_PIPELINE_CREATED_AT: "2026-12-01T00:00:00Z", NOMOS_PRIVATE_PATH: priv };
  const fake = (tagSha?: string) => (args: string[]) => {
    calls.push(args);
    if (args[0] === "fetch" && !tagSha) throw new Error("couldn't find remote ref");
    return args[0] === "rev-parse" ? (tagSha as string) : "";
  };
  assert.throws(() => publish(env, fake()), /remote ref/);
  assert.throws(() => publish(env, fake("b".repeat(40))), /not the tested commit/);
  assert.equal(calls.some((c) => c[0] === "push"), false);
  assert.throws(() => publish({ ...env, CI_COMMIT_SHA: "" }, fake("a".repeat(40))), /CI_COMMIT_SHA/);
  // Exact commit only: the dry run records the two pushes and both carry the tested SHA and its own tag.
  calls.length = 0;
  assert.deepEqual(publish(env, fake("a".repeat(40))), { tag: "v2026.12.000007" });
  assert.deepEqual(calls.filter((c) => c[0] === "push").map((c) => c.slice(2)), [[`${"a".repeat(40)}:refs/heads/main`], ["refs/tags/v2026.12.000007:refs/tags/v2026.12.000007"]]);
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
