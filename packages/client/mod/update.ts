// The mod keeps the folder it was installed from equal to what NOMOS serves. Pure: the engine's HTTP and files are passed in.

export type InstallFolder = {
  /** The ZIP of /claude-plugin.zip, as bytes. */
  download: () => Promise<Uint8Array>;
  /** A file of the folder as base64; rejects when it is missing. */
  read: (path: string) => Promise<string>;
  write: (path: string, base64: string) => Promise<void>;
  rename: (from: string, to: string) => Promise<void>;
};

const base64 = (bytes: Uint8Array) => {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
};

/** The files of a ZIP stored without compression, which is what NOMOS writes. Anything cut short or compressed is refused whole. */
export function unzip(zip: Uint8Array): [name: string, data: Uint8Array][] {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const end = zip.length - 22;
  if (end < 0 || view.getUint32(end, true) !== 0x06054b50) throw new Error("not a whole ZIP");
  const files: [string, Uint8Array][] = [];
  let at = 0;
  for (let left = view.getUint16(end + 10, true); left > 0; left--) {
    if (view.getUint32(at, true) !== 0x04034b50 || view.getUint16(at + 8, true) !== 0) throw new Error("not a stored ZIP");
    const size = view.getUint32(at + 18, true), start = at + 30 + view.getUint16(at + 26, true) + view.getUint16(at + 28, true);
    const name = String.fromCharCode(...zip.subarray(at + 30, at + 30 + view.getUint16(at + 26, true)));
    if (name.startsWith("/") || name.split("/").includes("..") || start + size > end) throw new Error("bad ZIP entry");
    files.push([name, zip.subarray(start, start + size)]);
    at = start + size;
  }
  return files;
}

/**
 * One check, one at a time. True when this chat should reload: the folder now holds something other than what it loaded.
 * Every changed file is written beside its place first and only then moved in, so a failure leaves the running copy whole.
 */
export function createUpdater(folder: InstallFolder) {
  let seen: string | undefined;
  let running: Promise<boolean> | undefined;

  async function check() {
    const zip = await folder.download();
    const version = base64(zip);
    if (version === seen) return false;
    const changed: [string, string][] = [];
    for (const [name, data] of unzip(zip)) {
      const wanted = base64(data);
      if ((await folder.read(name).catch(() => undefined)) !== wanted) changed.push([name, wanted]);
    }
    for (const [name, data] of changed) await folder.write(`${name}.new`, data);
    for (const [name] of changed) await folder.rename(`${name}.new`, name);
    // Another chat may have written the folder already: this one still runs the old code.
    const reload = changed.length > 0 || seen !== undefined;
    seen = version;
    return reload;
  }

  return () => (running ??= check().finally(() => { running = undefined; }));
}
