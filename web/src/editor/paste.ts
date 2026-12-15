// Copy and paste inside a text block being edited.
//
// Pasted text from outside opendeck keeps its structure and emphasis only (paragraphs, lists,
// bold, italic, underline, strike, sub/sup, links) and takes the look of the text around the
// caret (size, font, colour) and the kind of paragraph it lands in: a pasted line and a typed
// one are then spaced alike. Text copied inside opendeck keeps its own styles. The result is
// built on a detached copy of the block, then put back in one insertHTML: the browser keeps
// that markup byte for byte and undoes it in one step (checked in Chrome and Qt WebEngine).
import { FONTS } from "./fonts";

/** Marks HTML copied from a text block being edited. */
export const TEXT_MARK = "data-opendeck-text";

export interface Line {
  /** a paragraph, or a list item (`list`, `level` from 1) */
  kind: "p" | "li";
  list?: "ul" | "ol";
  level?: number;
  /** text copied inside opendeck: the source paragraph's tag and attributes */
  tag?: string;
  attrs?: [string, string][];
  /** inline content */
  nodes: Node[];
}

const PARAGRAPHS = new Set(["P", "DIV", "H1", "H2", "H3", "H4", "H5", "H6", "LI", "PRE", "BLOCKQUOTE", "TD", "TH"]);
const SOURCE_BLOCKS = new Set([...PARAGRAPHS, "SECTION", "ARTICLE", "HEADER", "FOOTER", "MAIN", "ASIDE", "NAV",
  "FIGURE", "FIGCAPTION", "ADDRESS", "DT", "DD", "DL", "TR", "TABLE", "TBODY", "THEAD", "TFOOT", "UL", "OL", "HR", "BODY"]);
const DROPPED = new Set(["SCRIPT", "STYLE", "META", "LINK", "TITLE", "HEAD", "IMG", "PICTURE", "SVG", "CANVAS", "VIDEO",
  "AUDIO", "IFRAME", "OBJECT", "EMBED", "INPUT", "BUTTON", "SELECT", "TEXTAREA", "TEMPLATE", "NOSCRIPT"]);
const INLINE_KEPT = new Set(["SPAN", "STRONG", "B", "EM", "I", "U", "S", "STRIKE", "SUB", "SUP", "A", "CODE", "FONT"]);

// --- reading the clipboard ------------------------------------------------------------------

/** Clean formats an element of pasted HTML stands for (empty elements used as templates). */
function formatsOf(el: HTMLElement, own: boolean): Element[] {
  if (own) return INLINE_KEPT.has(el.tagName) ? [el.cloneNode(false) as Element] : [];
  const out: Element[] = [];
  const add = (tag: string) => out.push(document.createElement(tag));
  const t = el.tagName, st = el.style;
  const w = st.fontWeight;
  const heavy = w === "bold" || w === "bolder" || Number(w) >= 600;
  const light = w === "normal" || w === "lighter" || (w !== "" && Number(w) < 600);
  // Google Docs wraps everything in <b style="font-weight:normal">
  if (((t === "B" || t === "STRONG" || /^H[1-6]$/.test(t)) && !light) || heavy) add("strong");
  if (((t === "I" || t === "EM" || t === "CITE") && st.fontStyle !== "normal") || st.fontStyle === "italic" || st.fontStyle === "oblique") add("em");
  const deco = `${st.textDecoration} ${st.textDecorationLine}`;
  if (t === "U" || t === "INS" || deco.includes("underline")) add("u");
  if (t === "S" || t === "STRIKE" || t === "DEL" || deco.includes("line-through")) add("s");
  if (t === "SUB" || st.verticalAlign === "sub") add("sub");
  else if (t === "SUP" || st.verticalAlign === "super") add("sup");
  if (t === "CODE" || t === "KBD" || t === "SAMP" || t === "TT") add("code");
  if (t === "A" && /^(https?:|mailto:)/i.test(el.getAttribute("href") ?? "")) {
    const a = document.createElement("a");
    a.setAttribute("href", el.getAttribute("href")!);
    out.push(a);
  }
  return out;
}

/** Accumulates lines; inline formats stay open across text runs and reopen on a new line. */
class Builder {
  lines: Line[] = [];
  formats: Element[] = [];
  private line: Line | null = null;
  private holder: HTMLElement | null = null;
  private open: { tpl: Element; el: Element }[] = [];

  start(line: Omit<Line, "nodes">): void {
    this.line = { ...line, nodes: [] };
    this.holder = document.createElement("div");
    this.lines.push(this.line);
    this.open = [];
  }

  get current(): Line | null { return this.line; }

  isEmpty(): boolean { return !this.holder?.textContent && !this.holder?.querySelector("br"); }

  end(): void {
    if (this.line && this.holder) this.line.nodes = [...this.holder.childNodes];
    this.line = null;
    this.holder = null;
    this.open = [];
  }

  private target(): Node {
    if (!this.line) this.start({ kind: "p" });
    let i = 0;
    while (i < this.open.length && i < this.formats.length && this.open[i].tpl === this.formats[i]) i++;
    this.open.length = i;
    for (; i < this.formats.length; i++) {
      const el = this.formats[i].cloneNode(false) as Element;
      (i ? this.open[i - 1].el : this.holder!).appendChild(el);
      this.open.push({ tpl: this.formats[i], el });
    }
    return this.open.length ? this.open[this.open.length - 1].el : this.holder!;
  }

  text(s: string): void { if (s) this.target().appendChild(document.createTextNode(s)); }
  br(): void { this.target().appendChild(document.createElement("br")); }
}

function trimLine(line: Line): void {
  const holder = document.createElement("div");
  holder.append(...line.nodes);
  const texts: Text[] = [];
  const walk = document.createTreeWalker(holder, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) texts.push(n as Text);
  if (texts.length) {
    texts[0].data = texts[0].data.replace(/^[ \t\n\r]+/, "");
    texts[texts.length - 1].data = texts[texts.length - 1].data.replace(/[ \t\n\r]+$/, "");
  }
  // a line break at the very end of a line shows nothing (unless the line holds nothing else)
  const last = holder.lastChild;
  if (last instanceof HTMLBRElement && holder.textContent) last.remove();
  line.nodes = [...holder.childNodes];
}

const hasContent = (l: Line) => l.nodes.some((n) => n.textContent || (n instanceof Element && (n.tagName === "BR" || n.querySelector("br"))));

/** Lines of pasted HTML: our own (marked) copy keeps its styles, anything else is cleaned. */
export function linesFromHtml(html: string): { lines: Line[]; own: boolean } {
  const body = new DOMParser().parseFromString(html, "text/html").body;
  const mark = body.querySelector(`[${TEXT_MARK}]`);
  const own = !!mark;
  const b = new Builder();
  const lists: ("ul" | "ol")[] = [];

  const visit = (node: Node, pre: boolean): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      const t = node.textContent ?? "";
      if (pre) {
        t.split("\n").forEach((part, i) => {
          if (i) { b.end(); b.start({ kind: "p" }); }
          b.text(part.replace(/^ +/, (m) => "\u00a0".repeat(m.length)));
        });
      } else {
        const s = own ? t : t.replace(/[ \t\n\r\f]+/g, " ");
        if (s.trim() || (b.current && !b.isEmpty())) b.text(s);
      }
      return;
    }
    if (!(node instanceof HTMLElement)) return;
    const t = node.tagName;
    if (DROPPED.has(t)) return;
    if (t === "BR") {
      if (b.current) {
        if (b.isEmpty()) { b.br(); b.end(); } else b.br();
      } else { b.start({ kind: "p" }); b.br(); b.end(); }
      return;
    }
    if (t === "HR") { b.end(); return; }
    if (t === "UL" || t === "OL") {
      b.end();
      lists.push(t === "UL" ? "ul" : "ol");
      node.childNodes.forEach((c) => visit(c, pre));
      lists.pop();
      b.end();
      return;
    }
    if (SOURCE_BLOCKS.has(t)) {
      // a paragraph inside a list item (Google Docs) continues the item
      const inItem = b.current?.kind === "li" && b.isEmpty();
      if (!inItem) {
        b.end();
        if (t === "LI") {
          b.start({ kind: "li", list: lists[lists.length - 1] ?? "ul", level: Math.max(1, lists.length) });
        } else if (PARAGRAPHS.has(t) && t !== "TD" && t !== "TH" && own) {
          b.start({ kind: "p", tag: t.toLowerCase(), attrs: [...node.attributes].map((a) => [a.name, a.value] as [string, string]) });
        }
      }
      if (t === "TD" || t === "TH") { if (b.current && !b.isEmpty()) b.text(" "); }
      const fmts = /^H[1-6]$/.test(t) && !own ? formatsOf(node, false) : [];
      b.formats.push(...fmts);
      node.childNodes.forEach((c) => visit(c, (pre || t === "PRE") && !own));
      b.formats.length -= fmts.length;
      if (t !== "TD" && t !== "TH") b.end();
      return;
    }
    const fmts = formatsOf(node, own);
    b.formats.push(...fmts);
    node.childNodes.forEach((c) => visit(c, pre));
    b.formats.length -= fmts.length;
  };

  (mark ?? body).childNodes.forEach((c) => visit(c, false));
  b.end();
  const lines = b.lines;
  if (!own) lines.forEach(trimLine);
  while (lines.length && !hasContent(lines[0])) lines.shift();
  while (lines.length && !hasContent(lines[lines.length - 1])) lines.pop();
  return { lines, own };
}

/** Lines of plain text: one paragraph per line. */
export function linesFromText(text: string): Line[] {
  const parts = text.replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n");
  return parts.length === 1 && !parts[0] ? [] : parts.map((s) => ({ kind: "p" as const, nodes: [document.createTextNode(s)] }));
}

// --- copying ---------------------------------------------------------------------------------

/** The paragraph (or list item…) holding a node, inside `root`; null if the node sits in no paragraph. */
function blockOf(node: Node, root: Node): HTMLElement | null {
  for (let n: Node | null = node.nodeType === Node.TEXT_NODE ? node.parentNode : node; n && n !== root; n = n.parentNode) {
    if (n instanceof HTMLElement && PARAGRAPHS.has(n.tagName)) return n;
  }
  return null;
}

/** Inline elements between a node and `stop` (exclusive), outermost first; links are left out. */
function chainOf(node: Node, stop: Node): Element[] {
  const out: Element[] = [];
  for (let n: Node | null = node.nodeType === Node.TEXT_NODE ? node.parentNode : node; n && n !== stop; n = n.parentNode) {
    if (n instanceof HTMLElement && !PARAGRAPHS.has(n.tagName) && n.tagName !== "A" && n.tagName !== "UL" && n.tagName !== "OL") out.unshift(n);
  }
  return out;
}

function wrapIn(chain: Element[], nodes: Node[]): Node[] {
  if (!chain.length || !nodes.length) return nodes;
  const outer = chain[0].cloneNode(false) as Element;
  let inner = outer;
  for (const c of chain.slice(1)) {
    const x = c.cloneNode(false) as Element;
    inner.appendChild(x);
    inner = x;
  }
  inner.append(...nodes);
  return [outer];
}

/** HTML for a copy out of the block being edited: the selected markup, wrapped in the inline
 *  styles it sits in (a selection inside one paragraph would otherwise lose them), marked. */
export function copyHtml(root: HTMLElement, range: Range): string {
  const frag = range.cloneContents();
  const common = range.commonAncestorContainer;
  const block = blockOf(common, root);
  const nodes = block || common === root ? wrapIn(block ? chainOf(common, block) : [], [...frag.childNodes]) : [...frag.childNodes];
  const div = document.createElement("div");
  div.setAttribute(TEXT_MARK, "");
  div.append(...nodes);
  return div.outerHTML;
}

// --- pasting ---------------------------------------------------------------------------------

const pathOf = (node: Node, root: Node): number[] => {
  const path: number[] = [];
  for (let n = node; n !== root; n = n.parentNode!) path.unshift([...n.parentNode!.childNodes].indexOf(n as ChildNode));
  return path;
};
const resolve = (root: Node, path: number[]): Node => path.reduce((n, i) => n.childNodes[i], root);

const INLINE_PRUNED = new Set(["SPAN", "STRONG", "B", "EM", "I", "U", "S", "SUB", "SUP", "CODE", "FONT"]);
function pruneEmpty(node: Node): void {
  const els = node instanceof Element || node instanceof DocumentFragment ? [...node.querySelectorAll("*")].reverse() : [];
  for (const el of els) {
    if (INLINE_PRUNED.has(el.tagName) && !el.textContent && !el.querySelector("br, img")) el.remove();
  }
}

export interface PasteResult {
  /** new inner HTML of the block */
  html: string;
  /** caret after the pasted text, as a number of characters from the start of the block's text
   *  (the HTML goes back as is, but adjacent text nodes merge, so node indexes would not hold) */
  caret: number;
}

/** The text node a caret at (container, offset) types into: the one before it, else after it. */
function textAt(container: Node, offset: number): Node {
  if (container.nodeType === Node.TEXT_NODE) return container;
  const isBlock = (n: Node | undefined) => n instanceof HTMLElement && SOURCE_BLOCKS.has(n.tagName);
  const lastText = (n: Node) => { let t: Node | null = n.nodeType === Node.TEXT_NODE ? n : null; const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT); for (let x = w.nextNode(); x; x = w.nextNode()) t = x; return t; };
  const firstText = (n: Node) => (n.nodeType === Node.TEXT_NODE ? n : document.createTreeWalker(n, NodeFilter.SHOW_TEXT).nextNode());
  const before = container.childNodes[offset - 1], after = container.childNodes[offset];
  return (before && !isBlock(before) ? lastText(before) : null) ?? (after && !isBlock(after) ? firstText(after) : null) ?? container;
}

/** Put `marker` right after the last text of `nodes` (inside its styles), else before `before`. */
function placeMarker(marker: Node, nodes: Node[], parent: Node, before: Node | null): void {
  let last: Node | null = null;
  for (const n of nodes) {
    if (n.nodeType === Node.TEXT_NODE) last = n;
    const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT);
    for (let x = w.nextNode(); x; x = w.nextNode()) last = x;
  }
  if (last && last.parentNode) last.parentNode.insertBefore(marker, last.nextSibling);
  else parent.insertBefore(marker, before);
}

function textOffset(root: Node, marker: Node): number {
  let n = 0;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let x = w.nextNode(); x; x = w.nextNode()) {
    if (x === marker) return n;
    if (x.nodeType === Node.TEXT_NODE) n += (x as Text).length;
  }
  return n;
}

/** Paste `lines` at `selection` (replacing it) in the text block `root`, on a detached copy.
 *  `own`: text copied inside opendeck, which keeps its styles; otherwise the pasted text is
 *  wrapped in the inline styles at the caret, so it looks like the text around it. */
export function pasteInto(root: HTMLElement, selection: Range, lines: Line[], own: boolean): PasteResult {
  const work = root.cloneNode(true) as HTMLElement;
  const r = document.createRange();
  r.setStart(resolve(work, pathOf(selection.startContainer, root)), selection.startOffset);
  r.setEnd(resolve(work, pathOf(selection.endContainer, root)), selection.endOffset);
  const endBlock = blockOf(r.endContainer, work);
  const start = r.startContainer, startOffset = r.startOffset;
  r.deleteContents();
  // across paragraphs the range collapses between them: put the caret back where the selection began
  if (work.contains(start)) { r.setStart(start, Math.min(startOffset, start.nodeType === Node.TEXT_NODE ? (start as Text).length : start.childNodes.length)); r.collapse(true); }

  let block = blockOf(r.startContainer, work);
  if (endBlock && endBlock !== block && work.contains(endBlock) && block) {
    // a selection across paragraphs: what is left of the last one joins the first
    block.append(...endBlock.childNodes);
    const parentList = endBlock.parentElement;
    endBlock.remove();
    if (parentList && parentList !== work && /^(UL|OL)$/.test(parentList.tagName) && !parentList.children.length) parentList.remove();
  }
  if (!block) {
    // text lying directly in the block: wrap the inline run around the caret in a paragraph
    let top: Node = r.startContainer;
    if (top === work) {
      const p = document.createElement("p");
      work.insertBefore(p, work.childNodes[r.startOffset] ?? null);
      r.setStart(p, 0);
      r.collapse(true);
      block = p;
    } else {
      while (top.parentNode !== work) top = top.parentNode!;
      const run: Node[] = [top];
      for (let n = top.previousSibling; n && !(n instanceof HTMLElement && SOURCE_BLOCKS.has(n.tagName)); n = n.previousSibling) run.unshift(n);
      for (let n = top.nextSibling; n && !(n instanceof HTMLElement && SOURCE_BLOCKS.has(n.tagName)); n = n.nextSibling) run.push(n);
      const p = document.createElement("p");
      work.insertBefore(p, run[0]);
      p.append(...run);
      block = p;
    }
  }

  const chain = own ? [] : chainOf(textAt(r.startContainer, r.startOffset), block);
  const split = document.createRange();
  split.setStart(r.startContainer, r.startOffset);
  split.setEnd(block, block.childNodes.length);
  const tail = split.extractContents();
  pruneEmpty(tail);
  pruneEmpty(block);
  // the <br> holding an empty paragraph open goes once text arrives (as when typing)
  const onlyBreaks = (n: Node) => !n.textContent && [...n.childNodes].every((c) => c instanceof HTMLBRElement);
  if (lines.some(hasContent)) {
    if (onlyBreaks(tail)) tail.replaceChildren();
    if (onlyBreaks(block)) block.replaceChildren();
  }
  const marker = document.createElement("span");

  if (block.tagName === "PRE") {
    const text = lines.map((l) => l.nodes.map((n) => n.textContent).join("")).join("\n");
    const nodes = wrapIn(chain, [document.createTextNode(text)]);
    block.append(...nodes);
    const after = [...tail.childNodes];
    block.append(...after);
    placeMarker(marker, nodes, block, after[0] ?? null);
  } else {
    const [first, ...rest] = lines;
    const firstNodes = wrapIn(chain, first.nodes);
    block.append(...firstNodes);
    if (!rest.length) {
      const after = [...tail.childNodes];
      block.append(...after);
      placeMarker(marker, firstNodes, block, after[0] ?? null);
    } else {
      const destItem = block.tagName === "LI";
      const plainTag = block.tagName === "DIV" ? "div" : "p";
      let anchor: Element = block; // the next top-level element goes after this one
      const listStack: Element[] = []; // open lists made for pasted list items (outermost first)
      rest.forEach((ln, i) => {
        let el: Element;
        if (destItem) {
          el = document.createElement("li");
          anchor.after(el);
          anchor = el;
        } else if (ln.kind === "li") {
          const level = ln.level ?? 1, kind = ln.list ?? "ul";
          while (listStack.length > level) listStack.pop();
          if (listStack.length === level && listStack[level - 1].tagName.toLowerCase() !== kind) listStack.pop();
          while (listStack.length < level) {
            const list = document.createElement(kind);
            if (!listStack.length) { anchor.after(list); anchor = list; } else {
              const parent = listStack[listStack.length - 1];
              (parent.lastElementChild ?? parent).appendChild(list);
            }
            listStack.push(list);
          }
          el = document.createElement("li");
          listStack[level - 1].appendChild(el);
        } else {
          listStack.length = 0;
          el = document.createElement(own && ln.tag ? ln.tag : plainTag);
          if (own) for (const [k, v] of ln.attrs ?? []) el.setAttribute(k, v);
          anchor.after(el);
          anchor = el;
        }
        const nodes = wrapIn(chain, ln.nodes);
        el.append(...nodes);
        if (i === rest.length - 1) {
          placeMarker(marker, nodes, el, null);
          const tailText = !!(tail.textContent || (tail as DocumentFragment).querySelector?.("br, img"));
          if (!destItem && ln.kind === "li" && tailText) {
            // the text after the caret does not join a pasted list item: it keeps its paragraph
            const p = document.createElement(block!.tagName.toLowerCase());
            for (const a of block!.attributes) p.setAttribute(a.name, a.value);
            p.append(...tail.childNodes);
            anchor.after(p);
          } else {
            el.append(...tail.childNodes);
          }
        }
      });
    }
  }

  const caret = textOffset(work, marker);
  marker.remove();
  return { html: work.innerHTML, caret };
}

/** Put a paste result into the live block: one insertHTML (one undo step), then the caret. */
export function applyPaste(root: HTMLElement, res: PasteResult): void {
  const sel = window.getSelection();
  if (!sel) return;
  const all = document.createRange();
  all.selectNodeContents(root);
  sel.removeAllRanges();
  sel.addRange(all);
  document.execCommand("insertHTML", false, res.html);
  // the caret goes to the end of the text node holding character `res.caret`
  let left = res.caret;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let x = w.nextNode() as Text | null; x; x = w.nextNode() as Text | null) {
    if (left <= x.length) {
      const at = document.createRange();
      at.setStart(x, left);
      at.collapse(true);
      sel.removeAllRanges();
      sel.addRange(at);
      return;
    }
    left -= x.length;
  }
  sel.collapse(root, root.childNodes.length);
}

// --- cleaning up a whole block ----------------------------------------------------------------

const KEPT_STYLES = new Set(["color", "text-align", "line-height", "font-weight", "font-style", "text-decoration",
  "text-decoration-line", "vertical-align", "font-size", "font-family"]);
const fontKey = (s: string) => s.replace(/["']/g, "").replace(/\s+/g, "").toLowerCase();

function keptDeclaration(prop: string, value: string): boolean {
  if (!KEPT_STYLES.has(prop)) return false;
  if (prop === "font-size") return /^[\d.]+(em|%)$/.test(value.trim());
  if (prop === "font-family") return FONTS.some((f) => fontKey(f.css) === fontKey(value));
  return true;
}

/** "Clean up formatting" of a whole text block: paragraphs typed as <div> become <p>, and
 *  styles pasted from elsewhere are removed (margins, absolute sizes, fonts opendeck does not
 *  offer, backgrounds, scrollbar colours…). Size in em/%, colour, alignment, line spacing,
 *  bold/italic/underline and the bundled fonts stay. */
export function tidyHtml(inner: string): string {
  const tpl = document.createElement("template");
  tpl.innerHTML = inner;
  for (const el of [...tpl.content.querySelectorAll<HTMLElement>("[style]")]) {
    const kept = (el.getAttribute("style") ?? "").split(";").map((d) => d.trim()).filter(Boolean).filter((d) => {
      const i = d.indexOf(":");
      return i > 0 && keptDeclaration(d.slice(0, i).trim().toLowerCase(), d.slice(i + 1));
    });
    if (kept.length) el.setAttribute("style", kept.map((d) => d.replace(/\s*:\s*/, ": ")).join("; ") + ";");
    else el.removeAttribute("style");
  }
  for (const el of [...tpl.content.querySelectorAll("[id^='docs-internal-guid']")]) el.removeAttribute("id");
  for (const span of [...tpl.content.querySelectorAll("span, font")].reverse()) {
    if (!span.attributes.length) span.replaceWith(...span.childNodes);
  }
  // paragraphs: a <div> holding only inline content is a paragraph typed with Enter
  for (const div of [...tpl.content.querySelectorAll("div")].reverse()) {
    if (div.parentNode !== tpl.content && div.parentElement?.tagName !== "DIV") continue;
    const blocks = [...div.children].some((c) => SOURCE_BLOCKS.has(c.tagName));
    if (blocks) {
      if (!div.attributes.length) div.replaceWith(...div.childNodes);
      continue;
    }
    const p = document.createElement("p");
    for (const a of div.attributes) p.setAttribute(a.name, a.value);
    p.append(...div.childNodes);
    div.replaceWith(p);
  }
  return tpl.innerHTML;
}
