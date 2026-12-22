import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { extensionFiles, zip } from "../../scripts/release.ts";

const root = path.resolve(import.meta.dirname, "../../packages/notifier");

test("release: the extension ZIP holds everything Chrome loads", { skip: !existsSync(path.join(root, "dist/chrome/background.js")) && "the notifier is not built" }, () => {
  const dir = mkdtempSync(path.join(tmpdir(), "nomos-extension-"));
  writeFileSync(path.join(dir, "e.zip"), zip(extensionFiles()));
  execFileSync("unzip", ["-q", "e.zip", "-d", "x"], { cwd: dir });
  const read = (f: string) => readFileSync(path.join(dir, "x", f), "utf8");
  const manifest = JSON.parse(read("manifest.json"));
  const entries: string[] = [manifest.background.service_worker, manifest.action.default_popup, ...[...read("popup.html").matchAll(/src="([^"]+)"/g)].map((m) => m[1])];
  for (const entry of entries) {
    assert.ok(read(entry));
    if (!entry.endsWith(".js")) continue;
    // Every import of the script, and of what it imports, is inside too.
    const queue = [entry];
    for (const file of queue) for (const [, target] of read(file).matchAll(/from "(\.[^"]+)"/g)) queue.push(path.posix.join(path.posix.dirname(file), target));
  }
});
