// In-place text editing: the rendered block content becomes contenteditable, so what you type
// has the deck's exact styling. Inline maths shows as raw TeX while editing (as in slides.com)
// and is typeset again on leaving. A block left unchanged keeps its HTML byte for byte.
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { findBlock, removeBlocks } from "../model/ops";
import { Icon, type IconName } from "../app/icons";
import { FONTS } from "./fonts";
import { Palette } from "./Palette";
import type { Editor } from "./store";
import { applyPaste, copyHtml, linesFromHtml, linesFromText, pasteInto } from "./paste";
import { insertMedia, mediaFiles } from "./media";
import { Combo } from "./Combo";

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

/** The live HTML with no list inside a <p>. Chrome's list commands can leave one there, which
 *  HTML cannot hold: once saved and read again it became an empty <p>, the list, an empty <p>,
 *  and the list lost the alignment set on its <p>. Such a <p> becomes a <div> (none, if it has
 *  no attributes and holds only the list, or the list in its alignment <div>). */
export function listsOutOfParagraphs(el: HTMLElement): string {
  if (!el.querySelector("p ul, p ol")) return el.innerHTML;
  const copy = el.cloneNode(true) as HTMLElement;
  for (const p of [...copy.querySelectorAll("p")].reverse()) {
    if (!p.querySelector("ul, ol")) continue;
    const onlyLists = [...p.childNodes].every((n) => (n.nodeType === 1 && /^(UL|OL|DIV|BR)$/.test((n as Element).tagName)) || (n.nodeType === 3 && !n.textContent?.trim()));
    if (!p.attributes.length && onlyLists) { p.replaceWith(...p.childNodes); continue; }
    const div = document.createElement("div");
    for (const a of p.attributes) div.setAttribute(a.name, a.value);
    div.append(...p.childNodes);
    p.replaceWith(div);
  }
  return copy.innerHTML;
}

/** The block content being edited (only one at a time). */
const liveRoot = () => document.querySelector<HTMLElement>(".od-canvas-slide .sl-block-content[contenteditable=true]");

/** Last text range inside the edited block: a <select> or colour field of the toolbar takes the
 *  focus, so the range is put back before a command runs. */
let lastRange: Range | null = null;
document.addEventListener("selectionchange", () => {
  const root = liveRoot(), sel = window.getSelection();
  if (root && sel?.rangeCount && root.contains(sel.getRangeAt(0).commonAncestorContainer)) lastRange = sel.getRangeAt(0).cloneRange();
});

/** A paragraph-like element: anything not laid out inline (p, li, h2, pre, td, div…). */
const isBlock = (el: Element) => !getComputedStyle(el).display.startsWith("inline");

/** The paragraph holding a node, inside `root` (null if the text lies directly in the block). */
function paragraphOf(node: Node, root: HTMLElement): HTMLElement | null {
  for (let el = node instanceof Element ? node : node.parentElement; el && el !== root; el = el.parentElement) {
    if (isBlock(el)) return el as HTMLElement;
  }
  return null;
}

/** The word around a caret, or null when the caret is not in a word. */
function wordRange(caret: Range): Range | null {
  const node = caret.startContainer;
  if (node.nodeType !== Node.TEXT_NODE) return null;
  const t = node.textContent ?? "", word = /[\p{L}\p{N}_'’-]/u;
  let a = caret.startOffset, b = a;
  while (a > 0 && word.test(t[a - 1])) a--;
  while (b < t.length && word.test(t[b])) b++;
  if (a === b) return null;
  const r = document.createRange();
  r.setStart(node, a);
  r.setEnd(node, b);
  return r;
}

/** A position as a number of characters from the start of `root`'s text, and back: styling
 *  commands move text nodes around, which would carry a Range away. */
function charsBefore(root: Node, node: Node, offset: number): number {
  const r = document.createRange();
  r.selectNodeContents(root);
  r.setEnd(node, offset);
  return r.toString().length;
}
function atChars(root: Node, n: number): Range {
  const r = document.createRange();
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let t = w.nextNode() as Text | null; t; t = w.nextNode() as Text | null) {
    if (n <= t.length) { r.setStart(t, n); r.collapse(true); return r; }
    n -= t.length;
  }
  r.selectNodeContents(root);
  r.collapse(false);
  return r;
}

interface Target { root: HTMLElement; restore: () => void }

/** Focus the edited block and select what a toolbar command acts on: the selection; with only a
 *  caret, the word under it (size, font, colour) or its paragraph (spacing). The whole box is
 *  the side panel's job. `restore()` puts a lone caret back afterwards. */
function target(scope: "word" | "paragraph"): Target | null {
  const root = liveRoot();
  const sel = window.getSelection();
  if (!root || !sel) return null;
  let range = lastRange && root.contains(lastRange.commonAncestorContainer) ? lastRange.cloneRange() : null;
  let restore = () => {};
  if (!range) {
    range = document.createRange();
    range.selectNodeContents(root);
  } else if (range.collapsed) {
    const at = charsBefore(root, range.startContainer, range.startOffset);
    restore = () => { const s = window.getSelection(); s?.removeAllRanges(); s?.addRange(atChars(root, at)); };
    const word = scope === "word" ? wordRange(range) : null;
    if (word) range = word;
    else {
      const p = paragraphOf(range.startContainer, root);
      range = document.createRange();
      range.selectNodeContents(p ?? root);
    }
  }
  root.focus();
  sel.removeAllRanges();
  sel.addRange(range);
  return { root, restore };
}

/** Give the focus back to the text being edited, with its last selection (after a toolbar field). */
function refocus() {
  const root = liveRoot(), sel = window.getSelection();
  if (!root || !sel) return;
  root.focus();
  if (lastRange && root.contains(lastRange.commonAncestorContainer)) { sel.removeAllRanges(); sel.addRange(lastRange.cloneRange()); }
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

/** Size in px of the text a range starts on (slide pixels). A range starting between elements
 *  looks at the first text after its start. */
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
  return parseFloat(getComputedStyle(el).fontSize);
}

const em = (n: number) => `${Math.round(n * 100) / 100}em`;

/** Give the selection a size of `px` slide pixels. It is stored as em of the parent, as the
 *  decks do; sizes set inside it before are replaced, not multiplied. */
function setSize(px: number) {
  const t = target("word");
  if (!t) return;
  exec("styleWithCSS", "false");
  exec("fontSize", "7");
  replaceMarkers(t.root, 'font[size="7"]', (span) => {
    clearInside(span, "font-size");
    const parent = parseFloat(getComputedStyle(span.parentElement!).fontSize);
    const ratio = px / parent;
    if (Math.abs(ratio - 1) > 0.005) span.style.fontSize = em(ratio);
  });
  t.restore();
}

const SIZES = [10, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 48, 56, 64, 72, 96];

/** One size step up or down from the size at the caret (Ctrl+> / Ctrl+<, A+ / A−). */
export function stepSize(dir: 1 | -1) {
  const cur = sizeAt(lastRange) ?? 30;
  const next = dir > 0 ? SIZES.find((v) => v > cur + 0.5) : [...SIZES].reverse().find((v) => v < cur - 0.5);
  if (next !== undefined) setSize(next);
}

/** Apply a font family to the selection as <span style="font-family: …">. */
function setFont(css: string) {
  const t = target("word");
  if (!t) return;
  exec("styleWithCSS", "false");
  exec("fontName", "od-font-marker");
  replaceMarkers(t.root, 'font[face="od-font-marker"]', (span) => {
    clearInside(span, "font-family");
    if (css) span.style.fontFamily = css; // "": back to the deck's font
  });
  t.restore();
}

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

/** Wrap text lying directly in the block, outside any paragraph, in a <div> that can carry a
 *  line spacing. Only text and inline elements count: a list (inline-block in the theme) is a
 *  paragraph of its own and stays where it is. */
function wrapBareText(root: HTMLElement) {
  const inline = (n: Node) => n.nodeType === Node.TEXT_NODE || (n instanceof Element && getComputedStyle(n).display === "inline");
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
    if (inline(n)) run.push(n);
    else wrap();
  }
  wrap();
}

/** Give the paragraphs touched by the selection (its paragraph with only a caret) a line
 *  spacing, as an inline line-height. */
function setSpacing(value: number) {
  const root = liveRoot();
  if (!root) return;
  wrapBareText(root); // first: moving nodes afterwards would carry the selection away
  const t = target("paragraph");
  const sel = window.getSelection();
  if (!t || !sel?.rangeCount) return;
  const range = sel.getRangeAt(0);
  for (const el of root.querySelectorAll<HTMLElement>("*")) {
    if (isBlock(el) && range.intersectsNode(el)) el.style.lineHeight = String(Math.round(value * 1000) / 1000);
  }
  t.restore();
}

const SPACINGS = [0.8, 0.9, 1, 1.1, 1.15, 1.2, 1.3, 1.5, 1.75, 2];

/** Nest the list item at the caret one level deeper (its own bullet) or lift it out; false
 *  outside a list (Chrome's indent would make a blockquote there). */
function indentList(deeper: boolean): boolean {
  const node = window.getSelection()?.anchorNode;
  const el = node instanceof Element ? node : node?.parentElement;
  if (!el?.closest("li") || !liveRoot()?.contains(el)) return false;
  exec(deeper ? "indent" : "outdent");
  return true;
}

/** Tab / Shift+Tab inside a list. */
export function indentListItem(e: KeyboardEvent) {
  if (indentList(!e.shiftKey)) e.preventDefault();
}

function setColour(colour: string) {
  const t = target("word");
  if (!t) return;
  exec("styleWithCSS", "true");
  exec("foreColor", colour);
  t.restore();
}

type Btn = [IconName, string, () => void];

/** Inline code: wrap the selection in <code>, or unwrap the code the caret is in. */
function toggleInlineCode() {
  const root = liveRoot(), sel = window.getSelection();
  if (!root || !sel?.rangeCount) return;
  const r = sel.getRangeAt(0);
  const at = r.commonAncestorContainer;
  const inCode = (at instanceof Element ? at : at.parentElement)?.closest("code");
  const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  if (inCode && root.contains(inCode)) {
    const whole = document.createRange();
    whole.selectNode(inCode);
    sel.removeAllRanges();
    sel.addRange(whole);
    exec("insertHTML", esc(inCode.textContent ?? ""));
  } else if (!r.collapsed) {
    exec("insertHTML", `<code>${esc(r.toString())}</code>`);
  }
}

/** Font of the text at a range: the font set on it inside the block, "" for the deck's own. */
function fontAt(range: Range | null): string {
  const root = liveRoot();
  let el: Element | null = range ? (range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement) : null;
  for (; el && root && el !== root && root.contains(el); el = el.parentElement) {
    const f = (el as HTMLElement).style?.fontFamily;
    if (f) return FONTS.find((x) => x.css.replace(/["']/g, "").replace(/\s+/g, "") === f.replace(/["']/g, "").replace(/\s+/g, ""))?.css ?? f;
  }
  return "";
}

/** Colour of the text at a range, as #rrggbb. */
function colourAt(range: Range | null): string | null {
  const node = range?.startContainer;
  const el = node instanceof Element ? node : node?.parentElement;
  const m = el && /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(getComputedStyle(el).color);
  return m ? "#" + m.slice(1, 4).map((v) => (+v).toString(16).padStart(2, "0")).join("") : null;
}

const MARKS: Btn[] = [
  ["bold", "Bold (Ctrl+B)", () => exec("bold")],
  ["italic", "Italic (Ctrl+I)", () => exec("italic")],
  ["underline", "Underline (Ctrl+U)", () => exec("underline")],
];
const LISTS: Btn[] = [
  ["bullets", "Bullet list", () => exec("insertUnorderedList")],
  ["numbers", "Numbered list", () => exec("insertOrderedList")],
];
const ALIGN: [IconName, string, string, string][] = [
  ["alignLeft", "Align left", "justifyLeft", "left"], ["alignCenter", "Centre", "justifyCenter", "center"],
  ["alignRight", "Align right", "justifyRight", "right"], ["alignJustify", "Justify", "justifyFull", "justify"],
];

/** Align the selected paragraphs. A list is laid out as one block as wide as its longest item
 *  (the theme's lists are inline-blocks placed by the alignment around them), so aligning its
 *  items would not move it: the alignment goes on a <div> around the list instead, and the list
 *  moves as a whole, as it does with the box's alignment. Justify stays on the items. */
function alignParagraphs(cmd: string, value: string) {
  exec(cmd);
  const root = liveRoot(), sel = window.getSelection();
  if (value === "justify" || !root || !sel?.rangeCount) return;
  const r = sel.getRangeAt(0);
  const kept = [r.startContainer, r.startOffset, r.endContainer, r.endOffset] as const;
  const lists = [...root.querySelectorAll<HTMLElement>("ul, ol")].filter((l) => !l.parentElement?.closest("ul, ol") && r.intersectsNode(l));
  for (const list of lists) {
    for (const li of list.querySelectorAll<HTMLElement>("li")) {
      li.style.removeProperty("text-align");
      if (!li.getAttribute("style")?.trim()) li.removeAttribute("style");
    }
    let wrap = list.parentElement!;
    const alone = wrap !== root && wrap.tagName === "DIV" && [...wrap.childNodes].every((n) => n === list || (n.nodeType === 3 && !n.textContent?.trim()));
    if (!alone) {
      wrap = document.createElement("div");
      list.before(wrap);
      wrap.append(list);
    }
    wrap.style.textAlign = value;
  }
  if (lists.length) sel.setBaseAndExtent(kept[0], kept[1], kept[2], kept[3]);
}
/** Less frequent commands, in the toolbar's More menu. */
const MORE: ([string, () => void, string?] | "sep")[] = [
  ["Strikethrough", () => exec("strikeThrough")],
  ["Subscript", () => exec("subscript")],
  ["Superscript", () => exec("superscript")],
  ["Inline code", toggleInlineCode],
  "sep",
  ["Nest the list item deeper", () => { const t = target("paragraph"); if (t && indentList(true)) t.restore(); }, "Tab"],
  ["Lift the list item out", () => { const t = target("paragraph"); if (t && indentList(false)) t.restore(); }, "Shift+Tab"],
  "sep",
  ["Remove formatting", () => exec("removeFormat")],
];

type Pop = "colour" | "align" | "more" | "link" | null;

/** The floating toolbar of the text being edited: one row above the box (below it when there is
 *  no room), kept inside the canvas area. It styles the selection; the side panel styles the box. */
export function TextToolbar({ x, boxTop, boxBottom, deckColours }: { x: number; boxTop: number; boxBottom: number; deckColours: string[] }) {
  const [pop, setPop] = useState<Pop>(null);
  const [size, setSizeShown] = useState<number | null>(null);
  const [spacing, setSpacingShown] = useState<number | null>(null);
  const [font, setFontShown] = useState("");
  const [colour, setColourShown] = useState<string | null>(null);
  const [url, setUrl] = useState("");
  const bar = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState({ shift: 0, max: 0, top: boxTop - 46 });
  useLayoutEffect(() => {
    const el = bar.current, area = el?.closest(".od-canvas");
    if (!el || !area) return;
    const a = area.getBoundingClientRect(), r = el.getBoundingClientRect();
    const left = r.left + place.shift, right = r.right + place.shift; // where it would be unshifted
    const shift = Math.max(0, Math.min(right - (a.right - 8), left - (a.left + 8)));
    const max = Math.floor(a.width - 16);
    const h = el.offsetHeight;
    const top = boxTop - h - 8 >= 0 ? boxTop - h - 8 : boxBottom + 8; // never over the text
    if (Math.abs(shift - place.shift) > 0.5 || max !== place.max || Math.abs(top - place.top) > 0.5) setPlace({ shift, max, top });
  });
  useEffect(() => {
    const update = () => {
      const sel = window.getSelection();
      if (sel?.rangeCount && liveRoot()?.contains(sel.anchorNode)) {
        const r = sel.getRangeAt(0);
        setSizeShown(sizeAt(r));
        setSpacingShown(spacingAt(r));
        setFontShown(fontAt(r));
        setColourShown(colourAt(r));
      }
    };
    update();
    document.addEventListener("selectionchange", update);
    return () => document.removeEventListener("selectionchange", update);
  }, []);
  const keep = (e: Event) => { if ((e.target as HTMLElement).tagName !== "SELECT" && (e.target as HTMLElement).tagName !== "INPUT") e.preventDefault(); };
  const toggle = (p: Pop) => setPop((cur) => (cur === p ? null : p));
  const btn = ([icon, title, run]: Btn) => (
    <button class="look-tool od-tb-btn" title={title} aria-label={title} onMouseDown={(e) => e.preventDefault()} onClick={run}>
      <Icon name={icon} size={20} />
    </button>
  );
  const fontLabel = font ? FONTS.find((f) => f.css === font)?.label ?? font.split(",")[0].replace(/["']/g, "") : "";
  return (
    <div class="look look-list od-texttools" ref={bar} style={{ left: `${x - place.shift}px`, top: `${place.top}px`, maxWidth: place.max ? `${place.max}px` : undefined }}
      onMouseDown={keep} role="toolbar" aria-label="Text formatting">
      <span class="od-tb-select">
        <select class="look-field small" title="Font of the selection (with only a caret: the word)" aria-label="Font" value={font}
          onChange={(e) => setFont((e.target as HTMLSelectElement).value)}>
          <option value="">Deck font</option>
          {FONTS.map((f) => <option value={f.css} style={{ fontFamily: f.css }}>{f.label}</option>)}
          {font && !FONTS.some((f) => f.css === font) && <option value={font}>{fontLabel}</option>}
        </select>
      </span>
      <Combo label="Size in px of the selection (Ctrl+< / Ctrl+>)" value={size === null ? null : Math.round(size * 10) / 10} unit="px"
        presets={SIZES} min={4} max={400} onApply={setSize} onDone={refocus} />
      <button class="look-tool od-tb-btn od-tb-text" title="Smaller (Ctrl+<)" aria-label="Smaller" onMouseDown={(e) => e.preventDefault()} onClick={() => stepSize(-1)}>A−</button>
      <button class="look-tool od-tb-btn od-tb-text" title="Larger (Ctrl+>)" aria-label="Larger" onMouseDown={(e) => e.preventDefault()} onClick={() => stepSize(1)}>A+</button>
      <span class="od-tb-label" title="Line spacing of the selected paragraphs"><Icon name="spacing" size={18} /></span>
      <Combo label="Line spacing of the selected paragraphs" value={spacing === null ? null : Math.round(spacing * 100) / 100}
        presets={SPACINGS} min={0.5} max={4} onApply={setSpacing} onDone={refocus} />
      <span class="od-tb-colour">
        <button class="look-tool od-swatch-btn" title="Text colour" aria-label="Text colour" aria-expanded={pop === "colour"}
          onMouseDown={(e) => e.preventDefault()} onClick={() => toggle("colour")}><span class="od-chip" style={{ background: colour ?? "#000000" /* onelook: ok, colours for a slide */ }} /></button>
        {pop === "colour" && <Palette deck={deckColours} value={colour} onPick={(c) => { setColour(c); setColourShown(c); setPop(null); }} keepFocus />}
      </span>
      <span class="od-tb-sep" />
      {MARKS.map(btn)}
      <span class="od-tb-sep" />
      {LISTS.map(btn)}
      <span class="od-tb-pop-wrap">
        <button class="look-tool od-tb-btn od-tb-drop" title="Alignment of the selected paragraphs" aria-label="Alignment" aria-expanded={pop === "align"}
          onMouseDown={(e) => e.preventDefault()} onClick={() => toggle("align")}><Icon name="alignLeft" size={20} /><Icon name="down" size={12} /></button>
        {pop === "align" && (
          <div class="look-list od-menu od-pop od-tb-pop od-tb-row" role="menu" aria-label="Alignment">
            {ALIGN.map(([icon, label, cmd, value]) => (
              <button role="menuitem" class="look-tool od-tb-btn" title={label} aria-label={label} onMouseDown={(e) => e.preventDefault()}
                onClick={() => { alignParagraphs(cmd, value); setPop(null); }}><Icon name={icon} size={20} /></button>
            ))}
          </div>
        )}
      </span>
      <span class="od-tb-sep" />
      <span class="od-tb-pop-wrap">
        <button class="look-tool od-tb-btn" title="Add a link to the selection" aria-label="Add a link" aria-expanded={pop === "link"}
          onMouseDown={(e) => e.preventDefault()} onClick={() => { setUrl(""); toggle("link"); }}><Icon name="link" size={20} /></button>
        {pop === "link" && (
          <div class="look-list od-menu od-pop od-tb-pop od-tb-link" role="dialog" aria-label="Link address">
            <input class="look-field small" autoFocus value={url} placeholder="https://…" aria-label="Link address" spellcheck={false}
              onInput={(e) => setUrl((e.target as HTMLInputElement).value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setPop(null); refocus(); }
                if (e.key === "Enter" && url.trim()) { e.preventDefault(); refocus(); exec("createLink", url.trim()); setPop(null); }
              }} />
            <button class="look-button small main" disabled={!url.trim()} onMouseDown={(e) => e.preventDefault()}
              onClick={() => { refocus(); exec("createLink", url.trim()); setPop(null); }}>Link</button>
          </div>
        )}
      </span>
      <span class="od-tb-pop-wrap">
        <button class="look-tool od-tb-btn" title="More formatting" aria-label="More formatting" aria-expanded={pop === "more"}
          onMouseDown={(e) => e.preventDefault()} onClick={() => toggle("more")}><Icon name="dots" size={20} /></button>
        {pop === "more" && (
          <div class="look-list od-menu od-pop od-tb-pop od-tb-more" role="menu" aria-label="More formatting">
            {MORE.map((m) => m === "sep" ? <div class="od-menu-sep" role="separator" /> : (
              <button type="button" class="look-menu" role="menuitem" onMouseDown={(e) => e.preventDefault()} onClick={() => { m[1](); setPop(null); }}>
                <span>{m[0]}</span>{m[2] && <kbd>{m[2]}</kbd>}
              </button>
            ))}
          </div>
        )}
      </span>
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
    const next = normaliseEditedHtml(listsOutOfParagraphs(s.el));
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
    // a box left with no text goes (same undo step as the editing): no invisible boxes behind
    if (!s.el.textContent?.trim() && !s.el.querySelector("img, video, svg")) {
      editor.edit("Remove empty text box", (doc) => {
        const sl = doc.slides[s.slide];
        if (sl) { removeBlocks(sl, [s.id]); sl.dirty = true; } // top-level only: a box in a group stays
      }, s.key);
      editor.selection.value = editor.selection.value.filter((x) => x !== s.id);
    }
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

  /** The open session, for the side panel (see Editor.textSession). */
  const handle = () => {
    const s = session.current;
    return s ? { id: s.id, el: s.el, rebase: () => { s.written = s.el.innerHTML; } } : null;
  };

  useEffect(() => () => { session.current = null; setEditing(null); }, [editor.current.value]);
  return { editing, start, commit, sync, handle };
}
