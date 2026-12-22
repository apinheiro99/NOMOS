// The one build of the image: wraps the verified release, proves it runs read-only and reports its build and commit, pushes it to the registry
// and writes its digest for the deploy jobs.
//   node scripts/build-release-image.ts --release <dir> --image <repository:tag> --out <dotenv file>
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { buildImage } from "../deploy/prod/build-image.ts";
import { defaultDeps, waitForRelease } from "../deploy/prod/deploy.ts";
import { readRelease } from "./release.ts";

const { release, image, out } = parseArgs({ options: { release: { type: "string" }, image: { type: "string" }, out: { type: "string" } } }).values;
if (!release || !image || !out) throw new Error("usage: build-release-image.ts --release <dir> --image <repository:tag> --out <file>");
const { docker } = defaultDeps;
const { buildId, repositoryCommit } = readRelease(release);

buildImage(release, image, docker);
docker(["run", "-d", "--name", "nomos-image-check", "--read-only", "--cap-drop", "ALL", "--network", "none", image]);
try {
  await waitForRelease("nomos-image-check", { build: buildId, commit: repositoryCommit }, 15);
} finally {
  docker(["rm", "-f", "nomos-image-check"]);
}
docker(["push", image]);
const digest = docker(["image", "inspect", "--format", "{{index .RepoDigests 0}}", image]).trim();
if (!digest.includes("@sha256:")) throw new Error(`the registry gave no digest for ${image}`);
writeFileSync(out, `RELEASE_IMAGE=${digest}\n`);
console.log(`built once: ${digest} (${buildId}, ${repositoryCommit})`);
