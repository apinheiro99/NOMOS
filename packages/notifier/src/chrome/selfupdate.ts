import { createUpdater } from "../update.ts";

/** The extension keeps the folder Chrome loaded it from equal to what NOMOS serves. The person chooses that folder once. */

// A folder handle can only be kept in IndexedDB.
const store = async <T>(mode: IDBTransactionMode, run: (folders: IDBObjectStore) => IDBRequest) => {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open("nomos", 1);
    open.onupgradeneeded = () => void open.result.createObjectStore("folder");
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction("folder", mode);
    const request = run(transaction.objectStore("folder"));
    transaction.oncomplete = () => { db.close(); resolve(request.result as T); };
    transaction.onerror = () => { db.close(); reject(transaction.error); };
  });
};
export const savedFolder = () => store<FileSystemDirectoryHandle | undefined>("readonly", (folders) => folders.get("extension"));
export const saveFolder = (folder: FileSystemDirectoryHandle) => store("readwrite", (folders) => folders.put(folder, "extension"));

async function fileOf(root: FileSystemDirectoryHandle, path: string, create = false) {
  const parts = path.split("/");
  let folder = root;
  for (const part of parts.slice(0, -1)) folder = await folder.getDirectoryHandle(part, { create });
  return folder.getFileHandle(parts[parts.length - 1], { create });
}

export async function isExtensionFolder(root: FileSystemDirectoryHandle) {
  try {
    return JSON.parse(await (await (await fileOf(root, "manifest.json")).getFile()).text()).name === "NOMOS wake-up";
  } catch {
    return false;
  }
}

/** True when files changed and the extension has to reload. */
export function updateFrom(baseUrl: string, root: FileSystemDirectoryHandle, fetcher: typeof fetch = fetch) {
  // Chrome writes a file aside and swaps it in on close: "rename" is that close, after every file was written.
  const pending = new Map<string, FileSystemWritableFileStream>();
  return createUpdater({
    download: async () => {
      const response = await fetcher(new URL("/chrome-extension.zip", baseUrl));
      if (!response.ok) throw new Error(`download: ${response.status}`);
      return new Uint8Array(await response.arrayBuffer());
    },
    read: async (path) => {
      let text = "";
      for (const byte of new Uint8Array(await (await (await fileOf(root, path)).getFile()).arrayBuffer())) text += String.fromCharCode(byte);
      return btoa(text);
    },
    write: async (path, base64) => {
      const writable = await (await fileOf(root, path.replace(/\.new$/, ""), true)).createWritable();
      await writable.write(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)));
      pending.set(path, writable);
    },
    rename: async (from) => { await pending.get(from)!.close(); },
  })();
}
