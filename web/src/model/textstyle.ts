// Text properties of a whole text block ("the box"), as the side panel shows and sets them.
// slides.com keeps them on .sl-block-content: text-align, line-height (with
// data-has-line-height), color, font-family, background-color. A value set on a part inside
// wins over the box's, so setting the box value also clears that property inside. Paragraph
// spacing is ours: data-od-para plus --od-para on the box (rule in render/base.css).
import { getStyle, setAttr, setStyle } from "./style";
import type { Block } from "./types";

export type BoxProp = "text-align" | "line-height" | "color" | "font-family" | "background-color" | "para";

/** Properties read per paragraph; the others (color, font-family) per run of text. */
const PER_PARAGRAPH = new Set<BoxProp>(["text-align", "line-height"]);
/** Properties whose values inside the box are cleared when the box value is set. */
const CLEARED = new Set<BoxProp>(["text-align", "line-height", "color", "font-family"]);
const PARAGRAPH = new Set(["P", "DIV", "H1", "H2", "H3", "H4", "H5", "H6", "LI", "BLOCKQUOTE", "PRE", "TD", "TH"]);

const cssName = (prop: BoxProp) => (prop === "para" ? "--od-para" : prop);
const norm = (prop: BoxProp, v: string) => (prop === "font-family" ? v.replace(/["']/g, "").replace(/\s*,\s*/g, ",").trim().toLowerCase() : v.trim().toLowerCase());

/** A property's value written on an element itself (color also from <font color>). */
function own(el: Element, prop: BoxProp): string | null {
  const v = (el as HTMLElement).style?.getPropertyValue(cssName(prop))?.trim();
  if (v) return v;
  if (prop === "color" && el.tagName === "FONT") return el.getAttribute("color");
  return null;
}

export interface BoxValue {
  /** the one value in force throughout the box (null: the deck's default) */
  value: string | null;
  /** parts of the box differ */
  mixed: boolean;
}

/** Read a box property from the block content element (live, or built by `blockElement`). */
export function readBox(root: HTMLElement, prop: BoxProp): BoxValue {
  const base = own(root, prop);
  if (!CLEARED.has(prop)) return { value: base, mixed: false };
  const seen = new Map<string, string | null>(); // normalised -> as written
  const note = (v: string | null) => seen.set(v === null ? "" : norm(prop, v), v);
  const effective = (from: Element | null): string | null => {
    for (let el = from; el && el !== root; el = el.parentElement) {
      if (PER_PARAGRAPH.has(prop) && !PARAGRAPH.has(el.tagName)) continue;
      const v = own(el, prop);
      if (v) return v;
    }
    return base;
  };
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (n.textContent?.trim()) note(effective(n.parentElement));
  }
  if (!seen.size) return { value: base, mixed: false };
  return seen.size === 1 ? { value: [...seen.values()][0], mixed: false } : { value: null, mixed: true };
}

/** Remove a property from everything inside the box; true if anything changed. */
export function clearInside(root: HTMLElement, prop: BoxProp): boolean {
  if (!CLEARED.has(prop)) return false;
  let changed = false;
  for (const el of [...root.querySelectorAll<HTMLElement>("*")]) {
    if (el.style?.getPropertyValue(prop)) {
      el.style.removeProperty(prop);
      if (!el.getAttribute("style")?.trim()) el.removeAttribute("style");
      changed = true;
    }
    if (prop === "color" && el.tagName === "FONT" && el.hasAttribute("color")) { el.removeAttribute("color"); changed = true; }
    if (prop === "font-family" && el.tagName === "FONT" && el.hasAttribute("face")) { el.removeAttribute("face"); changed = true; }
  }
  // spans left with nothing to say go
  for (const span of [...root.querySelectorAll("span, font")].reverse()) {
    if (!span.attributes.length) { span.replaceWith(...span.childNodes); changed = true; }
  }
  return changed;
}

/** Attributes that go with a box value (slides.com's data-has-line-height, our data-od-para). */
const FLAG: Partial<Record<BoxProp, string>> = { "line-height": "data-has-line-height", para: "data-od-para" };

/** The block's content as a detached element (its style and inner HTML), to read or change. */
export function blockElement(b: Block): HTMLElement {
  const el = document.createElement("div");
  const style = b.content.attrs.find(([k]) => k === "style")?.[1];
  if (style) el.setAttribute("style", style);
  el.innerHTML = b.inner;
  return el;
}

/** Set (null: remove) a box property on a block of the document, clearing it inside. */
export function setBoxStyle(b: Block, prop: BoxProp, value: string | null): void {
  setStyle(b.content, cssName(prop), value);
  const flag = FLAG[prop];
  if (flag) setAttr(b.content, flag, value === null ? null : "");
  const el = blockElement(b);
  if (clearInside(el, prop)) b.inner = el.innerHTML;
}

/** The same change on the element of a block being edited, so that the edit keeps it. */
export function setBoxStyleLive(el: HTMLElement, prop: BoxProp, value: string | null): void {
  if (value === null) el.style.removeProperty(cssName(prop));
  else el.style.setProperty(cssName(prop), value);
  if (!el.getAttribute("style")?.trim()) el.removeAttribute("style");
  const flag = FLAG[prop];
  if (flag) { if (value === null) el.removeAttribute(flag); else el.setAttribute(flag, ""); }
  clearInside(el, prop);
}

/** The box value as stored on the block (no reading inside). */
export const boxOwn = (b: Block, prop: BoxProp): string | null => getStyle(b.content, cssName(prop));
