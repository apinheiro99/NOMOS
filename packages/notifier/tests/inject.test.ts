/* eslint-disable @typescript-eslint/no-explicit-any */
// Regressions ported from the legacy notifier: sendTrigger against a small fake DOM that reproduces what went wrong in real pages.
import assert from "node:assert/strict";
import test from "node:test";
import { sendTrigger } from "../dist/chrome/inject.js";

const global = globalThis as any;

function setup(o: any = {}) {
  const opts = { doublesParagraphs: true, buttonWorks: true, buttonInForm: true, noButton: false, enterWorks: false, mangle: '', needsCaret: false,
    execAlwaysFalse: false, pasteWorks: false, pasteAvailable: true, preset: '', busy: false, hiddenFirst: false, ...o };
  const users: any[] = [];
  let caretInside = false;
  const composer: any = {
    tagName: 'DIV', id: 'prompt-textarea', innerText: opts.preset, isContentEditable: true, isConnected: true,
    focus() {}, getClientRects: () => [{}], closest: () => (opts.buttonInForm ? form : otherForm), parentElement: null,
    dispatchEvent(e: any) {
      if (e.type === 'paste' && opts.pasteWorks) composer.innerText = e.clipboardData.getData('text/plain');
      if (e.type === 'keydown' && e.key === 'Enter' && opts.enterWorks) { composer.innerText = ''; users.push({}); }
    },
  };
  const hiddenFallback = { tagName: 'TEXTAREA', id: '', isConnected: true, getClientRects: () => [], innerText: '' };
  const button = {
    disabled: false, getClientRects: () => [{}], isConnected: true, getAttribute: (a: string) => (a === 'data-testid' ? 'send-button' : 'Send prompt'),
    click() { if (opts.buttonWorks) { composer.innerText = ''; users.push({}); } },
  };
  const form = { querySelectorAll: (sel: string) => (sel.includes('send-button') ? (opts.noButton ? [] : [button]) : [button]) };
  const otherForm = { querySelectorAll: (sel: string) => (sel.includes('send-button') ? [] : []) };
  global.location = { pathname: '/' };
  global.window = { getSelection: () => ({ removeAllRanges() { caretInside = false; }, addRange() { caretInside = true; } }) };
  global.KeyboardEvent = class { type: string; constructor(type: string, init?: object) { this.type = type; Object.assign(this, init); } };
  global.Event = class { type: string; constructor(type: string) { this.type = type; } };
  global.DataTransfer = class { d: any = {}; setData(k: string, v: string) { this.d[k] = v; } getData(k: string) { return this.d[k]; } };
  if (opts.pasteAvailable) global.ClipboardEvent = class { type: string; constructor(type: string, init?: object) { this.type = type; Object.assign(this, init); } };
  else delete global.ClipboardEvent;
  global.document = {
    title: 'ChatGPT', visibilityState: 'hidden', hasFocus: () => false, activeElement: { tagName: 'BODY', id: '' },
    createRange: () => ({ selectNodeContents() {}, collapse() {} }),
    querySelector: (sel: string) => (sel.includes('stop-button') ? (opts.busy ? {} : null) : null),
    querySelectorAll(sel: string) {
      if (sel === '#prompt-textarea') return opts.hiddenFirst ? [hiddenFallback] : [composer];
      if (sel.startsWith('div.ProseMirror')) return opts.hiddenFirst ? [composer] : [];
      if (sel.includes('data-message-author-role')) return users;
      if (sel.includes('send-button')) return opts.noButton || !opts.buttonInForm ? (opts.noButton ? [] : [button]) : [button];
      if (sel === 'button') return [button];
      return [];
    },
    execCommand(cmd: string, _ui: boolean, text: string) {
      if (cmd === 'insertText') {
        if (opts.execAlwaysFalse || (opts.needsCaret && !caretInside)) return false;
        composer.innerText = (opts.doublesParagraphs ? text.split('\n').join('\n\n') : text) + opts.mangle;
        return true;
      }
      if (cmd === 'selectAll') return true;
      if (cmd === 'delete') { composer.innerText = ''; return true; }
      return false;
    },
  };
  return { composer, users };
}
const diagHasNoText = (r: any, text: string) => assert.ok(!JSON.stringify(r.diag || {}).includes(text), 'diag must never carry message text');

test('single-line text is typed and sent with the button', async () => {
  const { composer, users } = setup();
  const r = await sendTrigger('Leia o Bridge MCP.');
  assert.equal(r.success, true); assert.equal(r.used, 'button'); assert.equal(r.how, 'exec');
  assert.equal(composer.innerText, ''); assert.equal(users.length, 1);
});

test('REGRESSION: multi-line text (editor adds a blank line between paragraphs) is still sent', async () => {
  const { composer, users } = setup({ doublesParagraphs: true });
  assert.equal((await sendTrigger('Primeira linha.\nSegunda linha.')).success, true);
  assert.equal(composer.innerText, ''); assert.equal(users.length, 1);
});

test('BACKGROUND TAB: no caret inside the editor -> the caret is placed explicitly and insertText works', async () => {
  const { users } = setup({ needsCaret: true });
  const r = await sendTrigger('hello there');
  assert.equal(r.success, true); assert.equal(r.how, 'exec'); assert.equal(users.length, 1);
});

test('editor refuses insertText: falls back to a synthetic paste', async () => {
  const { users } = setup({ execAlwaysFalse: true, pasteWorks: true });
  const r = await sendTrigger('hello there');
  assert.equal(r.success, true); assert.match(r.how, /\+paste$/); assert.equal(users.length, 1);
});

test('nothing can insert the text: clean failure with diagnostics, composer left empty', async () => {
  const { composer, users } = setup({ execAlwaysFalse: true, pasteAvailable: false });
  const r = await sendTrigger('secret trigger body');
  assert.equal(r.success, false); assert.match(r.reason, /^insert_failed how=/);
  assert.equal(r.diag.vis, 'hidden'); assert.equal(r.diag.focus, false); assert.equal(r.diag.composer.tag, 'DIV'); assert.equal(r.diag.composer.ce, true);
  assert.equal(composer.innerText, ''); assert.equal(users.length, 0); diagHasNoText(r, 'secret trigger body');
});

test('text mangled by the editor is not sent and is removed', async () => {
  const { composer, users } = setup({ mangle: ' JUNK' });
  const r = await sendTrigger('hello there');
  assert.equal(r.success, false); assert.match(r.reason, /^text_not_accepted/);
  assert.equal(composer.innerText, ''); assert.equal(users.length, 0);
});

test('the send button outside the composer <form> is still found (page-wide fallback)', async () => {
  const { users } = setup({ buttonInForm: false });
  const r = await sendTrigger('hello');
  assert.equal(r.success, true); assert.equal(r.used, 'button'); assert.equal(users.length, 1);
});

test('no send button at all: Enter is tried and confirmed', async () => {
  const { users } = setup({ noButton: true, enterWorks: true });
  const r = await sendTrigger('hello');
  assert.equal(r.success, true); assert.equal(r.used, 'enter'); assert.equal(users.length, 1);
});

test('a button whose click does nothing: Enter is tried once more', async () => {
  const { users } = setup({ buttonWorks: false, enterWorks: true });
  const r = await sendTrigger('hello');
  assert.equal(r.success, true); assert.equal(r.used, 'button+enter'); assert.equal(users.length, 1);
});

test('neither button nor Enter works: not confirmed, text removed, diag lists the buttons', async () => {
  const { composer, users } = setup({ buttonWorks: false, enterWorks: false });
  const r = await sendTrigger('some trigger text');
  assert.equal(r.success, false); assert.match(r.reason, /^send_not_confirmed how=exec used=button\+enter/);
  assert.equal(composer.innerText, ''); assert.equal(users.length, 0);
  assert.ok(r.diag.buttons.some((b) => b.startsWith('send-button|')), 'the buttons of the form are reported'); diagHasNoText(r, 'some trigger text');
});

test('a hidden fallback textarea never wins over the visible editor', async () => {
  const { users } = setup({ hiddenFirst: true });
  assert.equal((await sendTrigger('hello')).success, true); assert.equal(users.length, 1);
});

test('human text already in the composer is never touched', async () => {
  const { composer } = setup({ preset: 'half written by me' });
  const r = await sendTrigger('hello');
  assert.equal(r.reason, 'composer_not_empty'); assert.equal(composer.innerText, 'half written by me');
});

test('GPT generating: waits', async () => {
  setup({ busy: true });
  assert.equal((await sendTrigger('hello')).reason, 'gpt_busy');
});
