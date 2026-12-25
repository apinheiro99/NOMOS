// The little of the Chrome extension API that this extension uses.
declare const chrome: {
  runtime: { onMessage: { addListener(fn: (message: unknown, sender: unknown, reply: (answer: unknown) => void) => boolean | void): void }; sendMessage(message: unknown): Promise<unknown>; reload(): void; getURL(path: string): string };
  storage: { local: { get(keys: string[]): Promise<Record<string, unknown>>; set(items: Record<string, unknown>): Promise<void>; setAccessLevel(options: { accessLevel: "TRUSTED_CONTEXTS" }): Promise<void>; onChanged: { addListener(listener: (changes: Record<string, unknown>) => void): void } } };
  permissions: { request(permissions: { origins: string[] }): Promise<boolean>; contains(permissions: { origins: string[] }): Promise<boolean>; onAdded: { addListener(fn: () => void): void } };
  action: { setIcon(details: { imageData: Record<string, ImageData> }): Promise<void> };
  scripting: { executeScript<A extends unknown[], R>(injection: { target: { tabId: number }; func: (...args: A) => R; args: A }): Promise<{ result?: Awaited<R> }[]> };
  windows: { create(info: { url: string; type: "popup"; width: number; height: number }): Promise<unknown> };
  tabs: {
    query(info: { active?: boolean; currentWindow?: boolean; url?: string }): Promise<{ id?: number; windowId: number; url?: string; title?: string }[]>;
    get(tabId: number): Promise<{ id?: number; windowId: number; url?: string; title?: string; discarded?: boolean }>;
    update(tabId: number, properties: { autoDiscardable: boolean }): Promise<unknown>;
    reload(tabId: number): Promise<void>;
    onRemoved: { addListener(fn: (tabId: number) => void): void };
    onReplaced: { addListener(fn: (addedTabId: number, removedTabId: number) => void): void };
    onUpdated: { addListener(fn: (tabId: number, change: { url?: string }) => void): void };
  };
  alarms: { get(name: string): Promise<unknown>; create(name: string, info: { periodInMinutes: number }): void; onAlarm: { addListener(fn: (alarm: { name: string }) => void): void } };
};

// File System Access, which the DOM types do not carry whole.
declare function showDirectoryPicker(options: { mode: "readwrite" }): Promise<FileSystemDirectoryHandle>;
interface FileSystemHandle { queryPermission(descriptor: { mode: "readwrite" }): Promise<PermissionState> }
