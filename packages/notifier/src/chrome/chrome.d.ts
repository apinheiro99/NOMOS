// The little of the Chrome extension API that this extension uses.
declare const chrome: {
  runtime: { getURL(path: string): string; onMessage: { addListener(fn: (message: unknown, sender: unknown, reply: (answer: unknown) => void) => boolean | void): void }; sendMessage(message: unknown): Promise<unknown> };
  storage: { local: { get(keys: string[]): Promise<Record<string, unknown>>; set(items: Record<string, unknown>): Promise<void> } };
  tabs: {
    query(info: { active: boolean; currentWindow: boolean }): Promise<{ id?: number; windowId: number; url?: string }[]>;
    sendMessage(tabId: number, message: unknown): Promise<unknown>;
    onRemoved: { addListener(fn: (tabId: number) => void): void };
    onUpdated: { addListener(fn: (tabId: number, change: { url?: string }) => void): void };
  };
  alarms: { create(name: string, info: { periodInMinutes: number }): void; onAlarm: { addListener(fn: () => void): void } };
};
