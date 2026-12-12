// Proves the image of a release without touching any deployment: builds it, runs it read-only and without a database, waits until /readyz reports the
// exact build and commit, then removes both.
//   node scripts/image-check.ts --release <dir> --name <unique name>
import { parseArgs } from "node:util";
import { buildImage } from "../deploy/prod/build-image.ts";
import { defaultDeps, waitForRelease } from "../deploy/prod/deploy.ts";
import { readRelease } from "./release.ts";

const { release = "release", name = "nomos-image-check" } = parseArgs({ options: { release: { type: "string" }, name: { type: "string" } } }).values;
const { docker } = defaultDeps;
const quietly = (args: string[]) => { try { docker(args); } catch { /* it was never created */ } };

const { buildId, repositoryCommit } = readRelease(release);
try {
  buildImage(release, name, docker);
  docker(["run", "-d", "--name", name, "--read-only", "--cap-drop", "ALL", "--network", "none", name]);
  await waitForRelease(name, { build: buildId, commit: repositoryCommit }, 15);
  console.log(`image-check: the image runs and reports ${buildId} (${repositoryCommit})`);
} finally {
  quietly(["rm", "-f", name]);
  quietly(["image", "rm", name]);
}
