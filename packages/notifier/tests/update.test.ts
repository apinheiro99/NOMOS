import assert from "node:assert/strict";
import { test } from "node:test";

import { zip } from "../../server/src/extension-zip.ts";
import { updateFrom } from "../src/chrome/selfupdate.ts";
import { createUpdater, unzip } from "../src/update.ts";

const served = (files: Record<string, string>) => new Uint8Array(zip(Object.entries(files).map(([n, v]) => [n, Buffer.from(v)])));
const b64 = (text: string) => Buffer.from(text).toString("base64");

/** An installed folder in memory and a server that can change, fail or cut the download. */
function installed(files: Record<string, string>) {
  const disk = new Map(Object.entries(files).map(([n, v]) => [n, b64(v)]));
  const server = { zip: served(files), down: false, full: false };
  const folder = {
    download: async () => { if (server.down) throw new Error("connection refused"); return server.zip; },
    read: async (path: string) => { const data = disk.get(path); if (data === undefined) throw new Error("ENOENT"); return data; },
    write: async (path: string, data: string) => { if (server.full && path.startsWith("b")) throw new Error("ENOSPC"); disk.set(path, data); },
    rename: async (from: string, to: string) => { disk.set(to, disk.get(from)!); disk.delete(from); },
  };
  return { disk, server, folder };
}

test("unzip reads what NOMOS zips, and refuses a cut download", () => {
  const whole = served({ "a.ts": "one", "dir/b.json": "{}" });
  assert.deepEqual(unzip(whole).map(([n, d]) => [n, Buffer.from(d).toString()]), [["a.ts", "one"], ["dir/b.json", "{}"]]);
  assert.throws(() => unzip(whole.subarray(0, whole.length - 5)));
});

test("an equal version changes nothing; a new one is written and announced once", async () => {
  const { disk, server, folder } = installed({ "a.ts": "one", "b.ts": "two" });
  const check = createUpdater(folder);
  assert.equal(await check(), false);
  server.zip = served({ "a.ts": "one", "b.ts": "TWO", "c.ts": "three" });
  assert.equal(await check(), true);
  assert.equal(disk.get("b.ts"), b64("TWO"));
  assert.equal(disk.get("c.ts"), b64("three"));
  assert.equal(await check(), false);
});

test("a second chat is told to reload although the first already wrote the folder", async () => {
  const { server, folder } = installed({ "a.ts": "one" });
  const first = createUpdater(folder), second = createUpdater(folder);
  await first();
  await second();
  server.zip = served({ "a.ts": "new" });
  assert.equal(await first(), true);
  assert.equal(await second(), true);
});

test("NOMOS down or a failed write leaves the running files as they were", async () => {
  const { disk, server, folder } = installed({ "a.ts": "one", "b.ts": "two" });
  const check = createUpdater(folder);
  server.zip = served({ "a.ts": "ONE", "b.ts": "TWO" });
  server.down = true;
  await assert.rejects(check());
  server.down = false;
  server.full = true;
  await assert.rejects(check());
  assert.equal(disk.get("a.ts"), b64("one"));
  assert.equal(disk.get("b.ts"), b64("two"));
  server.full = false;
  assert.equal(await check(), true);
  assert.equal(disk.get("b.ts"), b64("TWO"));
});

test("the extension folder changes only when every file was written", async () => {
  const disk = new Map([["manifest.json", "old"]]);
  let full = true;
  const folder = (prefix: string): unknown => ({
    getDirectoryHandle: async (name: string) => folder(`${prefix}${name}/`),
    getFileHandle: async (name: string, options?: { create?: boolean }) => {
      const path = prefix + name;
      if (!options?.create && !disk.has(path)) throw new Error("NotFoundError");
      return {
        getFile: async () => new Blob([disk.get(path)!]),
        createWritable: async () => {
          if (full && path === "dist/a.js") throw new Error("QuotaExceededError");
          let next = "";
          return { write: async (data: Uint8Array) => { next = Buffer.from(data).toString(); }, close: async () => { disk.set(path, next); } };
        },
      };
    },
  });
  const fetcher = (async () => new Response(served({ "manifest.json": "new", "dist/a.js": "code" }))) as typeof fetch;
  const run = () => updateFrom("https://nomos.test", folder("") as FileSystemDirectoryHandle, fetcher);
  await assert.rejects(run());
  assert.equal(disk.get("manifest.json"), "old");
  full = false;
  assert.equal(await run(), true);
  assert.deepEqual([...disk], [["manifest.json", "new"], ["dist/a.js", "code"]]);
  assert.equal(await run(), false);
});
