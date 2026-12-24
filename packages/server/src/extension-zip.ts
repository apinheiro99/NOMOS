import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { crc32 } from "node:zlib";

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

/** Everything Chrome loads: the manifest, the popup and the compiled scripts of the notifier package at `root`. */
export function extensionFiles(root: string): [string, Buffer][] {
  const scripts = readdirSync(path.join(root, "dist"), { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".js")).map((f) => `dist/${f}`).sort();
  return ["manifest.json", "popup.html", ...scripts].map((f) => [f, readFileSync(path.join(root, f))]);
}

/** The Claude Code plugin of /nomos, taken from the repository or release at `root`: a local marketplace once unpacked. */
export function claudePluginFiles(root: string): [string, Buffer][] {
  return [".claude-plugin/marketplace.json", ".claude-plugin/plugin.json", "hooks/hooks.json", "packages/client/mod/register.ts", "packages/notifier/src/dispatch.ts", "packages/notifier/src/inbox.ts", "packages/notifier/src/update.ts"]
    .map((f) => [f, readFileSync(path.join(root, f))]);
}
