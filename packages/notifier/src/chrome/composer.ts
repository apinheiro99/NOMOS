/** The part of the ChatGPT page the wake-up touches. It lives apart so it can be tested without a browser. */
export type Page = {
  /** The text box where a message is typed, null when the page has none. */
  composer: () => { text: string; insert: (text: string) => void } | null;
  generating: () => boolean;
  send: () => boolean;
};

export type WakeResult = "sent" | "no-composer" | "busy" | "composer-not-empty" | "no-send-button";

/** Types the fixed wake-up text and sends it, only when the model is idle and the box is empty, so nothing of a person is ever overwritten. */
export function wake(page: Page, text: string): WakeResult {
  const composer = page.composer();
  if (!composer) return "no-composer";
  if (page.generating()) return "busy";
  if (composer.text.trim() !== "") return "composer-not-empty";
  composer.insert(text);
  return page.send() ? "sent" : "no-send-button";
}

/** The real ChatGPT page. Its selectors are the only thing that may need to change when the page does. */
export function chatgptPage(doc: Document): Page {
  const box = () => doc.querySelector<HTMLElement>("#prompt-textarea");
  return {
    composer: () => {
      const el = box();
      return el && { text: el.textContent ?? "", insert: (text) => { el.focus(); doc.execCommand("insertText", false, text); } };
    },
    generating: () => doc.querySelector('[data-testid="stop-button"]') !== null,
    send: () => {
      const button = doc.querySelector<HTMLButtonElement>('[data-testid="send-button"]');
      button?.click();
      return button !== null;
    },
  };
}
