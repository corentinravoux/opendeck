// In-place text editing: the rendered block content becomes contenteditable, so what you type
// has the deck's exact styling. Inline maths shows as raw TeX while editing (as in slides.com)
// and is typeset again on leaving. A block left unchanged keeps its HTML byte for byte.
import { useEffect, useRef, useState } from "preact/hooks";
import { findBlock } from "../model/ops";
import { Icon, type IconName } from "../app/icons";
import { FONTS } from "./fonts";
import { Palette } from "./Palette";
import type { Editor } from "./store";
import { applyPaste, copyHtml, linesFromHtml, linesFromText, pasteInto } from "./paste";
import { insertMedia, mediaFiles } from "./media";

/** Tidy what the browser's editing commands produce, closer to the decks' own markup. */
export function normaliseEditedHtml(html: string): string {
  const tpl = document.createElement("template");
  tpl.innerHTML = html;
  const swap = (from: string, to: string) => {
    for (const el of [...tpl.content.querySelectorAll(from)]) {
      const n = document.createElement(to);
      for (const a of el.attributes) n.setAttribute(a.name, a.value);
      n.append(...el.childNodes);
      el.replaceWith(n);
    }
  };
  swap("b", "strong");
  swap("i", "em");
  // <font size="7"> is the marker left by setSize(); anything else from <font> becomes a span
  for (const f of [...tpl.content.querySelectorAll("font")]) {
    const span = document.createElement("span");
    if (f.getAttribute("color")) span.style.color = f.getAttribute("color")!;
    if (f.getAttribute("face") && f.getAttribute("face") !== "od-font-marker") span.style.fontFamily = f.getAttribute("face")!;
    span.append(...f.childNodes);
    f.replaceWith(span);
  }
  // spans left without any styling (e.g. a size reset to the block's own) carry nothing
  for (const span of [...tpl.content.querySelectorAll("span")].reverse()) {
    if (!span.attributes.length || (span.attributes.length === 1 && !span.getAttribute("style")?.trim())) span.replaceWith(...span.childNodes);
  }
  // a block must hold at least one paragraph
  if (!tpl.content.firstElementChild && tpl.content.textContent?.trim()) {
    const p = document.createElement("p");
    p.append(...tpl.content.childNodes);
    tpl.content.append(p);
  }
  return tpl.innerHTML;
}

const exec = (cmd: string, value?: string) => document.execCommand(cmd, false, value);

/** The block content being edited (only one at a time). */
const liveRoot = () => document.querySelector<HTMLElement>(".od-canvas-slide .sl-block-content[contenteditable=true]");

/** Last text range inside the edited block: a <select> or colour field of the toolbar takes the
 *  focus, so the range is put back before a command runs. */
let lastRange: Range | null = null;
document.addEventListener("selectionchange", () => {
  const root = liveRoot(), sel = window.getSelection();
  if (root && sel?.rangeCount && root.contains(sel.getRangeAt(0).commonAncestorContainer)) lastRange = sel.getRangeAt(0).cloneRange();
});

/** Focus the edited block with its last range; with only a caret there, select the whole block,
 *  so that size, font and colour apply to it (a caret alone would leave nothing styled). */
function target(): HTMLElement | null {
  const root = liveRoot();
  const sel = window.getSelection();
  if (!root || !sel) return null;
  const range = lastRange && root.contains(lastRange.commonAncestorContainer) ? lastRange.cloneRange() : document.createRange();
  if (range.collapsed) range.selectNodeContents(root);
  root.focus();
  sel.removeAllRanges();
  sel.addRange(range);
  return root;
}

/** Swap the <font> markers left by an editing command for spans, styled once in place, and keep
 *  the text selected. */
function replaceMarkers(root: HTMLElement, selector: string, style: (span: HTMLElement) => void) {
  const sel = window.getSelection();
  const spans: HTMLElement[] = [];
  for (const f of [...root.querySelectorAll(selector)]) {
    const span = document.createElement("span");
    span.append(...f.childNodes);
    f.replaceWith(span);
    style(span);
    spans.push(span);
  }
  if (spans.length && sel) {
    const range = document.createRange();
    range.setStartBefore(spans[0]);
    range.setEndAfter(spans[spans.length - 1]);
    sel.removeAllRanges();
    sel.addRange(range);
  }
}

/** Drop a style property from everything inside `span`, so that the span's own value rules. */
function clearInside(span: HTMLElement, prop: string) {
  for (const el of [...span.querySelectorAll<HTMLElement>("[style]")]) {
    el.style.removeProperty(prop);
    if (!el.getAttribute("style")?.trim()) el.removeAttribute("style");
  }
}

/** Size of the text a range starts on, relative to the block's own text size (1 = the
 *  block's size), as the decks' em. A range starting between elements looks at the first text
 *  after its start. */
export function sizeAt(range: Range | null): number | null {
  const root = liveRoot();
  let node: Node | null = range?.startContainer ?? null;
  if (node instanceof Element && node.childNodes[range!.startOffset]) {
    node = node.childNodes[range!.startOffset];
    const first = document.createTreeWalker(node, NodeFilter.SHOW_TEXT).nextNode();
    if (first) node = first;
  }
  const el = node instanceof Element ? node : node?.parentElement;
  if (!root || !el || !root.contains(el)) return null;
  return parseFloat(getComputedStyle(el).fontSize) / parseFloat(getComputedStyle(root).fontSize);
}

const em = (n: number) => `${Math.round(n * 100) / 100}em`;

/** Give the selection a size relative to the block (`factor` × the block's size). Sizes set
 *  inside it before are replaced, not multiplied, and the span's em is computed against its
 *  parent, so the result is the size asked for wherever the text sits. */
function setSize(factor: number) {
  const root = target();
  if (!root) return;
  exec("styleWithCSS", "false");
  exec("fontSize", "7");
  const base = parseFloat(getComputedStyle(root).fontSize);
  replaceMarkers(root, 'font[size="7"]', (span) => {
    clearInside(span, "font-size");
    const parent = parseFloat(getComputedStyle(span.parentElement!).fontSize);
    const ratio = (factor * base) / parent;
    if (Math.abs(ratio - 1) > 0.005) span.style.fontSize = em(ratio);
  });
}

const SIZES = [0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.2, 1.4, 1.6, 2, 2.5, 3];

/** One size step up or down from the size at the caret (Ctrl+> / Ctrl+<, A+ / A−). */
export function stepSize(dir: 1 | -1) {
  const cur = sizeAt(lastRange) ?? 1;
  const next = dir > 0 ? SIZES.find((v) => v > cur + 0.01) : [...SIZES].reverse().find((v) => v < cur - 0.01);
  if (next !== undefined) setSize(next);
}

/** Apply a font family to the selection as <span style="font-family: …">. */
function setFont(css: string) {
  const root = target();
  if (!root) return;
  exec("styleWithCSS", "false");
  exec("fontName", "od-font-marker");
  replaceMarkers(root, 'font[face="od-font-marker"]', (span) => {
    clearInside(span, "font-family");
    span.style.fontFamily = css;
  });
}

/** A paragraph-like element: anything not laid out inline (p, li, h2, pre, td, div…). */
const isBlock = (el: Element) => !getComputedStyle(el).display.startsWith("inline");

/** Line spacing (line-height relative to the text size) of the paragraph a range starts in. */
export function spacingAt(range: Range | null): number | null {
  const root = liveRoot();
  let node: Node | null = range?.startContainer ?? null;
  if (node instanceof Element && node.childNodes[range!.startOffset]) {
    node = node.childNodes[range!.startOffset];
    const first = document.createTreeWalker(node, NodeFilter.SHOW_TEXT).nextNode();
    if (first) node = first;
  }
  let el = node instanceof Element ? node : node?.parentElement ?? null;
  while (el && el !== root && !isBlock(el)) el = el.parentElement;
  if (!root || !el || !root.contains(el)) return null;
  const cs = getComputedStyle(el);
  const lh = parseFloat(cs.lineHeight);
  return Number.isFinite(lh) ? lh / parseFloat(cs.fontSize) : null;
}

/** Give the paragraphs touched by the selection (the whole block with only a caret) a line
 *  spacing, as an inline line-height. Text lying directly in the block, outside any paragraph,
 *  is first wrapped in a <div> to carry it. */
function setSpacing(value: number) {
  const root = target();
  const sel = window.getSelection();
  if (!root || !sel?.rangeCount) return;
  const range = sel.getRangeAt(0);
  let run: Node[] = [];
  const wrap = () => {
    if (run.some((n) => n.textContent?.trim())) {
      const div = document.createElement("div");
      run[0].parentNode!.insertBefore(div, run[0]);
      div.append(...run);
    }
    run = [];
  };
  for (const n of [...root.childNodes]) {
    if (n instanceof Element && isBlock(n)) wrap();
    else run.push(n);
  }
  wrap();
  for (const el of root.querySelectorAll<HTMLElement>("*")) {
    if (isBlock(el) && range.intersectsNode(el)) el.style.lineHeight = String(value);
  }
}

const SPACINGS = [0.9, 1, 1.15, 1.3, 1.5, 1.75, 2];

/** Tab / Shift+Tab inside a list: nest the item one level deeper (its own bullet) or lift it out. */
export function indentListItem(e: KeyboardEvent) {
  const node = window.getSelection()?.anchorNode;
  const el = node instanceof Element ? node : node?.parentElement;
  if (!el?.closest("li") || !liveRoot()?.contains(el)) return;
  e.preventDefault();
  exec(e.shiftKey ? "outdent" : "indent");
}

function setColour(colour: string) {
  if (!target()) return;
  exec("styleWithCSS", "true");
  exec("foreColor", colour);
}

type Btn = [IconName, string, () => void];

const STYLE: Btn[] = [
  ["bold", "Bold (Ctrl+B)", () => exec("bold")],
  ["italic", "Italic (Ctrl+I)", () => exec("italic")],
  ["underline", "Underline (Ctrl+U)", () => exec("underline")],
  ["strike", "Strikethrough", () => exec("strikeThrough")],
  ["subscript", "Subscript", () => exec("subscript")],
  ["superscript", "Superscript", () => exec("superscript")],
];
const PARA: Btn[] = [
  ["bullets", "Bullet list", () => exec("insertUnorderedList")],
  ["numbers", "Numbered list", () => exec("insertOrderedList")],
  ["alignLeft", "Align left", () => exec("justifyLeft")],
  ["alignCenter", "Centre", () => exec("justifyCenter")],
  ["alignRight", "Align right", () => exec("justifyRight")],
];

export function TextToolbar({ x, y, deckColours }: { x: number; y: number; deckColours: string[] }) {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [last, setLast] = useState("#000000");
  const [size, setSizeShown] = useState<number | null>(null);
  const [spacing, setSpacingShown] = useState<number | null>(null);
  useEffect(() => {
    const update = () => {
      const sel = window.getSelection();
      if (sel?.rangeCount && liveRoot()?.contains(sel.anchorNode)) {
        setSizeShown(sizeAt(sel.getRangeAt(0)));
        setSpacingShown(spacingAt(sel.getRangeAt(0)));
      }
    };
    update();
    document.addEventListener("selectionchange", update);
    return () => document.removeEventListener("selectionchange", update);
  }, []);
  const keep = (e: Event) => { if ((e.target as HTMLElement).tagName !== "SELECT" && (e.target as HTMLElement).tagName !== "INPUT") e.preventDefault(); };
  const btn = ([icon, title, run]: Btn) => (
    <button class="od-tb-btn" title={title} aria-label={title} onMouseDown={(e) => e.preventDefault()} onClick={run}>
      <Icon name={icon} size={16} />
    </button>
  );
  const openPalette = () => setPaletteOpen((v) => !v);
  const pick = (c: string) => {
    setColour(c);
    setLast(c);
    setPaletteOpen(false);
  };
  const shown = size === null ? "" : em(size);
  const shownSpacing = spacing === null ? "" : String(Math.round(spacing * 100) / 100);
  return (
    <div class="od-texttools" style={{ left: `${x}px`, top: `${y}px` }} onMouseDown={keep} role="toolbar" aria-label="Text formatting">
      <span class="od-tb-select">
        <select title="Font" aria-label="Font" value="" onChange={(e) => { setFont((e.target as HTMLSelectElement).value); (e.target as HTMLSelectElement).value = ""; }}>
          <option value="" disabled>Font</option>
          {FONTS.map((f) => <option value={f.css} style={{ fontFamily: f.css }}>{f.label}</option>)}
        </select>
        <Icon name="down" size={12} />
      </span>
      <span class="od-tb-select">
        <select title="Size, relative to the block's text (Ctrl+< / Ctrl+>)" aria-label="Size" value={shown}
          onChange={(e) => setSize(parseFloat((e.target as HTMLSelectElement).value))}>
          <option value="" disabled>Size</option>
          {shown && !SIZES.some((v) => em(v) === shown) && <option value={shown} disabled>{shown}</option>}
          {SIZES.map((v) => <option value={em(v)}>{em(v)}</option>)}
        </select>
        <Icon name="down" size={12} />
      </span>
      <button class="od-tb-btn od-tb-text" title="Smaller (Ctrl+<)" aria-label="Smaller" onMouseDown={(e) => e.preventDefault()} onClick={() => stepSize(-1)}>A−</button>
      <button class="od-tb-btn od-tb-text" title="Larger (Ctrl+>)" aria-label="Larger" onMouseDown={(e) => e.preventDefault()} onClick={() => stepSize(1)}>A+</button>
      <span class="od-tb-select">
        <select title="Line spacing" aria-label="Line spacing" value={shownSpacing}
          onChange={(e) => { const v = parseFloat((e.target as HTMLSelectElement).value); setSpacing(v); setSpacingShown(v); }}>
          <option value="" disabled>Spacing</option>
          {shownSpacing && !SPACINGS.some((v) => String(v) === shownSpacing) && <option value={shownSpacing} disabled>{shownSpacing}</option>}
          {SPACINGS.map((v) => <option value={String(v)}>{v}</option>)}
        </select>
        <Icon name="down" size={12} />
      </span>
      <span class="od-tb-colour">
        <button class="od-swatch-btn" title="Text colour" aria-label="Text colour" aria-expanded={paletteOpen}
          onMouseDown={(e) => e.preventDefault()} onClick={openPalette}><span class="od-chip" style={{ background: last }} /></button>
        {paletteOpen && <Palette deck={deckColours} value={last} onPick={pick} keepFocus />}
      </span>
      <span class="od-tb-sep" />
      {STYLE.map(btn)}
      <span class="od-tb-sep" />
      {PARA.map(btn)}
      <span class="od-tb-sep" />
      {btn(["link", "Add a link", () => { const url = prompt("Link address"); if (url) exec("createLink", url); }])}
      {btn(["eraser", "Remove formatting", () => exec("removeFormat")])}
    </div>
  );
}

/** Range of the word under a screen point inside `root`, or a caret there between words. */
function wordAt(root: HTMLElement, x: number, y: number): Range | null {
  const caret = document.caretRangeFromPoint?.(x, y);
  if (!caret || !root.contains(caret.startContainer)) return null;
  const node = caret.startContainer;
  if (node.nodeType !== Node.TEXT_NODE) return caret;
  const t = node.textContent ?? "";
  const word = /[\p{L}\p{N}_]/u;
  let a = caret.startOffset, b = a;
  while (a > 0 && word.test(t[a - 1])) a--;
  while (b < t.length && word.test(t[b])) b++;
  caret.setStart(node, a);
  caret.setEnd(node, b);
  return caret;
}

interface Session {
  id: string;
  /** index of the slide the block is on */
  slide: number;
  /** the block content being edited */
  el: HTMLElement;
  /** the HTML last written into the document (at first, as loaded) */
  written: string;
  /** merge key: the writes of one session are one undo step */
  key: string;
  timer?: number;
  /** the next paste is plain text (Ctrl+Shift+V) */
  plain: boolean;
  /** removes the session's listeners */
  off: () => void;
}

let sessions = 0;

/** In-place text editing of one block at a time. What is typed is written into the document
 *  when editing ends, and also while it goes on: after a pause in typing and at each save, so
 *  that autosave and window switches never end editing. */
export function useTextEditing(editor: Editor) {
  const [editing, setEditing] = useState<string | null>(null);
  const session = useRef<Session | null>(null);

  /** Write the live HTML into the document, if it changed since the last write. */
  const write = (s: Session) => {
    clearTimeout(s.timer);
    const html = s.el.innerHTML;
    if (html === s.written) return; // untouched: keep the saved bytes
    s.written = html;
    const next = normaliseEditedHtml(html);
    editor.edit("Edit text", (doc) => {
      const sl = doc.slides[s.slide];
      const b = sl && findBlock(sl, s.id);
      if (b) { b.inner = next; sl.dirty = true; }
    }, s.key);
  };

  /** Leave editing, writing what was typed. */
  const commit = () => {
    const s = session.current;
    if (!s) return;
    session.current = null;
    s.off();
    s.el.contentEditable = "false";
    setEditing(null);
    write(s);
  };

  /** Write what was typed and go on editing. */
  const sync = () => { if (session.current) write(session.current); };

  /** Paste: see paste.ts. Images (with no text) become image blocks. */
  const onPaste = (s: Session, e: ClipboardEvent) => {
    const data = e.clipboardData;
    if (!data) return;
    e.preventDefault();
    const plain = s.plain;
    s.plain = false;
    const html = plain ? "" : data.getData("text/html");
    const { lines, own } = html ? linesFromHtml(html) : { lines: linesFromText(data.getData("text/plain")), own: false };
    if (!lines.length) {
      const files = mediaFiles(data);
      if (files.length) {
        commit();
        void insertMedia(editor, files, editor.deck.meta.width / 2, editor.deck.meta.height / 2);
      }
      return;
    }
    const sel = window.getSelection();
    if (!sel?.rangeCount || !s.el.contains(sel.getRangeAt(0).commonAncestorContainer)) return;
    applyPaste(s.el, pasteInto(s.el, sel.getRangeAt(0), lines, own));
  };

  /** Copy / cut: the selected markup with the styles it sits in, marked as opendeck's own. */
  const onCopy = (s: Session, e: ClipboardEvent, cut: boolean) => {
    const sel = window.getSelection();
    if (!sel?.rangeCount || sel.isCollapsed || !e.clipboardData) return;
    const r = sel.getRangeAt(0);
    if (!s.el.contains(r.commonAncestorContainer)) return;
    e.preventDefault();
    e.clipboardData.setData("text/html", copyHtml(s.el, r));
    e.clipboardData.setData("text/plain", sel.toString());
    if (cut) document.execCommand("delete");
  };

  /** Open block `id` for editing. With `at` (a double-click), the word under that point is
   *  selected; otherwise the caret goes to the end, or everything is selected (`selectAll`). */
  const start = (id: string, content: HTMLElement, selectAll = false, at?: { x: number; y: number }) => {
    const block = findBlock(editor.slide, id);
    if (!block || block.type !== "text") return;
    commit(); // one block at a time
    content.innerHTML = block.inner; // raw source, inline TeX included
    const s: Session = { id, slide: editor.current.value, el: content, written: content.innerHTML,
      key: `text:${id}:${++sessions}`, plain: false, off: () => {} };
    const listeners: [string, (e: Event) => void][] = [
      ["input", () => { clearTimeout(s.timer); s.timer = window.setTimeout(() => write(s), 1500); }],
      ["keydown", (e) => {
        const k = e as KeyboardEvent;
        if ((k.ctrlKey || k.metaKey) && k.shiftKey && k.key.toLowerCase() === "v") {
          s.plain = true;
          setTimeout(() => (s.plain = false), 500);
        }
      }],
      ["paste", (e) => onPaste(s, e as ClipboardEvent)],
      ["copy", (e) => onCopy(s, e as ClipboardEvent, false)],
      ["cut", (e) => onCopy(s, e as ClipboardEvent, true)],
    ];
    for (const [type, fn] of listeners) content.addEventListener(type, fn);
    s.off = () => { for (const [type, fn] of listeners) content.removeEventListener(type, fn); };
    session.current = s;
    content.contentEditable = "true";
    // Enter makes a <p> (Chrome's default is a <div>, spaced unlike the deck's paragraphs)
    document.execCommand("defaultParagraphSeparator", false, "p");
    content.focus();
    const sel = window.getSelection();
    if (sel) {
      let range = at ? wordAt(content, at.x, at.y) : null;
      if (!range) {
        range = document.createRange();
        range.selectNodeContents(content);
        if (!selectAll) range.collapse(false);
      }
      sel.removeAllRanges();
      sel.addRange(range);
    }
    setEditing(id);
  };

  useEffect(() => () => { session.current = null; setEditing(null); }, [editor.current.value]);
  return { editing, start, commit, sync };
}
