import { useEffect, useRef } from "react";
import { EditorState, RangeSetBuilder } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, keymap, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { HighlightStyle, syntaxHighlighting, syntaxTree } from "@codemirror/language";
import { markdown } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import { tags } from "@lezer/highlight";

const MARKS = new Set(["HeaderMark", "EmphasisMark", "CodeMark", "StrikethroughMark"]);
/** Hides the Markdown marks of every line the cursor or the selection is not on. */
const hidden = (view: EditorView): DecorationSet => {
  const out = new RangeSetBuilder<Decoration>();
  const { doc, selection } = view.state;
  const active = (at: number) => view.hasFocus && selection.ranges.some((r) => doc.lineAt(at).number >= doc.lineAt(r.from).number && doc.lineAt(at).number <= doc.lineAt(r.to).number);
  for (const { from, to } of view.visibleRanges) syntaxTree(view.state).iterate({ from, to, enter: (n) => {
    if (MARKS.has(n.name) && !active(n.from)) out.add(n.from, n.name === "HeaderMark" ? Math.min(n.to + 1, doc.lineAt(n.from).to) : n.to, Decoration.replace({}));
  } });
  return out.finish();
};
const livePreview = ViewPlugin.fromClass(class {
  decorations: DecorationSet;
  constructor(view: EditorView) { this.decorations = hidden(view); }
  // The parser works in the background: its progress redraws too.
  update(u: ViewUpdate) { if (u.docChanged || u.selectionSet || u.focusChanged || u.viewportChanged || syntaxTree(u.startState) !== syntaxTree(u.state)) this.decorations = hidden(u.view); }
}, { decorations: (p) => p.decorations });

const style = HighlightStyle.define([
  { tag: tags.heading1, fontSize: "1.4em", fontWeight: "700" }, { tag: tags.heading2, fontSize: "1.2em", fontWeight: "700" }, { tag: tags.heading, fontWeight: "700" },
  { tag: tags.strong, fontWeight: "700", color: "var(--c-text)" }, { tag: tags.emphasis, fontStyle: "italic" }, { tag: tags.strikethrough, textDecoration: "line-through" },
  { tag: tags.monospace, fontFamily: "ui-monospace, monospace" }, { tag: tags.link, textDecoration: "underline" },
]);

export function LiveMarkdown({ value, onChange, readOnly = false }: { value: string; onChange: (value: string) => void; readOnly?: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const changed = useRef(onChange);
  useEffect(() => { changed.current = onChange; });
  useEffect(() => {
    const view = new EditorView({
      parent: host.current!,
      state: EditorState.create({ doc: value, extensions: [
        EditorView.cspNonce.of(document.querySelector<HTMLMetaElement>('meta[name="csp-nonce"]')?.content ?? ""),
        history(), keymap.of([...defaultKeymap, ...historyKeymap]), markdown({ extensions: GFM }), syntaxHighlighting(style), livePreview, EditorView.lineWrapping,
        EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly),
        EditorView.contentAttributes.of({ "aria-label": "Text", tabindex: "0", ...(readOnly && { "aria-readonly": "true" }) }), EditorView.theme({}, { dark: true }),
        EditorView.updateListener.of((u) => { if (u.docChanged) changed.current(u.state.doc.toString()); }),
      ] }),
    });
    return () => view.destroy();
    // The page remounts it (by key) for another version; discarding changes does the same.
  }, []);
  return <div className="live" ref={host} />;
}
