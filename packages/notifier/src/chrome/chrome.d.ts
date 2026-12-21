// The little of the Chrome extension API that this extension uses.
declare const chrome: {
  runtime: { onMessage: { addListener(fn: (message: unknown, sender: unknown, reply: (answer: unknown) => void) => boolean | void): void }; sendMessage(message: unknown): Promise<unknown> };
  storage: { local: { get(keys: string[]): Promise<Record<string, unknown>>; set(items: Record<string, unknown>): Promise<void>; setAccessLevel(options: { accessLevel: "TRUSTED_CONTEXTS" }): Promise<void> } };
  permissions: { request(permissions: { origins: string[] }): Promise<boolean> };
  scripting: { executeScript<A extends unknown[], R>(injection: { target: { tabId: number }; func: (...args: A) => R; args: A }): Promise<{ result?: Awaited<R> }[]> };
  tabs: {
    query(info: { active: boolean; currentWindow: boolean }): Promise<{ id?: number; windowId: number; url?: string }[]>;
    get(tabId: number): Promise<{ id?: number; windowId: number; url?: string }>;
    onRemoved: { addListener(fn: (tabId: number) => void): void };
    onUpdated: { addListener(fn: (tabId: number, change: { url?: string }) => void): void };
  };
  alarms: { get(name: string): Promise<unknown>; create(name: string, info: { periodInMinutes: number }): void; onAlarm: { addListener(fn: () => void): void } };
};
