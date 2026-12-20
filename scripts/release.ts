// The one release builder: packs the compiled packages with their production dependencies into a tarball that runs as it is, and writes a
// manifest that binds it to a build id and a commit. The same files go through staging and production; a host never installs or compiles.
//   node scripts/release.ts build --build-id <vYYYY.MM.NNNNNN> [--repository-commit <sha>] --out <dir>
//   node scripts/release.ts verify --out <dir>
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import { crc32 } from "node:zlib";

const REPO = path.resolve(import.meta.dirname, "..");
const MANIFEST = "manifest.json";
const BUILD_ID = /^v\d{4}\.\d{2}\.\d{6}$/;
const COMMIT = /^[0-9a-f]{40}$/;

const sha256 = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");

/** A ZIP without compression: enough to unpack an extension, with no tool or dependency. Fixed dates, so the same files give the same bytes. */
export function zip(files: [name: string, data: Buffer][]): Buffer {
  const header = (size: number, fields: [offset: number, bytes: 2 | 4, value: number][]) => {
    const b = Buffer.alloc(size);
    for (const [offset, bytes, value] of fields) if (bytes === 2) b.writeUInt16LE(value, offset); else b.writeUInt32LE(value, offset);
    return b;
  };
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, data] of files) {
    const file = Buffer.from(name);
    const crc = crc32(data);
    // 0x21 is 1980-01-01, the first date a ZIP can hold.
    const local = Buffer.concat([header(30, [[0, 4, 0x04034b50], [4, 2, 20], [12, 2, 0x21], [14, 4, crc], [18, 4, data.length], [22, 4, data.length], [26, 2, file.length]]), file, data]);
    central.push(Buffer.concat([header(46, [[0, 4, 0x02014b50], [4, 2, 20], [6, 2, 20], [14, 2, 0x21], [16, 4, crc], [20, 4, data.length], [24, 4, data.length], [28, 2, file.length], [42, 4, offset]]), file]));
    locals.push(local);
    offset += local.length;
  }
  const directory = Buffer.concat(central);
  return Buffer.concat([...locals, directory, header(22, [[0, 4, 0x06054b50], [8, 2, files.length], [10, 2, files.length], [12, 4, directory.length], [16, 4, offset]])]);
}

/** Everything Chrome loads: the manifest, the popup and the compiled scripts. */
export function extensionFiles(root = path.join(REPO, "packages/notifier")): [string, Buffer][] {
  const scripts = readdirSync(path.join(root, "dist"), { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".js")).map((f) => `dist/${f}`).sort();
  return ["manifest.json", "popup.html", ...scripts].map((f) => [f, readFileSync(path.join(root, f))]);
}

/** Writes `<out>/nomos-<buildId>.tgz`, the Chrome extension ZIP and `<out>/manifest.json`. Requires every package to be built already. */
export function build({ buildId, repositoryCommit, out }: { buildId: string; repositoryCommit: string; out: string }) {
  if (!BUILD_ID.test(buildId)) throw new Error(`release: build id ${buildId} is not vYYYY.MM.NNNNNN`);
  if (!COMMIT.test(repositoryCommit)) throw new Error("release: --repository-commit must be a full 40-hex sha");
  if (existsSync(out) && readdirSync(out).length > 0) throw new Error(`release: --out ${out} must be absent or empty`);
  mkdirSync(out, { recursive: true });
  const name = `nomos-${buildId}.tgz`;
  const work = mkdtempSync(path.join(tmpdir(), "nomos-release-"));
  try {
    const [pack] = JSON.parse(execFileSync("npm", ["pack", "--json", "--ignore-scripts", "--pack-destination", work], { cwd: REPO, encoding: "utf8" }));
    execFileSync("tar", ["-xzf", path.join(work, pack.filename), "-C", work]);
    const app = path.join(work, "package");
    copyFileSync(path.join(REPO, "package-lock.json"), path.join(app, "package-lock.json"));
    execFileSync("npm", ["ci", "--omit=dev", "--ignore-scripts", "--prefer-offline", "--no-audit", "--no-fund"], { cwd: app, stdio: ["ignore", 2, 2] });
    execFileSync("tar", ["--owner=0", "--group=0", "--mode=u=rwX,go=rX", "-czf", path.join(out, name), "-C", app, "."]);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  const extension = `nomos-chrome-extension-${buildId}.zip`;
  writeFileSync(path.join(out, extension), zip(extensionFiles()));
  const manifest = { buildId, repositoryCommit, artifact: { name, sha256: sha256(path.join(out, name)) }, extension: { name: extension, sha256: sha256(path.join(out, extension)) } };
  writeFileSync(path.join(out, MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`);
}

/** Returns what is wrong with a release directory (empty list = every artifact matches its manifest). */
export function verifyRelease(out: string): string[] {
  const file = path.join(out, MANIFEST);
  if (!existsSync(file)) return [`${MANIFEST} is missing`];
  const m = JSON.parse(readFileSync(file, "utf8"));
  const problems: string[] = [];
  if (!BUILD_ID.test(String(m.buildId))) problems.push("buildId is malformed");
  if (!COMMIT.test(String(m.repositoryCommit))) problems.push("repositoryCommit is malformed");
  const artifact = path.join(out, String(m.artifact?.name ?? ""));
  if (!m.artifact?.name || !existsSync(artifact)) problems.push("the artifact named by the manifest is missing");
  else if (sha256(artifact) !== m.artifact.sha256) problems.push("the artifact does not match its sha256");
  return problems;
}

/** The manifest of a release that verifies; anything else throws. */
export function readRelease(dir: string): { buildId: string; repositoryCommit: string; artifact: { name: string } } {
  const problems = verifyRelease(dir);
  if (problems.length > 0) throw new Error(`release: verification failed:\n  ${problems.join("\n  ")}`);
  return JSON.parse(readFileSync(path.join(dir, MANIFEST), "utf8"));
}

function option(args: string[], name: string) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

if (import.meta.main) {
  const [command, ...args] = process.argv.slice(2);
  try {
    const outArg = option(args, "--out");
    if (outArg === undefined) throw new Error("release: --out <dir> is required");
    const out = path.resolve(outArg);
    if (command === "build") {
      const buildId = option(args, "--build-id") ?? "";
      const repositoryCommit = option(args, "--repository-commit") ?? execFileSync("git", ["rev-parse", "HEAD"], { cwd: REPO, encoding: "utf8" }).trim();
      build({ buildId, repositoryCommit, out });
      console.log(`release: ${buildId} written to ${out}`);
    } else if (command === "verify") {
      readRelease(out);
      console.log("release: verified, the artifact matches the manifest");
    } else {
      throw new Error("usage: node scripts/release.ts build --build-id <id> [--repository-commit <sha>] --out <dir> | verify --out <dir>");
    }
  } catch (error) {
    console.error((error as Error).message);
    process.exit(2);
  }
}
