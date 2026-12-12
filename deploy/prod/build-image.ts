// Wraps one verified release (scripts/release.ts) into the server image. Build id and commit come from the release manifest.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { readRelease } from "../../scripts/release.ts";

export type Docker = (args: string[]) => unknown;

export function buildImage(releaseDir: string, tag: string, docker: Docker = (args) => execFileSync("docker", args, { stdio: ["ignore", 2, 2] })) {
  const release = readRelease(releaseDir);
  const context = mkdtempSync(path.join(tmpdir(), "nomos-image-"));
  try {
    copyFileSync(path.join(import.meta.dirname, "Dockerfile"), path.join(context, "Dockerfile"));
    copyFileSync(path.join(releaseDir, release.artifact.name), path.join(context, "nomos.tgz"));
    docker(["build", "--build-arg", `NOMOS_BUILD=${release.buildId}`, "--build-arg", `NOMOS_BUILD_COMMIT=${release.repositoryCommit}`, "-t", tag, context]);
  } finally {
    rmSync(context, { recursive: true, force: true });
  }
}
