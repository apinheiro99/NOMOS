/* eslint-disable @typescript-eslint/no-explicit-any -- the ChatGPT page is read by shape, so it can be faked in tests */
export type SendResult = { success: boolean; reason?: string; how?: string; used?: string; diag?: Record<string, unknown> };

// Injected into the selected ChatGPT tab via chrome.scripting.executeScript({func: sendTrigger}).
// Ported from the legacy notifier. Must be self-contained (no imports, no outer names). Never reads assistant replies. Fails closed: returns {success:false, reason, diag}.
// `diag` holds only page facts (tags, ids, lengths, visibility), never the text of any message.
export async function sendTrigger(text: string): Promise<SendResult> {
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const visible = (el: any): boolean => !!el && el.isConnected !== false && (typeof el.getClientRects !== 'function' || el.getClientRects().length > 0);
  const norm = (t: string) => t.replace(/\s+/g, ' ').trim();

  // The composer: the visible element of the first selector that has one (a hidden fallback <textarea> must not win).
  const SELECTORS = ['#prompt-textarea', 'div.ProseMirror[contenteditable="true"]', '[contenteditable="true"][role="textbox"]', 'textarea[name="prompt-textarea"]'];
  // The page can hold several visible editors (edit-message box, floating chat), so among the visible ones of the first
  // selector that has any, prefer the one sitting next to the composer buttons (send/voice/dictate), else the last in the DOM.
  const COMPOSER_BTN = /send|enviar|dictate|voice|ditar|voz/i;
  const hasComposerButtons = (el: any) => {
    let a = el.parentElement;
    for (let i = 0; i < 8 && a; i++, a = a.parentElement) {
      if (typeof a.querySelectorAll === 'function' && [...a.querySelectorAll('button')].some((b: any) => COMPOSER_BTN.test(b.getAttribute('aria-label') || ''))) return true;
    }
    return false;
  };
  let composer: any = null;
  for (const sel of SELECTORS) {
    const found: any[] = [...document.querySelectorAll(sel)].filter(visible);
    composer = found.find(hasComposerButtons) || found[found.length - 1] || null;
    if (composer) break;
  }

  const SEND_SEL = "[data-testid='send-button'], #composer-submit-button, button[aria-label*='Send' i], button[aria-label*='Enviar' i], button[type='submit']";
  const usable = (b: any) => !b.disabled && visible(b);
  const sendButtonsIn = (root: any): any[] => [...root.querySelectorAll(SEND_SEL)].filter(usable);
  // Send button: inside the composer's form, else in the nearest ancestor that has one, else anywhere on the page.
  const findSend = (): any => {
    const form = composer && composer.closest ? composer.closest('form') : null;
    if (form) { const b = sendButtonsIn(form)[0]; if (b) return b; }
    let el = composer && composer.parentElement;
    for (let i = 0; i < 8 && el; i++, el = el.parentElement) { const b = sendButtonsIn(el)[0]; if (b) return b; }
    return sendButtonsIn(document)[0] || null;
  };

  const read = () => (composer ? (composer.innerText || composer.value || '') : '').trim();
  const userCount = () => document.querySelectorAll("[data-message-author-role='user']").length;
  const diag = (): Record<string, unknown> => {
    const root = (composer && composer.closest && composer.closest('form')) || document;
    const ae: any = document.activeElement;
    return {
      path: typeof location !== 'undefined' ? location.pathname : null,
      vis: document.visibilityState || null, focus: document.hasFocus ? document.hasFocus() : null,
      composer: composer ? { tag: composer.tagName, id: composer.id || '', cls: String(composer.className || '').slice(0, 40), ce: composer.isContentEditable ?? null, vis: visible(composer), len: read().length } : null,
      active: ae ? `${ae.tagName}#${ae.id || ''}` : null, form: !!(composer && composer.closest && composer.closest('form')),
      buttons: ([...root.querySelectorAll('button')] as any[]).slice(-8).map((b) => `${b.getAttribute('data-testid') || ''}|${(b.getAttribute('aria-label') || '').slice(0, 24)}|${b.disabled ? 'dis' : 'en'}|${visible(b) ? 'vis' : 'hid'}`),
    };
  };
  const fail = (reason: string) => ({ success: false, reason, diag: diag() });

  if (!composer) {
    const seen = [...document.querySelectorAll('textarea, [contenteditable="true"]')].slice(0, 6)
      .map((e: any) => `${e.tagName.toLowerCase()}#${e.id}.${String(e.className).slice(0, 30)}|${visible(e) ? 'vis' : 'hid'}`);
    return { success: false, reason: 'composer_not_found', diag: { path: location.pathname, title: document.title.slice(0, 30), candidates: seen } };
  }
  if (document.querySelector("button[data-testid='stop-button'], button[aria-label='Stop answering']")) return fail('gpt_busy');
  if (read() !== '') return fail('composer_not_empty');

  const clearComposer = () => {
    composer.focus();
    document.execCommand('selectAll', false);
    document.execCommand('delete', false);
  };
  // In a background tab focus() may not put a caret inside the editor, and execCommand('insertText') then returns false.
  // Put the selection there explicitly (Selection API works without window focus).
  const placeCaret = () => {
    composer.focus();
    try {
      const sel = window.getSelection()!, range = document.createRange();
      range.selectNodeContents(composer); range.collapse(false);
      sel.removeAllRanges(); sel.addRange(range);
    } catch { /* no Selection API (or not a contenteditable) */ }
  };
  const pasteText = () => {
    try {
      const dt = new DataTransfer(); dt.setData('text/plain', text);
      composer.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
      return true;
    } catch { return false; }
  };
  const accepted = () => norm(read()) === norm(text);

  const before = userCount();
  let how: string;
  let sawContent = false; // did the editor ever hold something (even wrong)? tells insert_failed from text_not_accepted
  if (composer.tagName === 'TEXTAREA') {
    composer.focus();
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
    setter.call(composer, text);
    composer.dispatchEvent(new Event('input', { bubbles: true }));
    how = 'textarea';
  } else {
    placeCaret();
    how = document.execCommand('insertText', false, text) ? 'exec' : 'exec_false';
  }
  await sleep(300);
  if (!accepted() && composer.tagName !== 'TEXTAREA') { // retry: caret again, then a synthetic paste
    if (read() !== '') { sawContent = true; clearComposer(); }
    placeCaret();
    if (document.execCommand('insertText', false, text)) how += '+exec2';
    await sleep(300);
    if (!accepted()) {
      if (read() !== '') { sawContent = true; clearComposer(); }
      placeCaret();
      how += pasteText() ? '+paste' : '+paste_unavailable';
      await sleep(400);
    }
  }
  if (!accepted()) {
    const reason = sawContent || read() !== '' ? 'text_not_accepted' : 'insert_failed';
    const r = fail(`${reason} how=${how}`);
    if (read() !== '') clearComposer(); // never leave a half-inserted text behind
    return r;
  }

  let send: any = null;
  for (let i = 0; i < 34 && !send; i++) {
    send = findSend();
    if (!send) await sleep(150);
  }
  const enter = () => {
    for (const type of ['keydown', 'keypress', 'keyup'])
      composer.dispatchEvent(new KeyboardEvent(type, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
  };
  const confirmed = async (rounds: number) => {
    for (let i = 0; i < rounds; i++) {
      await sleep(250);
      // Composer cleared is the primary signal; the user-message count is only a bonus (its selector may change).
      if (read() === '' && (userCount() > before || i >= 4)) return true;
    }
    return false;
  };

  let used: string;
  if (send) { send.click(); used = 'button'; } else { enter(); used = 'enter'; }
  let ok = await confirmed(20);
  if (!ok && used === 'button' && accepted()) { enter(); used = 'button+enter'; ok = await confirmed(12); } // the click did nothing: try Enter once
  if (ok) return { success: true, how, used };

  // Failed: do not leave our text in the composer (it would block the next cycle as "human typing").
  const r = fail(`send_not_confirmed how=${how} used=${used}`);
  if (accepted()) clearComposer();
  return r;
}

